import { expect, test, vi } from "vitest";
import type { GameEngine, GameEvent, GameState, RenderFrame } from "../contract/types";
import { gameContent } from "../data";
import { createEngine } from "../engine";
import { GameDriver, STEP_MS } from "./driver";
import { createFakeEngine } from "./fake/FakeEngine";
import type { Scene } from "./params";

const NO_INPUT = { moveX: 0, moveY: 0, pointer: null, dash: false };
// sweep 场景是第 4 波，设成最后一波，离开商店就通关
const config = { seed: 7, lastWave: 4, shopAfterLastWave: true, levelUpEnabled: false };

function setup(scene: Scene | null = "battle") {
  const fake = createFakeEngine(scene);
  const produced: GameEvent[] = [];
  let steps = 0;
  const engine: GameEngine = {
    ...fake,
    step(input) {
      steps++;
      const events = fake.step(input);
      produced.push(...events);
      return events;
    },
    dispatch(command) {
      const result = fake.dispatch(command);
      if (result.ok) produced.push(...result.events);
      return result;
    },
  };
  const frames: { events: readonly GameEvent[]; alpha: number }[] = [];
  const onPhaseChange = vi.fn();
  const driver = new GameDriver({
    engine, takeInput: () => NO_INPUT, onPhaseChange,
    onFrame: ({ events, alpha }: RenderFrame) => frames.push({ events, alpha }),
  });
  return { driver, engine, frames, produced, onPhaseChange, steps: () => steps };
}

test.each([60, 144, 30])("%iHz 跑 10 秒，步数在 600 ± 1", (hz) => {
  const s = setup();
  s.driver.dispatch({ type: "start_run", config });
  for (let i = 0; i <= hz * 10; i++) s.driver.frame(i * 1000 / hz);
  expect(Math.abs(s.steps() - 600)).toBeLessThanOrEqual(1);
  expect(s.frames.every((f) => f.alpha >= 0 && f.alpha <= 1)).toBe(true);
});

test("卡顿 1 秒最多补 3 步，多余时间丢弃", () => {
  const s = setup();
  s.driver.dispatch({ type: "start_run", config });
  s.driver.frame(0);
  s.driver.frame(1000);
  expect(s.steps()).toBe(3);
  s.driver.frame(1000 + STEP_MS);
  expect(s.steps()).toBeLessThanOrEqual(5);
});

test("每个事件恰好分发一次且顺序不变，包括切换阶段和操作产生的", () => {
  const s = setup("sweep");
  s.driver.frame(0);
  s.driver.dispatch({ type: "start_run", config });
  let now = 0;
  for (let i = 0; i < 400; i++) s.driver.frame(now += STEP_MS);
  expect(s.engine.getState().phase).toBe("shop");
  s.driver.dispatch({ type: "leave_shop" });
  s.driver.frame(now += STEP_MS);
  s.driver.frame(now += STEP_MS);
  const delivered = s.frames.flatMap((f) => f.events);
  expect(delivered.length).toBe(s.produced.length);
  delivered.forEach((event, i) => expect(event).toBe(s.produced[i]));
  expect(s.onPhaseChange.mock.calls.map(([p]) => p)).toEqual(["playing", "wave_sweep", "shop", "victory"]);
});

test("快照最高 15Hz；操作和阶段变化后立即更新", () => {
  const s = setup();
  const listener = vi.fn();
  s.driver.subscribe(listener);
  s.driver.dispatch({ type: "start_run", config });
  expect(listener).toHaveBeenCalled();
  expect(s.driver.getSnapshot().phase).toBe("playing");
  listener.mockClear();
  for (let i = 0; i <= 144; i++) s.driver.frame(i * 1000 / 144);
  expect(listener.mock.calls.length).toBeLessThanOrEqual(15);
  s.driver.togglePause();
  expect(s.driver.getSnapshot().phase).toBe("paused");
});

