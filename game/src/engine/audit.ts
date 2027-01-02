import type { EnemyState } from "../contract/types";
import { distance } from "./obstacle";
import { inSight, spawnBox } from "./sight";
import { ticks, type Frame } from "./state";

export function summon({ s, c, events }: Frame, e: EnemyState) {
  const r = c.enemies.gpt_boss.skills?.summon;
  if (!r || !inSight(s.player, e)) return;
  e.summonCooldownTicks = ticks(r.intervalSec);
  const angle = Math.atan2(s.player.y - e.y, s.player.x - e.x);
  const box = spawnBox(s.player);
  const reach = c.rules.spawnMinPlayerDist;
  const occupied = [...s.enemies, ...s.spawnMarkers];
  function pick(side: number, radius: number) {
    // 先保留左右翼，越界投影到刷怪框；受阻先向外、再向内旋转。
    function flank(turn: number) {
      const a = angle + (side * turn * Math.PI) / 4;
      return {
        x: Math.max(
          box.minX,
          Math.min(box.maxX, e.x - Math.sin(a) * side * reach),
        ),
        y: Math.max(
          box.minY,
          Math.min(box.maxY, e.y + Math.cos(a) * side * reach),
        ),
      };
    }
    function legal(q: { x: number; y: number }) {
      return (
        Math.hypot(q.x - s.player.x, q.y - s.player.y) >= reach &&
        occupied.every(
          (m) =>
            Math.hypot(q.x - m.x, q.y - m.y) >=
            radius + c.enemies[m.enemyId].radius,
        ) &&
        !s.obstacles?.some((w) => distance(w, q) < radius + w.radius)
      );
    }
    for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
      const q = flank(turn);
      if (legal(q)) return q;
    }
    // 退到离原翼最近的合法角点，同距按左上、左下、右上、右下。
    const target = flank(0);
    const corners = [box.minX, box.maxX].flatMap((x) =>
      [box.minY, box.maxY].map((y) => ({ x, y })),
    );
    const gap = (q: typeof target) =>
      Math.hypot(q.x - target.x, q.y - target.y);
    return corners.sort((a, b) => gap(a) - gap(b)).find(legal);
  }
  const life = ticks(c.rules.spawnWarningSec);
  const ids: number[] = [];
  for (const [i, enemyId] of r.mobs.entries()) {
    if (
      s.enemies.length + s.spawnMarkers.length >= c.rules.maxAliveEnemies ||
      s.wave.ticksLeft <= life
    )
      break;
    const point = pick(i % 2 ? 1 : -1, c.enemies[enemyId].radius);
    if (!point) continue;
    const { x, y } = point;
    const id = s.nextEntityId++;
    const marker = {
      summonerId: e.id,
      id,
      enemyId,
      x,
      y,
      ticksLeft: life,
      ticksTotal: life,
    };
    s.spawnMarkers.push(marker);
    occupied.push(marker);
    ids.push(id);
    events.push({ type: "spawn_warned", markerId: id, enemyId, x, y });
  }
  if (ids.length)
    events.push({
      type: "boss_skill_triggered",
      enemyId: "gpt_boss",
      ownerId: e.id,
      skill: "gpt_summon",
      x: e.x,
      y: e.y,
      count: ids.length,
    });
}
export function chargeWalls({ s, c, events }: Frame, e: EnemyState) {
  const r = c.enemies.gpt_boss.skills?.wallPulse,
    walls = s.obstacles ?? [];
  if (!r || walls.length < r.minWalls || !inSight(s.player, e)) return;
  const n = e.gptPhase === 2 ? r.chargeCountP2 : r.chargeCountP1;
  for (const w of walls.filter((w) => !w.detonateTicks).slice(0, n)) {
    w.detonateTicks = w.detonateTotal = ticks(r.chargeSec);
    events.push({
      type: "obstacle_charge_started",
      id: w.id,
      ownerId: e.id,
      x: (w.x1 + w.x2) / 2,
      y: (w.y1 + w.y2) / 2,
      ticksTotal: w.detonateTicks,
    });
  }
}
export function warnAudit({ s, c, events }: Frame, e: EnemyState) {
  const r = c.enemies.gpt_boss.skills?.auditBeam,
    n = e.wallCycleCount ?? 0;
  if (
    !r ||
    !n ||
    n % (e.gptPhase === 2 ? r.everyCyclesP2 : r.everyCyclesP1) ||
    !inSight(s.player, e)
  )
    return false;
  const sweepAngleRad = ((n % 2 ? 1 : -1) * r.sweepDeg * Math.PI) / 180;
  const a = Math.atan2(s.player.y - e.y, s.player.x - e.x) - sweepAngleRad / 2;
  const id = s.nextEntityId++,
    life = ticks(r.warnSec);
  e.action = "aim";
  e.bossSkill = "gpt_audit_beam";
  e.actionTicks = life;
  s.telegraphs.push({
    id,
    ownerId: e.id,
    kind: e.bossSkill,
    x1: e.x,
    y1: e.y,
    x2: e.x + Math.cos(a) * r.length,
    y2: e.y + Math.sin(a) * r.length,
    width: r.width,
    sweepAngleRad,
    ticksLeft: life,
    ticksTotal: life,
  });
  events.push({
    type: "boss_skill_warned",
    ownerId: e.id,
    enemyId: "gpt_boss",
    skill: e.bossSkill,
    x: e.x,
    y: e.y,
    ticksTotal: life,
    telegraphIds: [id],
  });
  return true;
}
export function audit({ s, c, events }: Frame, e: EnemyState) {
  const r = c.enemies.gpt_boss.skills!.auditBeam;
  const t = s.telegraphs.find(
    (t) => t.ownerId === e.id && t.kind === "gpt_audit_beam",
  )!;
  t.ticksLeft = --e.actionTicks;
  if (e.actionTicks) return;
  s.telegraphs = s.telegraphs.filter((q) => q !== t);
  e.action = "rest";
  if (!inSight(s.player, e)) return;
  const angle = Math.atan2(t.y2 - t.y1, t.x2 - t.x1),
    life = ticks(r.sweepSec);
  e.actionTicks = life;
  (s.beams ??= []).push({
    id: s.nextEntityId++,
    ownerId: e.id,
    enemyId: "gpt_boss",
    kind: "gpt_audit_beam",
    x: e.x,
    y: e.y,
    angle,
    startAngle: angle,
    endAngle: angle + t.sweepAngleRad!,
    length: r.length,
    width: r.width,
    damage: r.damage,
    ticksLeft: life,
    ticksTotal: life,
  });
  events.push({
    type: "boss_skill_triggered",
    ownerId: e.id,
    enemyId: "gpt_boss",
    skill: "gpt_audit_beam",
    x: e.x,
    y: e.y,
  });
}
export function sweep(s: Frame["s"], e: EnemyState) {
  e.actionTicks--;
  s.beams = (s.beams ?? []).filter((b) => {
    if (b.ownerId !== e.id) return true;
    b.ticksLeft = e.actionTicks;
    if (!b.ticksLeft) return false;
    b.angle =
      b.startAngle +
      ((b.endAngle - b.startAngle) * (b.ticksTotal - b.ticksLeft)) /
        Math.max(1, b.ticksTotal - 1);
    return true;
  });
}
