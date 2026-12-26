import { createSoundPlayer } from "../audio";
import type { AppSettings, GameEvent } from "../contract/types";
import { createRenderer } from "../render";
import { createDebugRenderer } from "./dev/debugRenderer";
import { GameDriver } from "./driver";
import { createFakeEngine } from "./fake/FakeEngine";
import { createInput } from "./input";
import type { AppParams } from "./params";

const LOG_LINES = 7;

export type Runtime = ReturnType<typeof createRuntime>;

/** 把引擎、画面、声音、输入接在一起并开始循环；destroy 之后不可再用 */
export function createRuntime(params: AppParams, host: HTMLElement, onError: (message: string) => void) {
  const renderer = params.debugView ? createDebugRenderer() : createRenderer();
  const sound = createSoundPlayer();
  // 阶段 2 在这里换成真引擎
  const engine = createFakeEngine(params.scene);
  const listeners = new AbortController();
  const { signal } = listeners;
  const log: { type: string; count: number }[] = [];
  let raf = 0;

  const logEvents = (events: readonly GameEvent[]) => {
    for (const { type } of events) {
      const last = log.at(-1);
      if (last?.type === type) last.count++;
      else log.push({ type, count: 1 });
    }
    log.splice(0, log.length - LOG_LINES);
  };

  const driver = new GameDriver({
    engine,
    takeInput: () => input.takeStep(),
    onPhaseChange: () => input.clearKeys(),
    onFrame(frame) {
      if (params.panel) logEvents(frame.events);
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
      config: { seed, lastWave: 1, shopAfterLastWave: true, levelUpEnabled: false },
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
  const mounted = renderer.mount(host).then(() => {
    if (signal.aborted) return;
    if (params.scene) startRun();
    syncHidden();
    raf = requestAnimationFrame(loop);
  }, (error: unknown) => {
    console.error("画面初始化失败", error);
    if (!signal.aborted) onError("画面初始化失败，请刷新页面或换用新版浏览器。");
  });

  return {
    driver,
    startRun,
    applySettings(settings: AppSettings) {
      sound.setMuted(settings.muted);
      input.setFollowPointer(settings.followPointer);
    },
    playCue: sound.playCue.bind(sound),
    eventLog: () => log.map(({ type, count }) => `${type} ×${count}`).join("\n"),
    destroy() {
      listeners.abort();
      cancelAnimationFrame(raf);
      input.destroy();
      sound.destroy();
      // 契约没有规定挂载中途能否销毁，等它挂完再销毁
      void mounted.then(() => renderer.destroy());
    },
  };
}
