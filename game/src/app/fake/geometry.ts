/** 假引擎共用的几何与新建实体的小工具 */
import type { GameState, PickupState } from "../../contract/types";
import { WALKABLE } from "../../contract/types";
import type { Battle } from "./battle";

export const DT = 1 / 60;
export interface Point { x: number; y: number }

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** 从 a 指向 b 的单位向量；重合时朝右 */
export function direction(a: Point, b: Point): Point {
  const d = dist(a, b);
  return d > 0 ? { x: (b.x - a.x) / d, y: (b.y - a.y) / d } : { x: 1, y: 0 };
}
export function clampToArena(p: Point) {
  p.x = clamp(p.x, WALKABLE.minX, WALKABLE.maxX);
  p.y = clamp(p.y, WALKABLE.minY, WALKABLE.maxY);
}
/** 沿单位方向最多走 length，碰到可行走边界为止还能走多远 */
export function reach(p: Point, dir: Point, length: number): number {
  const axis = (v: number, d: number, min: number, max: number) =>
    d > 0 ? (max - v) / d : d < 0 ? (min - v) / d : Infinity;
  return Math.max(0, Math.min(
    length, axis(p.x, dir.x, WALKABLE.minX, WALKABLE.maxX), axis(p.y, dir.y, WALKABLE.minY, WALKABLE.maxY),
  ));
}
/** 点到线段 ab 的距离：突进一 tick 能走 60px，只看终点会穿过玩家 */
export function segmentDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1) : 0;
  return dist(p, { x: a.x + dx * t, y: a.y + dy * t });
}
export function randomPoint({ random }: Battle): Point {
  return {
    x: WALKABLE.minX + random() * (WALKABLE.maxX - WALKABLE.minX),
    y: WALKABLE.minY + random() * (WALKABLE.maxY - WALKABLE.minY),
  };
}
/** 离玩家够远的随机点 */
export function farPoint(battle: Battle, min: number): Point {
  let best = randomPoint(battle);
  for (let i = 0; i < 8 && dist(best, battle.state.player) < min; i++) {
    const next = randomPoint(battle);
    if (dist(next, battle.state.player) > dist(best, battle.state.player)) best = next;
  }
  return best;
}
export const body = (state: GameState, p: Point, radius: number) => ({
  id: state.nextEntityId++, x: p.x, y: p.y, prevX: p.x, prevY: p.y, radius,
});
export function addPickup({ state }: Battle, p: Point, kind: PickupState["kind"], value: number) {
  state.pickups.push({ ...body(state, p, 0), kind, value, attracted: false });
}