test("节点激活和双子切态在渲染帧送达前已更新 HUD", () => {
  for (const scene of ["koth", "gemini-cycle"] as const) {
    const engine = createFakeEngine(scene);
    const seen: string[] = [];
    const driver = new GameDriver({
      engine, takeInput: () => NO_INPUT,
      onFrame({ events }) {
        for (const event of events) {
          if (event.type !== "boss_phase_changed" && event.type !== "node_spawned") continue;
          seen.push(event.type === "node_spawned" ? "active" : event.to);
          expect.soft(driver.getSnapshot().hud).toEqual(engine.getUiSnapshot().hud);
        }
      },
    });
    driver.dispatch({ type: "start_run", config: { ...config, lastWave: 5, seed: 3 } });
    for (let tick = 0; tick <= (scene === "koth" ? 90 : 978); tick++) driver.frame(tick * STEP_MS);
    expect(seen).toEqual(scene === "koth" ? ["active"] : ["god", "burnout", "normal"]);
  }
});

test("一帧补三步时节点里程碑和占满只触发一次快照，普通事件不触发", () => {
  const s = setup();
  s.driver.dispatch({ type: "start_run", config });
  s.driver.frame(0);
  const read = vi.spyOn(s.engine, "getUiSnapshot");
  const node = { nodeId: 1, x: 200, y: 300 };
  vi.spyOn(s.engine, "step")
    .mockReturnValueOnce([{ type: "node_progress", ...node, progress: 0.75, milestone: 75 }])
    .mockReturnValueOnce([{ type: "node_captured", ...node, radius: 115, gold: 25, xp: 5, heal: 0, overclockSec: 6 }])
    .mockReturnValue([{ type: "explosion", x: 300, y: 300, radius: 10 }]);
  s.driver.frame(STEP_MS * 3);
  expect(read).toHaveBeenCalledTimes(1);
  expect(s.frames.at(-1)!.events.map(e => e.type)).toEqual(["node_progress", "node_captured", "explosion"]);
  s.driver.frame(STEP_MS * 4);
  expect(read).toHaveBeenCalledTimes(1);
});

test("开局同步发布节点预告，下一帧只转交事件，不重复读快照", () => {
  const s = setup("koth");
  const read = vi.spyOn(s.engine, "getUiSnapshot");
  s.driver.dispatch({ type: "start_run", config });
  expect(s.driver.getSnapshot().hud.dataNode?.state).toBe("warning");
  s.driver.frame(0);
  expect(read).toHaveBeenCalledTimes(1);
  expect(s.frames[0]!.events.filter(e => e.type === "node_warned")).toHaveLength(1);
});

test("占满后跨入吸豆的三步帧只发布末态，阶段回调仍在切换当步执行", () => {
  const content = structuredClone(gameContent);
  content.waves = [{ ...content.waves[1]!, wave: 1, firstSpawnSec: 100 }];
  const engine = createEngine(content);
  const events: GameEvent[] = [];
  const phaseChange = vi.fn((phase: string) => [phase, engine.getState().tick]);
  const driver = new GameDriver({
    engine, takeInput: () => NO_INPUT, onPhaseChange: phaseChange,
    onFrame(frame) { events.push(...frame.events); },
  });
  const read = vi.spyOn(engine, "getUiSnapshot");
  driver.dispatch({ type: "start_run", config: { ...config, lastWave: 1 } });
  const state = engine.getState() as GameState;
  for (let tick = 0; tick <= 1798; tick++) {
    if (tick === 1500) {
      state.player.x = state.dataNode!.x;
      state.player.y = state.dataNode!.y;
    }
    if (tick === 1790) state.player.dashCooldownTicks = 50;
    driver.frame(tick * STEP_MS);
  }
  expect(state.dataNode?.progressTicks).toBe(299);
  read.mockClear();
  phaseChange.mockClear();
  events.length = 0;
  const notified = vi.fn(() => driver.getSnapshot());
  driver.subscribe(notified);
  driver.frame(1801 * STEP_MS);
  expect(state.tick).toBe(1801);
  expect(state.player.dashCooldownTicks).toBe(38);
  expect(phaseChange.mock.results.map(r => r.value)).toEqual([["wave_sweep", 1800]]);
  expect.soft(read).toHaveBeenCalledTimes(1);
  expect.soft(notified).toHaveBeenCalledTimes(1);
  expect(driver.getSnapshot()).toBe(engine.getUiSnapshot());
  expect(driver.getSnapshot()).toMatchObject({ phase: "wave_sweep", hud: { nodesCaptured: 1, dataNode: null } });
  driver.frame(1802 * STEP_MS);
  expect(events.map(e => e.type).filter(t => ["node_captured", "wave_cleared", "phase_changed"].includes(t)))
    .toEqual(["node_captured", "wave_cleared", "phase_changed"]);
});

