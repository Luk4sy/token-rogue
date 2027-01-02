import type { BossId, EnemyState, GameState } from "../contract/types";
import { ticks, type Frame } from "./state";
type Point = { x: number; y: number };
export function orb(
  s: GameState,
  sourceEnemy: BossId,
  { x, y }: Point,
  angle: number,
  speed: number,
  radius: number,
  damage: number,
) {
  s.projectiles.push({
    id: s.nextEntityId++,
    x,
    y,
    prevX: x,
    prevY: y,
    radius,
    kind: sourceEnemy === "gemini_twin" ? "enemy_star" : "enemy_orb",
    sourceEnemy,
    faction: "enemy",
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    damage,
    crit: false,
    tier: null,
    sourceWeapon: null,
    ticksLeft: Number.MAX_SAFE_INTEGER,
    hitsLeft: 1,
    hitIds: [],
    returning: false,
  });
}
export function circle(
  s: GameState,
  e: EnemyState,
  kind: "grok_slam" | "twin_meteor",
  { x, y }: Point,
  radius: number,
  total: number,
) {
  const id = s.nextEntityId++;
  s.telegraphs.push({
    id,
    ownerId: e.id,
    kind,
    shape: "circle",
    x1: x,
    x2: x,
    y1: y,
    y2: y,
    width: 2 * radius,
    ticksLeft: total,
    ticksTotal: total,
  });
  return id;
}
export function plantMines(f: Frame, e: EnemyState) {
  const { s, c } = f,
    r = c.enemies.gemini_twin.skills?.tetherSwap;
  const t = s.telegraphs.find((t) => t.kind === "gemini_swap");
  if (!r || !t) return;
  const dx = t.x2 - t.x1,
    dy = t.y2 - t.y1,
    len = Math.hypot(dx, dy),
    life = ticks(r.mineFuseSec);
  for (let i = 1; i <= r.mineCount; i++) {
    const k = i / (r.mineCount + 1);
    (s.starMines ??= []).push({
      id: s.nextEntityId++,
      ownerId: e.id,
      x: t.x1 + dx * k,
      y: t.y1 + dy * k,
      normalX: len ? -dy / len : 0,
      normalY: len ? dx / len : 1,
      radius: r.mineRadius,
      ticksLeft: life,
      ticksTotal: life,
    });
  }
}
export function advanceSkills(f: Frame) {
  const { s, c, events } = f,
    r = c.enemies.gemini_twin.skills;
  if (r && s.starMines?.length)
    s.starMines = s.starMines.filter((m) => {
      if (--m.ticksLeft) return true;
      const a = Math.atan2(m.normalY, m.normalX),
        shot = r.tetherSwap;
      for (const angle of [a, a + Math.PI])
        orb(
          s,
          "gemini_twin",
          m,
          angle,
          shot.shotSpeed,
          shot.shotRadius,
          shot.shotDamage,
        );
      events.push({
        type: "star_mine_detonated",
        id: m.id,
        ownerId: m.ownerId,
        x: m.x,
        y: m.y,
      });
      return false;
    });
  if (!r || !s.telegraphs.some((t) => t.kind === "twin_meteor")) return;
  let landed = 0;
  s.telegraphs = s.telegraphs.filter((t) => {
    if (t.kind !== "twin_meteor" || --t.ticksLeft > 0) return true;
    const { id, ownerId, x1: x, y1: y } = t,
      { damage, radius } = r.meteor;
    (f.impacts ??= []).push({
      id,
      ownerId,
      x,
      y,
      damage,
      radius,
      enemyId: "gemini_twin",
    });
    if (++landed === r.meteor.count) {
      for (const e of s.enemies)
        if (e.bossSkill === "twin_meteor") e.bossSkill = null;
      events.push({
        type: "boss_skill_triggered",
        ownerId,
        enemyId: "gemini_twin",
        skill: "twin_meteor",
        x,
        y,
        radius,
        count: r.meteor.count,
      });
    }
    return false;
  });
}
