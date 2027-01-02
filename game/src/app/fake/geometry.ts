/** 假引擎共用的几何与新建实体的小工具 */
import type { GameState, PickupState, Rect } from "../../contract/types";
import { ARENA_HEIGHT, ARENA_WIDTH, SIGHT_HEIGHT, SIGHT_WIDTH, WALKABLE } from "../../contract/types";
import { previewMap } from "./arena";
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
/** 视野框：以玩家为中心，碰到地图边整体往里移 */
export function sightBox(p: Point): Rect {
  const minX = clamp(p.x - SIGHT_WIDTH / 2, 0, ARENA_WIDTH - SIGHT_WIDTH);
  const minY = clamp(p.y - SIGHT_HEIGHT / 2, 0, ARENA_HEIGHT - SIGHT_HEIGHT);
  return { minX, minY, maxX: minX + SIGHT_WIDTH, maxY: minY + SIGHT_HEIGHT };
}
export function inSight(player: Point, p: Point): boolean {
  const box = sightBox(player);
  return p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
}
/** 视野框里能走的部分 */
export function walkableSight(p: Point): Rect {
  const box = sightBox(p);
  return {
    minX: Math.max(box.minX, WALKABLE.minX), minY: Math.max(box.minY, WALKABLE.minY),
    maxX: Math.min(box.maxX, WALKABLE.maxX), maxY: Math.min(box.maxY, WALKABLE.maxY),
  };
}
/** 只裁后沿，中心前移且不把概率堆到前沿。静止时保留完整区域。 */
export function spawnBox(p: GameState["player"], dashing = p.dashTicks > 0): Rect {
  const box = walkableSight(p);
  if (!dashing && !p.moving) return box;
  const dx = 2 * previewMap.spawnLead * (dashing ? p.dashDirX : p.facingX);
  const dy = 2 * previewMap.spawnLead * (dashing ? p.dashDirY : p.facingY);
  box.minX += Math.max(0, dx);
  box.maxX += Math.min(0, dx);
  box.minY += Math.max(0, dy);
  box.maxY += Math.min(0, dy);
  return box;
}

/** 视野框内、可行走范围内的随机点 */
export function randomPoint({ random, state }: Battle, box = walkableSight(state.player)): Point {
  const { minX, minY, maxX, maxY } = box;
  return { x: minX + random() * (maxX - minX), y: minY + random() * (maxY - minY) };
}
/** 离玩家够远的随机点；抽 64 次都不够远时取其中最远的 */
export function farPoint(battle: Battle, min: number, box = walkableSight(battle.state.player)): Point {
  let best = randomPoint(battle, box);
  for (let i = 0; i < 63 && dist(best, battle.state.player) < min; i++) {
    const next = randomPoint(battle, box);
    if (dist(next, battle.state.player) > dist(best, battle.state.player)) best = next;
  }
  if (dist(best, battle.state.player) < min) {
    for (const x of [box.minX, box.maxX]) for (const y of [box.minY, box.maxY]) {
      if (dist({ x, y }, battle.state.player) > dist(best, battle.state.player)) best = { x, y };
    }
  }
  return best;
}
/** 8 个离玩家至少 180px 的候选里最远的；给了 other 时，看离玩家和离 other 两者中较近的那个 */
export function farthestPoint(battle: Battle, other?: Point, box = spawnBox(battle.state.player)): Point {
  const { player } = battle.state;
  const score = (p: Point) => Math.min(dist(p, player), other ? dist(p, other) : Infinity);
  return Array.from({ length: 8 }, () => farPoint(battle, 180, box)).reduce((a, b) => (score(b) > score(a) ? b : a));
}
export const body = (state: GameState, p: Point, radius: number) => ({
  id: state.nextEntityId++, x: p.x, y: p.y, prevX: p.x, prevY: p.y, radius,
});
export function addPickup({ state }: Battle, p: Point, kind: PickupState["kind"], value: number) {
  state.pickups.push({ ...body(state, p, 0), kind, value, attracted: false });
}
