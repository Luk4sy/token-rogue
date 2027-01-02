import type { GameEvent, GameState, ObstacleBreakReason, ObstacleState, ProjectileState } from "../../contract/types";
import { WALKABLE } from "../../contract/types";
import type { Battle } from "./battle";
import { addPickup, clamp, direction, segmentDist, type Point } from "./geometry";

export type Segment = Pick<ObstacleState, "x1" | "y1" | "x2" | "y2">;
const start = (w: Segment) => ({ x: w.x1, y: w.y1 });
const end = (w: Segment) => ({ x: w.x2, y: w.y2 });
const side = (w: Segment, p: Point) => (w.x2 - w.x1) * (p.y - w.y1) - (w.y2 - w.y1) * (p.x - w.x1);
export const wallDistance = (p: Point, w: Segment) => segmentDist(p, start(w), end(w));

export function canPlace(w: Segment, others: Segment[]) {
  if ([start(w), end(w)].some(p => p.x < WALKABLE.minX + 110 || p.x > WALKABLE.maxX - 110 ||
    p.y < WALKABLE.minY + 110 || p.y > WALKABLE.maxY - 110)) return false;
  return others.every(other => {
    if (side(w, start(other)) * side(w, end(other)) < 0 && side(other, start(w)) * side(other, end(w)) < 0) return false;
    return Math.min(wallDistance(start(w), other), wallDistance(end(w), other),
      wallDistance(start(other), w), wallDistance(end(other), w)) >= 95;
  });
}

/** 追击下一步被挡时沿胶囊切线绕近端，正中固定选起点。 */
export function chaseDirection(mob: Point & { radius: number }, target: Point, walls: ObstacleState[] | undefined, stride: number) {
  const dir = direction(mob, target);
  if (!walls?.length) return dir;
  const next = { x: mob.x + dir.x * stride, y: mob.y + dir.y * stride };
  for (const w of walls) {
    if (wallDistance(next, w) >= mob.radius + w.radius || side(w, mob) * side(w, target) >= 0) continue;
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
    const t = clamp(((mob.x - w.x1) * dx + (mob.y - w.y1) * dy) / (dx * dx + dy * dy), 0, 1);
    const normal = direction({ x: w.x1 + dx * t, y: w.y1 + dy * t }, mob);
    const turn = (t <= 0.5 ? 1 : -1) * Math.sign(side(w, mob));
    return { x: -normal.y * turn, y: normal.x * turn };
  }
  return dir;
}

function push(p: Point & { prevX: number; prevY: number }, w: ObstacleState, clearance: number, crossing = false) {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
  const t = clamp(((p.x - w.x1) * dx + (p.y - w.y1) * dy) / (dx * dx + dy * dy), 0, 1);
  const x = w.x1 + dx * t, y = w.y1 + dy * t;
  const d = Math.hypot(p.x - x, p.y - y);
  if (d >= clearance) return;
  const length = Math.hypot(dx, dy);
  // 近零距离只对法线做稳定化，落侧仍按有向距离。恰在线上才按穿越事件选侧。
  const prevSign = side(w, { x: p.prevX, y: p.prevY }) < 0 ? -1 : 1;
  const sign = Math.sign(side(w, p)) || (crossing ? -prevSign : prevSign);
  p.x = x + clearance * (d > 1e-6 ? (p.x - x) / d : -dy * sign / length);
  p.y = y + clearance * (d > 1e-6 ? (p.y - y) / d : dx * sign / length);
}

export function resolveWalls(state: GameState, events: GameEvent[], dashing: boolean) {
  const p = state.player;
  for (const w of state.obstacles ?? []) {
    let crossed = false;
    if (dashing) {
      const prev = { x: p.prevX, y: p.prevY };
      const a = side(w, prev), b = side(w, p);
      if (a * b <= 0 && a !== 0) {
        const t = a / (a - b);
        const x = prev.x + (p.x - prev.x) * t, y = prev.y + (p.y - prev.y) * t;
        crossed = wallDistance({ x, y }, w) < 1e-5;
        if (crossed) events.push({ type: "obstacle_crossed", id: w.id, x, y });
      }
    }
    if (!p.dashTicks) push(p, w, p.radius + w.radius, crossed);
    for (const mob of state.enemies) if (mob.enemyId !== "gpt_boss") push(mob, w, mob.radius + w.radius);
  }
}

export function removeWall(state: GameState, w: ObstacleState, reason: ObstacleBreakReason, events: GameEvent[]) {
  state.obstacles = state.obstacles!.filter(o => o.id !== w.id);
  events.push({ type: "obstacle_broken", reason, id: w.id, x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 });
}

export function landWalls(state: GameState, ownerId: number, cap: number, events: GameEvent[]) {
  const walls = state.telegraphs.filter(t => t.kind === "gpt_wall" && t.ownerId === ownerId);
  state.telegraphs = state.telegraphs.filter(t => !walls.includes(t));
  for (const { id, x1, x2, y1, y2 } of walls) {
    if (state.obstacles!.length >= cap) removeWall(state, state.obstacles![0]!, "replaced", events);
    const w = { id: state.nextEntityId++, ownerId, x1, x2, y1, y2, radius: 14, hp: 650, maxHp: 650,
      ticksLeft: 480, ticksTotal: 480 };
    state.obstacles!.push(w);
    push(state.player, w, 36);
    events.push({ type: "obstacle_spawned", obstacle: { ...w }, telegraphId: id });
  }
}

export function hitWalls(battle: Battle, shot: ProjectileState, events: GameEvent[]) {
  const { state } = battle;
  if (shot.faction !== "player") return false;
  for (const w of state.obstacles ?? []) {
    if (shot.hitIds.includes(w.id) || wallDistance(shot, w) > shot.radius + w.radius) continue;
    delete shot.estimate;
    shot.hitIds.push(w.id);
    w.hp = Math.max(0, w.hp - shot.damage);
    events.push({ type: "obstacle_hit", ...(shot.shot && { shot: shot.shot }), id: w.id, x: shot.x, y: shot.y, damage: shot.damage,
      hp: w.hp, maxHp: w.maxHp, weaponId: shot.sourceWeapon! });
    if (!w.hp) {
      removeWall(state, w, "destroyed", events);
      state.stats.wallsDestroyed = (state.stats.wallsDestroyed ?? 0) + 1;
      addPickup(battle, { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 }, "gold", 2);
    }
    if (shot.kind !== "boomerang") {
      if (shot.hitsLeft !== null) shot.hitsLeft--;
      return true;
    }
  }
  return false;
}