test("隐藏时暂停，暂停中不推进且 alpha 不变", () => {
  const s = setup();
  s.driver.dispatch({ type: "start_run", config });
  s.driver.frame(0);
  s.driver.frame(STEP_MS * 1.5);
  s.driver.setHidden(true);
  expect(s.engine.getState().phase).toBe("paused");
  s.driver.setHidden(false);
  const before = s.steps();
  s.driver.frame(5000);
  s.driver.frame(5100);
  expect(s.steps()).toBe(before);
  expect(s.frames.at(-1)!.alpha).toBeCloseTo(0.5);
});

test("波末吸豆时隐藏只停止推进，回来后接着走，不补时间", () => {
  const s = setup("sweep");
  s.driver.dispatch({ type: "start_run", config });
  let now = 0;
  s.driver.frame(now);
  while (s.engine.getState().phase === "playing") s.driver.frame(now += STEP_MS);
  s.driver.setHidden(true);
  const before = s.steps();
  s.driver.frame(now += 1000);
  expect(s.steps()).toBe(before);
  expect(s.engine.getState().phase).toBe("wave_sweep");
  s.driver.setHidden(false);
  s.driver.frame(now += 1000);
  expect(s.steps()).toBe(before);
  s.driver.frame(now += STEP_MS);
  expect(s.steps()).toBe(before + 1);
});

test("重开不继承上一局的余量，也不算进暂停的时间", () => {
  const s = setup();
  s.driver.dispatch({ type: "start_run", config });
  s.driver.frame(0);
  s.driver.frame(16);
  s.driver.togglePause();
  s.driver.frame(50);
  s.driver.dispatch({ type: "start_run", config });
  s.driver.frame(51);
  expect(s.engine.getState().tick).toBe(0);
  expect(s.frames.at(-1)!.alpha).toBe(0);
  s.driver.frame(51 + STEP_MS);
  expect(s.engine.getState().tick).toBe(1);
});

test("恢复时不补暂停期间的时间，余量保留", () => {
  const s = setup();
  s.driver.dispatch({ type: "start_run", config });
  s.driver.frame(0);
  s.driver.frame(STEP_MS * 1.5);
  s.driver.togglePause();
  s.driver.frame(60);
  s.driver.togglePause();
  s.driver.frame(1060);
  expect(s.engine.getState().tick).toBe(1);
  expect(s.frames.at(-1)!.alpha).toBeCloseTo(0.5);
  s.driver.frame(1060 + STEP_MS);
  expect(s.engine.getState().tick).toBe(2);
});

test.each([30, 60, 144])("v8 %iHz 补帧与空帧只交付实际开火轮次，暂停重开切断旧局", hz => {
  const s = setup("volley-mixed");
  s.driver.dispatch({ type: "start_run", config });
  const ids = (events: readonly GameEvent[]) => events.flatMap(e =>
    (e.type === "weapon_fired" || e.type === "turret_fired") && e.volley ? [e.volley.volleyId] : []);
  for (let i = 0; i <= hz; i++) s.driver.frame(i * 1000 / hz);
  const fired = ids(s.frames.flatMap(f => f.events));
  expect(fired).toEqual(ids(s.produced));
  expect(new Set(fired).size).toBe(fired.length);
  expect(fired[0]).toBe(1);
  s.driver.togglePause();
  s.driver.frame(2000);
  expect(ids(s.frames.at(-1)!.events)).toEqual([]);
  s.driver.togglePause();
  s.driver.frame(3000);
  expect(ids(s.frames.at(-1)!.events)).toEqual([]);
  s.driver.togglePause();
  s.driver.dispatch({ type: "start_run", config });
  s.driver.frame(4000);
  expect(s.frames.at(-1)!.events.map(e => e.type)).toEqual(["run_started", "phase_changed", "wave_started"]);
  expect(s.frames.at(-1)!.events[0]).toMatchObject({ runId: 2 });
});
