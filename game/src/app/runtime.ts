import { createSoundPlayer } from "../audio";
import type { AppSettings, GameContent, RunConfig } from "../contract/types";
import { gameContent } from "../data";
import { createEngine } from "../engine";
import { createRenderer } from "../render";
import { createDebugRenderer } from "./dev/debugRenderer";
import { createEventLog } from "./dev/eventLog";
import { GameDriver } from "./driver";
import { createFakeEngine } from "./fake/FakeEngine";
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
/** 正式入口暂时仍是灰盒配置：引擎的 5 波全部合入后，由主程在总装时改成完整版 */
export function runRules(params: AppParams, waveCount: number): Omit<RunConfig, "seed"> {
  if (params.fakeEngine) return { lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true };
  if (params.waves === null && params.only === null) {
    return { lastWave: 1, shopAfterLastWave: true, levelUpEnabled: false };
  }
  return { lastWave: Math.min(params.waves ?? 1, waveCount), shopAfterLastWave: false, levelUpEnabled: true };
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
  const engine = params.fakeEngine ? createFakeEngine(params.scene) : createEngine(content);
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
      config: { seed, ...runRules(params, content.waves.length) },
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
