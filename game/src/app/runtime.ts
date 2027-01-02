import { createSoundPlayer } from "../audio";
import type { AppSettings, GameContent, MetaUpgradeId, RunConfig } from "../contract/types";
import { gameContent } from "../data";
import { createEngine } from "../engine";
import { createRenderer } from "../render";
import { createDebugRenderer } from "./dev/debugRenderer";
import { createEventLog } from "./dev/eventLog";
import { GameDriver } from "./driver";
import { createFakeEngine } from "./fake/FakeEngine";
import { previewMap } from "./fake/arena";
import { previewUpgrades } from "./fake/meta";
import { createMetaStore, settlementReward } from "./storage";
import { createInput } from "./input";
import type { AppParams } from "./params";

export type Runtime = ReturnType<typeof createRuntime>;

/** 只打第 wave 波的内容表：引擎不必支持从中途开局，也能直接看某一波 */
export function singleWaveContent(content: GameContent, wave: number): GameContent {
  const def = content.waves[wave - 1];
  if (!def) throw new RangeError(`第 ${wave} 波尚未接入`);
  return {
    ...content,
    waves: [{ ...def, wave: 1 }],
    hero: {
      ...content.hero,
      startingWeapons: [
        { weaponId: "whale_gun", tier: 3 }, { weaponId: "whale_gun", tier: 2 }, { weaponId: "think_ray", tier: 3 },
        { weaponId: "think_ray", tier: 2 }, { weaponId: "boom_whale", tier: 2 }, { weaponId: "mini_turret", tier: 2 },
      ],
    },
  };
}
/** 正式入口打满内容表里的全部波次；waves 只用来提前结束，only 的内容表本来就只有一波 */
export function runRules(params: AppParams, waveCount: number): Omit<RunConfig, "seed"> {
  const lastWave = params.fakeEngine ? 8 : Math.min(params.waves ?? waveCount, waveCount);
  return { lastWave, shopAfterLastWave: false, levelUpEnabled: true };
}

interface RuntimeCallbacks {
  /** 画面挂载成功；在此之前不要开放界面，否则能开局却没有循环在推进 */
  onReady(): void;
  /** 画面挂载失败；调用时资源已开始释放，运行时不可再用 */
  onError(message: string): void;
}

