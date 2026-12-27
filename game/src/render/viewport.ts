import { VIEW_HEIGHT, VIEW_WIDTH } from "../contract/types";

export interface ViewportRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FittedViewport {
  scale: number;
  offsetX: number;
  offsetY: number;
  arenaPixelWidth: number;
  arenaPixelHeight: number;
}

const EDGE_EPSILON = 1e-6;

/** 画面上方至少留出的像素。顶部状态栏底边在 42px，主角贴上边时头才不会钻到它下面。 */
export const TOP_INSET = 44;
/** 画面下方至少留出的像素，给 Boss 血条和冲刺条。每一波都留，Boss 出场时画面大小才不会变。 */
export const BOTTOM_INSET = 42;

/** 计算 1200×760 画面在容器矩形内的等比适配参数：左右居中，上下按整个窗口居中，但上方至少留 TOP_INSET、下方至少留 BOTTOM_INSET */
export function computeViewport(width: number, height: number): FittedViewport {
  if (width <= 0 || height <= TOP_INSET + BOTTOM_INSET) {
    return {
      scale: 0,
      offsetX: 0,
      offsetY: 0,
      arenaPixelWidth: 0,
      arenaPixelHeight: 0,
    };
  }
  const scale = Math.min(width / VIEW_WIDTH, (height - TOP_INSET - BOTTOM_INSET) / VIEW_HEIGHT);
  const arenaPixelWidth = VIEW_WIDTH * scale;
  const arenaPixelHeight = VIEW_HEIGHT * scale;
  const rawOffsetX = (width - arenaPixelWidth) / 2;
  const offsetY = Math.max(TOP_INSET, Math.min(height - BOTTOM_INSET - arenaPixelHeight, (height - arenaPixelHeight) / 2));
  return {
    scale,
    offsetX: Math.abs(rawOffsetX) < 1e-9 ? 0 : rawOffsetX,
    offsetY,
    arenaPixelWidth,
    arenaPixelHeight,
  };
}

/** 视口坐标（clientX / clientY）转地图坐标，corner 是画面左上角的地图坐标；落在黑边等画面外区域返回 null */
export function clientToArena(
  clientX: number,
  clientY: number,
  rect: ViewportRect,
  corner: { left: number; top: number },
): { x: number; y: number } | null {
  const vp = computeViewport(rect.width, rect.height);
  if (vp.scale <= 0) return null;

  const rawX = (clientX - rect.left - vp.offsetX) / vp.scale;
  const rawY = (clientY - rect.top - vp.offsetY) / vp.scale;

  if (
    rawX < -EDGE_EPSILON ||
    rawX > VIEW_WIDTH + EDGE_EPSILON ||
    rawY < -EDGE_EPSILON ||
    rawY > VIEW_HEIGHT + EDGE_EPSILON
  ) {
    return null;
  }

  return {
    x: corner.left + Math.min(VIEW_WIDTH, Math.max(0, rawX)),
    y: corner.top + Math.min(VIEW_HEIGHT, Math.max(0, rawY)),
  };
}
