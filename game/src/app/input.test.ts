// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GameEngine, GamePhase, InputFrame } from "../contract/types";
import { GameDriver, STEP_MS } from "./driver";
import { createFakeEngine } from "./fake/FakeEngine";
import { createInput, type InputController } from "./input";

let phase: GamePhase;
let top: Element | null;
let host: HTMLElement;
let canvas: HTMLElement;
let hud: HTMLElement;
let input: InputController;
/** 镜头左上角 */
let camera: { x: number; y: number };
const togglePause = vi.fn();

// jsdom 没有完整的 PointerEvent，用 MouseEvent 补上需要的字段
function pointer(type: string, init: MouseEventInit & { pointerType?: string } = {}, target: EventTarget = window) {
  const { pointerType = "mouse", ...rest } = init;
  const event = new MouseEvent(type, { bubbles: true, clientX: 300, clientY: 200, ...rest });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  target.dispatchEvent(event);
}
function key(type: "keydown" | "keyup", code: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
}

beforeEach(() => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  phase = "playing";
  document.body.innerHTML = '<div id="host"><canvas></canvas></div><button id="hud">静音</button>';
  host = document.querySelector<HTMLElement>("#host")!;
  canvas = document.querySelector<HTMLElement>("canvas")!;
  hud = document.querySelector<HTMLElement>("#hud")!;
  top = canvas;
  camera = { x: 0, y: 0 };
  togglePause.mockClear();
  input = createInput({
    host, togglePause, getPhase: () => phase, hitTest: () => top,
    // x 小于 100 的地方当作黑边
    toArena: (x, y) => (x < 100 ? null : { x: x * 2 + camera.x, y: y * 2 + camera.y }),
  });
});
afterEach(() => input.destroy());

test("开启跟随时给出场地坐标；未开启且未按住时为 null", () => {
  pointer("pointermove");
  expect(input.takeStep().pointer).toBeNull();
  input.setFollowPointer(true);
  expect(input.takeStep().pointer).toEqual({ x: 600, y: 400 });
});

test("指针不动、镜头在走时，每个 step 都按同一屏幕位置重新换算", () => {
  input.setFollowPointer(true);
  pointer("pointermove");
  expect(input.takeStep().pointer).toEqual({ x: 600, y: 400 });
  camera = { x: 30, y: 0 };
  expect(input.takeStep().pointer).toEqual({ x: 630, y: 400 });
  camera = { x: 600, y: 380 };
  expect(input.takeStep().pointer).toEqual({ x: 1200, y: 780 });
  // 黑边不会因为镜头移动变成有效坐标
  pointer("pointermove", { clientX: 50 });
  expect(input.takeStep().pointer).toBeNull();
});

test("按住画布左键才跟随，松开、右键、从控件上按下都不算", () => {
  pointer("pointerdown", { button: 0, buttons: 1 });
  expect(input.takeStep().pointer).not.toBeNull();
  pointer("pointerup", { button: 0 });
  expect(input.takeStep().pointer).toBeNull();
  pointer("pointerdown", { button: 2, buttons: 2 });
  expect(input.takeStep().pointer).toBeNull();
  top = hud;
  pointer("pointerdown", { button: 0, buttons: 1 });
  top = canvas;
  expect(input.takeStep().pointer).toBeNull();
});

test("指针在控件或弹窗上、黑边、画布外、失焦时为 null，回到画布后恢复", () => {
  input.setFollowPointer(true);
  pointer("pointermove");
  // 指针没动，脚下弹出了控件
  top = hud;
  expect(input.takeStep().pointer).toBeNull();
  top = canvas;
  expect(input.takeStep().pointer).not.toBeNull();
  top = null;
  expect(input.takeStep().pointer).toBeNull();
  top = canvas;
  pointer("pointermove", { clientX: 50 });
  expect(input.takeStep().pointer).toBeNull();
  pointer("pointermove");
  pointer("pointerleave", {}, document.documentElement);
  expect(input.takeStep().pointer).toBeNull();
  pointer("pointermove");
  expect(input.takeStep().pointer).not.toBeNull();
  window.dispatchEvent(new Event("blur"));
  expect(input.takeStep().pointer).toBeNull();
  // 窗口仍可见、鼠标划过，但没有重新获得焦点
  pointer("pointermove");
  expect(input.takeStep().pointer).toBeNull();
  window.dispatchEvent(new Event("focus"));
  expect(input.takeStep().pointer).toBeNull();
  pointer("pointermove");
  expect(input.takeStep().pointer).not.toBeNull();
});

