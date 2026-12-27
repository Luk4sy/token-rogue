/** 线框画面用的镜头，按 Spec 4.2.1。正式画面的镜头在 render/，两边各写各的。 */
import { ARENA_HEIGHT, ARENA_WIDTH, CAMERA, VIEW_HEIGHT, VIEW_WIDTH } from "../../contract/types";

export interface Point { x: number; y: number }

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** 镜头中心能到的范围：不露出地图外面 */
const inMap = (p: Point): Point => ({
  x: clamp(p.x, VIEW_WIDTH / 2, ARENA_WIDTH - VIEW_WIDTH / 2),
  y: clamp(p.y, VIEW_HEIGHT / 2, ARENA_HEIGHT - VIEW_HEIGHT / 2),
});

/** 开波和重开：直接对准 */
export const snapCamera = (hero: Point): Point => inMap(hero);

/**
 * 画面画的是两步之间的位置，冲刺时比真实位置最多落后一步。
 * 按真实位置再限一次 60px，规则用的视野框才始终在画面里。
 */
export const keepSight = (center: Point, player: Point): Point => inMap({
  x: clamp(center.x, player.x - CAMERA.maxOffset, player.x + CAMERA.maxOffset),
  y: clamp(center.y, player.y - CAMERA.maxOffset, player.y + CAMERA.maxOffset),
});

/** 走一帧，返回新的镜头中心。ms 为 0 时不动 */
export function followCamera(center: Point, hero: Point, ms: number): Point {
  const edge = inMap(hero);
  // 某个方向已经停在地图边、主角还在更外侧时，这个方向不算偏离，否则另一个方向的 24px 会失效
  const dx = center.x === edge.x ? 0 : center.x - hero.x;
  const dy = center.y === edge.y ? 0 : center.y - hero.y;
  const d = Math.hypot(dx, dy);
  if (ms <= 0 || d <= CAMERA.deadZone) return center;
  const rest = (d - CAMERA.deadZone) * Math.exp(-ms / 1000 / CAMERA.followSec);
  const move = 1 - Math.min(CAMERA.maxOffset, CAMERA.deadZone + rest) / d;
  return inMap({ x: center.x - dx * move, y: center.y - dy * move });
}
