import type { GamePhase, InputFrame } from "../contract/types";

const MOVE_KEYS: Record<string, readonly [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};
const DASH_KEYS = new Set(["Space", "ShiftLeft", "ShiftRight"]);
const isCombat = (phase: GamePhase) => phase === "playing" || phase === "wave_sweep";

export interface InputOptions {
  /** 画布容器；指针落在它里面才算指着场地 */
  host: HTMLElement;
  toArena(clientX: number, clientY: number): { x: number; y: number } | null;
  getPhase(): GamePhase;
  togglePause(): void;
  /** 视口坐标处最上层的元素，测试时可替换 */
  hitTest?: (x: number, y: number) => Element | null;
}

export interface InputController {
  /** 取一个 step 的输入；待发的冲刺只会给出一次 */
  takeStep(): InputFrame;
  setFollowPointer(follow: boolean): void;
  /** 阶段切换或失焦：清空按键与未送出的冲刺 */
  clearKeys(): void;
  destroy(): void;
}

export function createInput(options: InputOptions): InputController {
  const { host, toArena, getPhase, togglePause } = options;
  const hitTest = options.hitTest ?? ((x, y) => document.elementFromPoint(x, y));
  const held = new Set<string>();
  const swallowed = new Set<string>();
  const listeners = new AbortController();
  let dash = false;
  let follow = false;
  let pressed = false;
  let focused = document.hasFocus();
  let pointer: { x: number; y: number } | null = null;

  const overStage = (x: number, y: number) => {
    const top = hitTest(x, y);
    return top !== null && host.contains(top);
  };
  const clearKeys = () => {
    held.clear();
    dash = false;
  };
  const clearPointer = () => {
    pointer = null;
    pressed = false;
  };
  const onBlur = () => {
    focused = false;
    // 失焦后收不到 keyup，不清空会误拦回来后的第一次 Space
    swallowed.clear();
    clearKeys();
    clearPointer();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code === "Space") {
      // 带修饰键的 Space 同样会激活按钮，所以先拦再看修饰键。
      // 战斗中按下、长按到了别的阶段的，也一直拦到松开为止。
      if (isCombat(getPhase()) || (e.repeat && swallowed.has(e.code))) {
        swallowed.add(e.code);
        e.preventDefault();
      } else {
        swallowed.delete(e.code);
      }
    }
    // 按着 Cmd / Ctrl / Alt 时浏览器可能不再发 keyup，直接清空以免卡键
    if (e.metaKey || e.ctrlKey || e.altKey) {
      held.clear();
      return;
    }
    if (e.code === "Escape" || e.code === "KeyP") {
      if (!e.repeat) togglePause();
      return;
    }
    if (!isCombat(getPhase())) return;
    if (e.code in MOVE_KEYS) {
      // 长按的重复事件也算数：切换阶段清空后，仍按着的键能恢复
      held.add(e.code);
      if (e.code.startsWith("Arrow")) e.preventDefault();
    } else if (DASH_KEYS.has(e.code)) {
      if (!e.repeat) dash = true;
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    held.delete(e.code);
    // 按钮在 Space 松开时才触发点击，所以松开也要拦
    if (swallowed.delete(e.code)) e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent) => {
    // 窗口在后台但仍可见时，鼠标划过也会有移动事件
    if (!focused) return;
    pointer = { x: e.clientX, y: e.clientY };
    if (e.pointerType === "mouse" && (e.buttons & 1) === 0) pressed = false;
  };
  const onPointerDown = (e: PointerEvent) => {
    // 点回窗口时，focus 事件不一定先到
    focused ||= document.hasFocus();
    if (!focused) return;
    pointer = { x: e.clientX, y: e.clientY };
    if (e.button === 0 && overStage(e.clientX, e.clientY)) pressed = true;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (e.button === 0) pressed = false;
    if (e.pointerType === "touch") pointer = null;
  };

  const capture = { capture: true, signal: listeners.signal };
  window.addEventListener("keydown", onKeyDown, capture);
  window.addEventListener("keyup", onKeyUp, capture);
  window.addEventListener("pointermove", onPointerMove, capture);
  window.addEventListener("pointerdown", onPointerDown, capture);
  window.addEventListener("pointerup", onPointerUp, capture);
  window.addEventListener("pointercancel", clearPointer, capture);
  window.addEventListener("blur", onBlur, { signal: listeners.signal });
  window.addEventListener("focus", () => { focused = true; }, { signal: listeners.signal });
  document.documentElement.addEventListener(
    "pointerleave", () => { pointer = null; }, { signal: listeners.signal },
  );

  return {
    takeStep() {
      let moveX = 0;
      let moveY = 0;
      // W 和 ↑ 同时按只算一次
      for (const code of held) {
        const [x, y] = MOVE_KEYS[code]!;
        if (x) moveX += x;
        if (y) moveY += y;
      }
      // 每步重新判断最上层元素：指针不动、但脚下弹出控件时也要停
      const target = pointer && (follow || pressed) && overStage(pointer.x, pointer.y)
        ? toArena(pointer.x, pointer.y)
        : null;
      const frame: InputFrame = {
        moveX: Math.sign(moveX), moveY: Math.sign(moveY), pointer: target, dash,
      };
      dash = false;
      return frame;
    },
    setFollowPointer(value) { follow = value; },
    clearKeys,
    destroy() { listeners.abort(); },
  };
}
