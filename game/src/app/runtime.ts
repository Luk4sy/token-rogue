import { createSoundPlayer } from "../audio";
import type { AppSettings, GameContent, MetaUpgradeId, RunConfig } from "../contract/types";
import { gameContent } from "../data";
import { createEngine } from "../engine";
import { createRenderer } from "../render";
import { createDebugRenderer } from "./dev/debugRenderer";
import { createEventLog } from "./dev/eventLog";
import { GameDriver } from "./driver";
import { createFakeEngine } from "./fake/FakeEngine";
import { previewUpgrades } from "./fake/meta";
import { createMetaStore } from "./storage";
import { createInput } from "./input";
import type { AppParams } from "./params";

export type Runtime = ReturnType<typeof createRuntime>;

/** 只打第 wave 波的内容表：引擎不必支持从中途开局，也能直接看某一波 */
export function singleWaveContent(content: GameContent, wave: number): GameContent {
  const def = content.waves[wave - 1];
  if (!def) return content;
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
  const lastWave = params.fakeEngine ? 5 : Math.min(params.waves ?? waveCount, waveCount);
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
  const renderer = params.debugView ? createDebugRenderer() : createRenderer();
  const sound = createSoundPlayer();
  const content = params.only === null ? gameContent : singleWaveContent(gameContent, params.only);
  const engine = params.fakeEngine ? createFakeEngine(params.scene, content.shardRules) : createEngine(content);
  const upgrades = params.fakeEngine ? content.metaUpgrades ?? previewUpgrades
    : content.shardRules && content.metaUpgrades;
  const preview = params.fakeEngine || params.only !== null ||
    (params.waves !== null && params.waves < content.waves.length);
  const meta = upgrades ? createMetaStore(upgrades, preview ? undefined : () => window.localStorage) : undefined;
  const listeners = new AbortController();
  const { signal } = listeners;
  const eventLog = createEventLog();
  let raf = 0;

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
      }
    },
  });
  // 先于 React 订阅，包含预览场景在挂载时直接进入结算的情况。
  const stopSettlement = meta && driver.subscribe(() => {
    const snapshot = driver.getSnapshot();
    if (snapshot.result) meta.settle(snapshot);
  });
  const canEdit = () => ["title", "victory", "gameover"].includes(driver.getSnapshot().phase);
  const metaActions = meta && {
    buyMetaUpgrade: (id: MetaUpgradeId) => canEdit() && meta.buyMetaUpgrade(id),
    refundMeta: () => canEdit() && meta.refundMeta(),
    clearMeta: (confirmed: boolean) => canEdit() && meta.clearMeta(confirmed),
  };
  const input = createInput({
    host,
    toArena: (x, y) => renderer.toArena(x, y),
    getPhase: () => engine.getState().phase,
    togglePause: () => driver.togglePause(),
  });
  const startRun = () => {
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
