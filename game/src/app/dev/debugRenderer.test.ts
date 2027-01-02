// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from "vitest";
import type { GameEvent, GamePhase, RenderFrame } from "../../contract/types";
import { createFakeEngine } from "../fake/FakeEngine";
import { createDebugRenderer } from "./debugRenderer";

const engine = createFakeEngine();
engine.dispatch({ type: "start_run", config: { seed: 1, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true } });

beforeEach(() => {
  document.body.innerHTML = "";
  // jsdom 没有画布；镜头在取画布之前就算好了
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

async function open(width: number, height: number) {
  const renderer = createDebugRenderer();
  await renderer.mount(document.body);
  vi.spyOn(document.querySelector("canvas")!, "getBoundingClientRect")
    .mockReturnValue({ left: 10, top: 20, width, height } as DOMRect);
  const show = (x: number, y: number, phase: GamePhase = "playing", events: GameEvent[] = []) => {
    const state = structuredClone(engine.getState()) as RenderFrame["state"];
    Object.assign(state, { phase, player: { ...state.player, x, y, prevX: x, prevY: y } });
    renderer.render({ state, events, alpha: 1, deltaMs: 1000 });
  };
  show(900, 570, "playing", [{ type: "run_started", runId: 1 }]);
  return { renderer, show };
}

test.each([
  // 宽、高、缩放、画面左上角
  [1280, 720, 634 / 760, (1280 - 1200 * 634 / 760) / 2, 44],
  [1920, 1080, 994 / 760, (1920 - 1200 * 994 / 760) / 2, 44],
  [800, 1000, 800 / 1200, 0, (1000 - 760 * 800 / 1200) / 2],
])("%i×%i：四角和中心换算准确，黑边返回 null", async (width, height, scale, left, top) => {
  const { renderer } = await open(width, height);
  const at = (x: number, y: number) => renderer.toArena(10 + left + x * scale, 20 + top + y * scale);
  for (const [x, y] of [[0.01, 0.01], [600, 380], [1199.99, 759.99]] as const) {
    expect(at(x, y)!.x).toBeCloseTo(300 + x, 5);
    expect(at(x, y)!.y).toBeCloseTo(190 + y, 5);
  }
  for (const [x, y] of [[-2, 380], [1202, 380], [600, -2], [600, 762]] as const) expect(at(x, y)).toBeNull();
});

test("镜头跟着走时同一屏幕位置的坐标跟着变，暂停时不变，恢复后继续", async () => {
  const { renderer, show } = await open(1200, 846);
  const at = () => renderer.toArena(610, 444)!.x;
  const start = at();
  show(1000, 570);
  const moved = at();
  expect(moved).toBeGreaterThan(start + 50);
  show(1200, 570, "paused");
  expect(at()).toBe(moved);
  show(1200, 570);
  expect(at()).toBeGreaterThan(moved);
});

test("窗口矮到放不下画面时返回 null", async () => {
  const { renderer } = await open(400, 80);
  expect(renderer.toArena(210, 60)).toBeNull();
});

test("线框画面渲染 v3 数据节点与双子无敌/歇菜标签及免疫提示不报错", async () => {
  const texts: string[] = [];
  const fakeCtx = {
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    translate: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn((t: string) => { texts.push(t); }),
  } as unknown as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fakeCtx as never);

  const renderer = createDebugRenderer();
  await renderer.mount(document.body);
  vi.spyOn(document.querySelector("canvas")!, "getBoundingClientRect")
    .mockReturnValue({ left: 0, top: 0, width: 1280, height: 720 } as DOMRect);

  const kothEngine = createFakeEngine("koth");
  kothEngine.dispatch({ type: "start_run", config: { seed: 1, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true } });
  kothEngine.step({ moveX: 0, moveY: 0, pointer: null, dash: false });
  renderer.render({ state: kothEngine.getState(), events: [], alpha: 1, deltaMs: 16 });
  expect(texts.some((t) => t.includes("NODE"))).toBe(true);

  const twinEngine = createFakeEngine("gemini-cycle");
  twinEngine.dispatch({ type: "start_run", config: { seed: 1, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true } });
  for (let i = 0; i < 320; i++) twinEngine.step({ moveX: 0, moveY: 0, pointer: null, dash: false });
  renderer.render({
    state: twinEngine.getState(),
    events: [{ type: "enemy_immune", id: 9, enemyId: "gemini_twin", x: 900, y: 500, weaponId: "whale_gun" }],
    alpha: 1,
    deltaMs: 16,
  });
  expect(texts.some((t) => t.includes("GOD 无敌"))).toBe(true);
  expect(texts.some((t) => t === "免疫")).toBe(true);
});

test("v7 右下角重开，镜头贴地图边并正确还原指针世界坐标", async () => {
  const { renderer, show } = await open(1200, 846);
  show(2948, 1852, "playing", [{ type: "run_started", runId: 2 }]);
  expect(renderer.toArena(610, 444)).toEqual({ x: 2400, y: 1520 });
  expect(renderer.toArena(1210, 824)).toEqual({ x: 3000, y: 1900 });
  expect(renderer.toArena(1211, 824)).toBeNull();
});
