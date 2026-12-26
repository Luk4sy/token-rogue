import { createSoundPlayer } from "../audio";
import type { AppSettings } from "../contract/types";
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

/** 把引擎、画面、声音、输入接在一起并开始循环；destroy 之后不可再用 */
export function createRuntime(params: AppParams, host: HTMLElement, onError: (message: string) => void) {
  const renderer = params.debugView ? createDebugRenderer() : createRenderer();
  const sound = createSoundPlayer();
  const engine = params.fakeEngine ? createFakeEngine(params.scene) : createEngine(gameContent);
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
    setMuted: (muted: boolean) => sound.setMuted(muted),
    applySettings(settings: AppSettings) {
      sound.setMuted(settings.muted);
      input.setFollowPointer(settings.followPointer);
    },
    playCue: sound.playCue.bind(sound),
    eventLog,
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
