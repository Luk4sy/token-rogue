import {
  WALKABLE as bounds,
  TICKS_PER_SECOND as Hz,
  type EnemyState,
  type BossId,
  type EnemyId,
} from "../contract/types";
import { ticks, type Frame } from "./state";
export function isBoss(id: EnemyId): id is BossId {
  return id === "grok_elite" || id === "gemini_twin";
}
type Point = { x: number; y: number };
function limit(x: number, dx: number, min: number, max: number) {
  return dx === 0 ? Infinity : Math.max(0, ((dx > 0 ? max : min) - x) / dx);
}
// 在第一次撞墙时截断整条路径，预警与实际位移共用。
function endpoint(e: EnemyState, length: number) {
  const d = Math.min(
    length,
    limit(e.x, e.dirX, bounds.minX, bounds.maxX),
    limit(e.y, e.dirY, bounds.minY, bounds.maxY),
  );
  return { x: e.x + e.dirX * d, y: e.y + e.dirY * d };
}
function warn({ s, events }: Frame, e: EnemyState, to: Point) {
  if (!isBoss(e.enemyId)) return;
  const id = s.nextEntityId++;
  s.telegraphs.push({
    id,
    ownerId: e.id,
    kind: "grok_dash",
    x1: e.x,
    y1: e.y,
    x2: to.x,
    y2: to.y,
    width: e.radius * 2,
    ticksLeft: e.actionTicks,
    ticksTotal: e.actionTicks,
  });
  events.push({
    type: "dash_warned",
    ownerId: e.id,
    enemyId: e.enemyId,
    telegraphId: id,
  });
}
function resetDirection(e: EnemyState) {
  e.dirX = e.dirY = e.dashSpeed = 0;
}
export function grok(f: Frame, e: EnemyState, born: boolean) {
  const { s, c, events } = f,
    p = s.player,
    def = c.enemies.grok_elite;
  if (!born && --e.actionTicks === 0) {
    switch (e.action) {
      case "move": {
        e.action = "aim";
        e.actionTicks = ticks(def.aimSec);
        const d = Math.hypot(p.x - e.x, p.y - e.y);
        e.dirX = d ? (p.x - e.x) / d : 1;
        e.dirY = d ? (p.y - e.y) / d : 0;
        e.dashSpeed = def.dashSpeed;
        warn(f, e, endpoint(e, (ticks(def.dashSec) * e.dashSpeed) / Hz));
        break;
      }
      case "aim":
        e.action = "dash";
        e.actionTicks = ticks(def.dashSec);
        s.telegraphs = s.telegraphs.filter((t) => t.ownerId !== e.id);
        events.push({ type: "boss_dashed", id: e.id, enemyId: "grok_elite" });
        break;
      case "dash":
        e.action = "rest";
        e.actionTicks = ticks(def.restSec);
        resetDirection(e);
        break;
      case "rest":
        e.action = "move";
        e.actionTicks = ticks(def.chaseSec);
        break;
    }
  }
  if (e.action === "aim")
    s.telegraphs.find((t) => t.ownerId === e.id)!.ticksLeft = e.actionTicks;
  if (e.action === "dash") Object.assign(e, endpoint(e, e.dashSpeed / Hz));
}
export function segmentDistance(e: EnemyState, p: Point) {
  const dx = e.x - e.prevX,
    dy = e.y - e.prevY;
  const t = Math.max(
    0,
    Math.min(
      1,
      ((p.x - e.prevX) * dx + (p.y - e.prevY) * dy) / (dx * dx + dy * dy || 1),
    ),
  );
  return Math.hypot(p.x - e.prevX - t * dx, p.y - e.prevY - t * dy);
}