/** 把引擎、画面、声音、输入接在一起并开始循环；destroy 之后不可再用 */
export function createRuntime(params: AppParams, host: HTMLElement, { onReady, onError }: RuntimeCallbacks) {
  const requested = params.only ?? params.waves;
  if (!params.fakeEngine && requested && requested > gameContent.waves.length) {
    throw new RangeError(`真实内容表目前只有 ${gameContent.waves.length} 波，第 ${requested} 波尚未接入`);
  }
  const content = params.fakeEngine || params.only === null ? gameContent : singleWaveContent(gameContent, params.only);
  const arenaMap = params.fakeEngine ? previewMap : content.arenaMap;
  const renderer = params.debugView ? createDebugRenderer() : createRenderer(arenaMap);
  const sound = createSoundPlayer();
  const engine = params.fakeEngine ? createFakeEngine(params.scene, content.shardRules) : createEngine(content);
  const upgrades = params.fakeEngine ? content.metaUpgrades ?? previewUpgrades
    : content.shardRules && content.metaUpgrades;
  const preview = params.fakeEngine || params.only !== null ||
    (params.waves !== null && params.waves < content.waves.length);
  const meta = upgrades ? createMetaStore(upgrades, preview ? undefined : () => window.localStorage) : undefined;
  const listeners = new AbortController();
  const { signal } = listeners;
  if (meta && !preview) window.addEventListener("storage", event => meta.sync(event), { signal });
  const eventLog = createEventLog();
  let raf = 0;
  let audioRun = 0;
  let pendingCue = 0;

  const driver = new GameDriver({
    engine,
    takeInput: () => input.takeStep(),
    onPhaseChange: () => input.clearKeys(),
    onFrame(frame) {
      if (params.panel) eventLog.add(frame.events);
      // 画面抛错时，声音仍要收到这批事件
      try {
        renderer.render(frame);
      } finally {
        sound.handle(frame.events);
        for (const event of frame.events) if (event.type === "run_started") audioRun = event.runId;
        flushSettlementCue();
      }
    },
  });
  const successCue = (cue: "meta_buy" | "meta_refund" | "shards_earned") => {
    const status = meta?.getSnapshot().storage;
    if (!signal.aborted && (status === "persistent" || status === "memory")) sound.playCue(cue);
  };
  // 音效层收到 run_started 才会重置去重标记，不能提前发送结算提示。
  function flushSettlementCue() {
    if (!pendingCue || audioRun !== pendingCue || driver.getSnapshot().runId !== pendingCue) return;
    pendingCue = 0;
    successCue("shards_earned");
  }
  let invalidRun: number | undefined;
  const stopSettlement = meta && driver.subscribe(() => {
    const snapshot = driver.getSnapshot();
    const { runId, result } = snapshot;
    if (!result) {
      pendingCue = 0;
      invalidRun = undefined;
      meta.setSettlement(undefined);
      return;
    }
    const prior = meta.getSnapshot().settlement;
    if (prior?.runId === runId && (prior.status !== "failed" || invalidRun !== runId)) return;
    // 仅明细校验失败才等同局更正。相同坏快照不重复发布，也不进入存储队列。
    if (settlementReward(snapshot) === null) {
      if (invalidRun !== runId) meta.setSettlement({ runId, status: "failed" });
      invalidRun = runId;
      return;
    }
    invalidRun = undefined;
    meta.setSettlement({ runId, status: "pending" });
    void meta.settle(snapshot).catch(() => false).then(ok => {
      if (signal.aborted || runId !== driver.getSnapshot().runId ||
          meta.getSnapshot().settlement?.status !== "pending") return;
      const { storage } = meta.getSnapshot();
      const status = !ok ? "failed" : storage === "persistent" ? "credited" : "session";
      meta.setSettlement({ runId, status });
      if (ok && (result.shardsEarned ?? 0) > 0) {
        pendingCue = runId;
        flushSettlementCue();
      }
    });
  });
  const canEdit = () => ["title", "victory", "gameover"].includes(driver.getSnapshot().phase);
  const metaActions = meta && {
    async buyMetaUpgrade(id: MetaUpgradeId) {
      if (!canEdit() || !await meta.buyMetaUpgrade(id)) return false;
      successCue("meta_buy");
      return true;
    },
    async refundMeta() {
      if (!canEdit() || !await meta.refundMeta()) return false;
      successCue("meta_refund");
      return true;
    },
    async clearMeta(confirmed: boolean) {
      if (!canEdit() || !await meta.clearMeta(confirmed)) return false;
      pendingCue = 0;
      const { runId, result } = driver.getSnapshot();
      if (result) meta.setSettlement({ runId, status: "cleared" });
      return true;
    },
  };
  const input = createInput({
    host,
    toArena: (x, y) => renderer.toArena(x, y),
    getPhase: () => engine.getState().phase,
    togglePause: () => driver.togglePause(),
  });
  const startRun = () => {
    meta?.sync();
    const seed = params.seed ?? crypto.getRandomValues(new Uint32Array(1))[0]!;
    driver.dispatch({
      type: "start_run",
      config: { seed, ...runRules(params, content.waves.length), ...meta?.runBonuses() },
    });
  };

  // 触屏的 pointerdown 不算用户手势，所以松开时也解锁一次
  for (const type of ["pointerdown", "pointerup", "keydown"]) {
    window.addEventListener(type, () => sound.unlock(), { capture: true, signal });
  }
  const syncHidden = () => driver.setHidden(document.hidden);
  document.addEventListener("visibilitychange", syncHidden, { signal });

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    driver.frame(now);
  };
  const destroy = () => {
    if (signal.aborted) return;
    listeners.abort();
    stopSettlement?.();
    cancelAnimationFrame(raf);
    input.destroy();
    sound.destroy();
    // 契约没有规定挂载中途能否销毁，等它挂完（或失败）再销毁
    void mounted.then(() => renderer.destroy());
  };
  const mounted = renderer.mount(host).then(() => {
    if (signal.aborted) return;
    if (params.scene) startRun();
    syncHidden();
    raf = requestAnimationFrame(loop);
    onReady();
  }, (error: unknown) => {
    console.error("画面初始化失败", error);
    if (signal.aborted) return;
    destroy();
    onError("画面初始化失败，请刷新页面；仍不行就换用新版浏览器。");
  });

  return {
    driver,
    metaActions,
    subscribeMeta: meta?.subscribe ?? (() => () => {}),
    getMeta: meta?.getSnapshot ?? (() => undefined),
    startRun,
    setMuted: (muted: boolean) => sound.setMuted(muted),
    applySettings(settings: AppSettings) {
      sound.setMuted(settings.muted);
      input.setFollowPointer(settings.followPointer);
    },
    playCue: sound.playCue.bind(sound),
    eventLog,
    destroy,
  };
}