test("方向键合成方向，失焦、切换阶段、按下 Cmd 时清空", () => {
  key("keydown", "KeyW");
  key("keydown", "ArrowRight");
  expect(input.takeStep()).toMatchObject({ moveX: 1, moveY: -1 });
  key("keydown", "KeyA");
  expect(input.takeStep().moveX).toBe(0);
  for (const clear of [
    () => window.dispatchEvent(new Event("blur")),
    () => input.clearKeys(),
    () => key("keydown", "MetaLeft", { metaKey: true }),
  ]) {
    key("keydown", "KeyS");
    clear();
    expect(input.takeStep()).toMatchObject({ moveX: 0, moveY: 0 });
  }
});

test("Esc 与 P 切换暂停，长按不重复", () => {
  key("keydown", "Escape");
  key("keydown", "KeyP");
  key("keydown", "KeyP", { repeat: true });
  expect(togglePause).toHaveBeenCalledTimes(2);
});

test("战斗中 Space 只冲刺，不触发按钮；其他阶段不拦截", () => {
  hud.focus();
  expect(key("keydown", "Space").defaultPrevented).toBe(true);
  expect(key("keyup", "Space").defaultPrevented).toBe(true);
  expect(input.takeStep().dash).toBe(true);
  phase = "shop";
  expect(key("keydown", "Space").defaultPrevented).toBe(false);
  expect(key("keyup", "Space").defaultPrevented).toBe(false);
  expect(input.takeStep().dash).toBe(false);
});

test("带修饰键的 Space 在战斗中也不触发按钮，且不冲刺", () => {
  for (const mod of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
    expect(key("keydown", "Space", mod).defaultPrevented).toBe(true);
    expect(key("keyup", "Space", mod).defaultPrevented).toBe(true);
    expect(input.takeStep().dash).toBe(false);
  }
});

test("战斗中按下 Space 后失焦、漏掉松开，回来第一次按 Space 正常", () => {
  key("keydown", "Space");
  window.dispatchEvent(new Event("blur"));
  window.dispatchEvent(new Event("focus"));
  phase = "paused";
  expect(key("keydown", "Space").defaultPrevented).toBe(false);
  expect(key("keyup", "Space").defaultPrevented).toBe(false);
});

test("战斗中按住 Space 直到切换阶段，长按和松开都仍被拦下，下一次按恢复正常", () => {
  key("keydown", "Space");
  phase = "shop";
  expect(key("keydown", "Space", { repeat: true }).defaultPrevented).toBe(true);
  expect(key("keyup", "Space").defaultPrevented).toBe(true);
  expect(key("keydown", "Space").defaultPrevented).toBe(false);
  expect(key("keyup", "Space").defaultPrevented).toBe(false);
});

test("按一次 Space，该帧补 0、1、3 步，都只有一个 step 的 dash 为 true", () => {
  for (const steps of [0, 1, 3]) {
    const inputs: InputFrame[] = [];
    const fake = createFakeEngine("battle");
    const engine: GameEngine = { ...fake, step: (i) => { inputs.push(i); return fake.step(i); } };
    const driver = new GameDriver({ engine, takeInput: () => input.takeStep(), onFrame() {} });
    driver.dispatch({
      type: "start_run",
      config: { seed: 1, lastWave: 1, shopAfterLastWave: true, levelUpEnabled: false },
    });
    driver.frame(0);
    key("keydown", "Space");
    key("keydown", "Space", { repeat: true });
    let now = steps * STEP_MS + 0.1;
    driver.frame(now);
    expect(inputs.length).toBe(steps);
    for (let i = 0; i < 5; i++) driver.frame(now += STEP_MS);
    expect(inputs.filter((i) => i.dash).length).toBe(1);
    expect(inputs[0]!.dash).toBe(true);
    key("keyup", "Space");
  }
});

test("未送出的冲刺在切换阶段时作废", () => {
  key("keydown", "ShiftLeft");
  input.clearKeys();
  expect(input.takeStep().dash).toBe(false);
});
