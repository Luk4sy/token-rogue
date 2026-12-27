import { ARENA_HEIGHT, ARENA_WIDTH } from "../contract/types";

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

/** 场地上方至少留出的像素。顶部状态栏底边在 42px，主角贴上边时头才不会钻到它下面。 */
export const TOP_INSET = 44;

/** 计算 1200×760 竞技场在容器矩形内的等比适配参数：左右居中，上下也居中，但上方至少留 TOP_INSET */
export function computeViewport(width: number, height: number): FittedViewport {
  if (width <= 0 || height <= TOP_INSET) {
    return {
      scale: 0,
      offsetX: 0,
      offsetY: 0,
      arenaPixelWidth: 0,
      arenaPixelHeight: 0,
    };
  }
  const scale = Math.min(width / ARENA_WIDTH, (height - TOP_INSET) / ARENA_HEIGHT);
  const arenaPixelWidth = ARENA_WIDTH * scale;
  const arenaPixelHeight = ARENA_HEIGHT * scale;
  const rawOffsetX = (width - arenaPixelWidth) / 2;
  const offsetY = Math.max(TOP_INSET, (height - arenaPixelHeight) / 2);
  return {
    scale,
    offsetX: Math.abs(rawOffsetX) < 1e-9 ? 0 : rawOffsetX,
    offsetY,
    arenaPixelWidth,
    arenaPixelHeight,
  };
}

/** 视口坐标（clientX / clientY）转竞技场逻辑坐标；落在黑边等场地外区域返回 null */
export function clientToArena(
  clientX: number,
  clientY: number,
  rect: ViewportRect,
): { x: number; y: number } | null {
  const vp = computeViewport(rect.width, rect.height);
  if (vp.scale <= 0) return null;

  const rawX = (clientX - rect.left - vp.offsetX) / vp.scale;
  const rawY = (clientY - rect.top - vp.offsetY) / vp.scale;

  if (
    rawX < -EDGE_EPSILON ||
    rawX > ARENA_WIDTH + EDGE_EPSILON ||
    rawY < -EDGE_EPSILON ||
    rawY > ARENA_HEIGHT + EDGE_EPSILON
  ) {
    return null;
  }

  return {
    x: Math.min(ARENA_WIDTH, Math.max(0, rawX)),
    y: Math.min(ARENA_HEIGHT, Math.max(0, rawY)),
  };
}
