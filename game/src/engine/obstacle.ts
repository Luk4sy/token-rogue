import { orb } from "./skills";
import type {
  ObstacleState,
  ObstacleBreakReason,
  ProjectileState,
  EnemyState,
  GameState,
} from "../contract/types";
import { scatter } from "./scatter";
import type { Frame } from "./state";

type Line = Pick<ObstacleState, "x1" | "x2" | "y1" | "y2">;
type Point = { x: number; y: number };

function closest(w: Line, p: Point) {
  const dx = w.x2 - w.x1,
    dy = w.y2 - w.y1;
  const t = Math.max(
    0,
    Math.min(
      1,
      ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / (dx * dx + dy * dy || 1),
    ),
  );
  return { x: w.x1 + t * dx, y: w.y1 + t * dy };
}
export function distance(w: Line, p: Point) {
  const q = closest(w, p);
  return Math.hypot(p.x - q.x, p.y - q.y);
}
function side(w: Line, p: Point) {
  return (w.x2 - w.x1) * (p.y - w.y1) - (w.y2 - w.y1) * (p.x - w.x1);
}
function ends(w: Line) {
  return [
    { x: w.x1, y: w.y1 },
    { x: w.x2, y: w.y2 },
  ] as const;
}
export function spacing(a: Line, b: Line) {
  const [p, q] = ends(a),
    [u, v] = ends(b);
  if (side(a, u) * side(a, v) < 0 && side(b, p) * side(b, q) < 0) return 0;
  return Math.min(
    distance(a, u),
    distance(a, v),
    distance(b, p),
    distance(b, q),
  );
}

// 重合时优先选运动方向所在侧，静止则固定取左法线。
function push(w: ObstacleState, p: Point, limit: number, sign = 1) {
  const q = closest(w, p),
    dx = p.x - q.x,
    dy = p.y - q.y,
    d = Math.hypot(dx, dy);
  if (d >= limit) return;
  const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
  p.x = q.x + limit * (d > 1e-8 ? dx / d : (sign * (w.y1 - w.y2)) / len);
  p.y = q.y + limit * (d > 1e-8 ? dy / d : (sign * (w.x2 - w.x1)) / len);
}
export function land(w: ObstacleState, s: GameState, limit: number) {
  push(w, s.player, limit);
}
export function playerWalls({ s, events }: Frame) {
  const p = s.player;
  for (const w of s.obstacles ?? []) {
    if (!p.dashTicks) {
      push(w, p, w.radius + p.radius);
      continue;
    }
    const from = { x: p.prevX, y: p.prevY },
      a = side(w, from),
      b = side(w, p);
    if (Math.abs(a) > 1e-7 && (Math.abs(b) < 1e-7 || a * b < 0)) {
      const t = a / (a - b),
        x = from.x + t * (p.x - from.x),
        y = from.y + t * (p.y - from.y);
      if (distance(w, { x, y }) < 1e-7)
        events.push({ type: "obstacle_crossed", id: w.id, x, y });
    }
    if (p.dashTicks === 1) push(w, p, w.radius + p.radius, a > 0 ? -1 : 1);
  }
}
export function mobWalls(s: GameState, e: EnemyState, steer: boolean) {
  for (const w of s.obstacles ?? []) {
    const r = e.radius + w.radius;
    if (distance(w, e) >= r) continue;
    // 正对墙时沿较近端帽绕行，避免只有法向速度而原地打转。
    if (steer && side(w, e) * side(w, s.player) < 0) {
      const dx = w.x2 - w.x1,
        dy = w.y2 - w.y1,
        len = Math.hypot(dx, dy);
      const vx = e.x - e.prevX,
        vy = e.y - e.prevY;
      const sign =
        (e.x - w.x1 - dx / 2) * dx + (e.y - w.y1 - dy / 2) * dy >= 0 ? 1 : -1;
      const along = sign * Math.hypot(vx, vy) - (vx * dx + vy * dy) / len;
      e.x += (along * dx) / len;
      e.y += (along * dy) / len;
    }
    push(w, e, r);
  }
}
export function removeWall(
  { s, c, events }: Frame,
  w: ObstacleState,
  reason: ObstacleBreakReason,
) {
  const walls = s.obstacles!,
    x = (w.x1 + w.x2) / 2,
    y = (w.y1 + w.y2) / 2;
  walls.splice(walls.indexOf(w), 1);
  events.push({ type: "obstacle_broken", id: w.id, x, y, reason });
  if (reason === "destroyed") {
    s.stats.wallsDestroyed = (s.stats.wallsDestroyed ?? 0) + 1;
    scatter(
      s,
      { x, y, radius: w.radius },
      "gold",
      c.enemies.gpt_boss.wall.gold,
      1,
    );
  }
}
export function clearWalls(f: Frame, reason: "wave_sweep" | "boss_dead") {
  f.s.beams = [];
  f.s.telegraphs = f.s.telegraphs.filter(
    (t) => t.kind !== "gpt_wall" && t.kind !== "gpt_audit_beam",
  );
  for (const w of [...(f.s.obstacles ?? [])]) removeWall(f, w, reason);
}
export function ageWalls(f: Frame) {
  if (!f.s.obstacles?.length) return;
  const r = f.c.enemies.gpt_boss.skills?.wallPulse;
  for (const w of [...f.s.obstacles]) {
    if (r && w.detonateTicks && !--w.detonateTicks) {
      const dx = w.x2 - w.x1,
        dy = w.y2 - w.y1,
        angle = Math.atan2(dy, dx);
      for (let i = 0; i < r.shotsPerSide; i++) {
        const k = (i + 1) / (r.shotsPerSide + 1);
        const origin = { x: w.x1 + dx * k, y: w.y1 + dy * k };
        for (const sign of [-1, 1])
          orb(
            f.s,
            "gpt_boss",
            origin,
            angle + (sign * Math.PI) / 2,
            r.shotSpeed,
            r.shotRadius,
            r.shotDamage,
          );
      }
      f.events.push({
        type: "boss_skill_triggered",
        ownerId: w.ownerId,
        enemyId: "gpt_boss",
        skill: "gpt_wall_pulse",
        x: (w.x1 + w.x2) / 2,
        y: (w.y1 + w.y2) / 2,
        count: 2 * r.shotsPerSide,
      });
      removeWall(f, w, "detonated");
    } else if (--w.ticksLeft <= 0) removeWall(f, w, "expired");
  }
}
export function blockShot(f: Frame, b: ProjectileState) {
  if (!f.s.obstacles?.length) return false;
  const path = { x1: b.prevX, y1: b.prevY, x2: b.x, y2: b.y };
  const walls = f.s.obstacles.filter(
    (w) => !b.hitIds.includes(w.id) && spacing(w, path) <= w.radius + b.radius,
  );
  for (const w of walls) {
    delete b.estimate;
    b.hitIds.push(w.id);
    w.hp = Math.max(0, w.hp - b.damage);
    f.events.push({
      type: "obstacle_hit",
      ...(b.shot && { shot: b.shot }),
      id: w.id,
      ...closest(w, b),
      damage: b.damage,
      hp: w.hp,
      maxHp: w.maxHp,
      weaponId: b.sourceWeapon!,
    });
    if (!w.hp) removeWall(f, w, "destroyed");
    if (b.kind !== "boomerang") {
      if (b.hitsLeft !== null) b.hitsLeft--;
      return true;
    }
  }
  return false;
}
