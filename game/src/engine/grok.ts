import { type EnemyState } from "../contract/types";
import { circle, orb } from "./skills";
import { inSight } from "./sight";
import { ticks, type Frame } from "./state";

export function enrage({ c, events }: Frame, e: EnemyState) {
  const r = c.enemies.grok_elite.skills;
  if (!r || !e.hp || e.grokEnraged || e.hp > e.maxHp * r.enrageHpRatio) return;
  e.grokEnraged = true;
  e.waveShotTicks = 0;
  if (e.bossSkill === "grok_dash") e.dashChainLeft = 1;
  events.push({ type: "grok_enraged", id: e.id, x: e.x, y: e.y });
}
export function axeWave({ c, s, events }: Frame, e: EnemyState) {
  const r = c.enemies.grok_elite.skills,
    p = s.player;
  if (!r || !e.grokEnraged || !inSight(p, e)) return;
  const { wave } = r,
    at = ticks(wave.triggerChaseSec);
  e.waveShotTicks = (e.waveShotTicks ?? 0) + 1;
  if (e.waveShotTicks === at - ticks(r.slam.aimSec)) {
    e.bossSkill = "grok_wave";
    events.push({
      type: "boss_skill_warned",
      enemyId: "grok_elite",
      ownerId: e.id,
      x: e.x,
      y: e.y,
      skill: e.bossSkill,
      ticksTotal: ticks(r.slam.aimSec),
    });
  }
  if (e.waveShotTicks !== at) return;
  const angle = Math.atan2(p.y - e.y, p.x - e.x);
  for (let i = 0; i < wave.count; i++) {
    const offset =
      ((i / Math.max(1, wave.count - 1) - 0.5) * wave.spreadDeg * Math.PI) /
      180;
    orb(
      s,
      "grok_elite",
      e,
      angle + offset,
      wave.speed,
      wave.radius,
      wave.damage,
    );
  }
  events.push({
    type: "boss_skill_triggered",
    enemyId: "grok_elite",
    ownerId: e.id,
    x: e.x,
    y: e.y,
    skill: "grok_wave",
    count: wave.count,
  });
  e.bossSkill = null;
}
export function restGrok({ c }: Frame, e: EnemyState) {
  const def = c.enemies.grok_elite;
  e.action = "rest";
  e.bossSkill = null;
  e.actionTicks = ticks(
    e.grokEnraged && def.skills ? def.skills.enrageRestSec : def.restSec,
  );
}
export function afterDash(f: Frame, e: EnemyState) {
  const { s, c, events } = f,
    r = c.enemies.grok_elite.skills;
  e.dashCount = (e.dashCount ?? 0) + 1;
  if (!r || (!e.grokEnraged && e.dashCount % 2) || !inSight(s.player, e))
    return restGrok(f, e);
  e.action = "aim";
  e.bossSkill = "grok_slam";
  e.actionTicks = ticks(r.slam.aimSec);
  const id = circle(s, e, "grok_slam", e, r.slam.radius, e.actionTicks);
  events.push({
    type: "boss_skill_warned",
    enemyId: "grok_elite",
    ownerId: e.id,
    x: e.x,
    y: e.y,
    skill: e.bossSkill,
    ticksTotal: e.actionTicks,
    radius: r.slam.radius,
    telegraphIds: [id],
  });
}
export function slam(f: Frame, e: EnemyState) {
  const { s, c, events } = f,
    r = c.enemies.grok_elite.skills!.slam;
  const count = e.grokEnraged ? r.enrageShardCount : r.shardCount;
  const { x, y, id: ownerId } = e;
  const t = s.telegraphs.find(
    (t) => t.ownerId === ownerId && t.kind === "grok_slam",
  )!;
  s.telegraphs = s.telegraphs.filter((q) => q !== t);
  if (inSight(s.player, e)) {
    (f.impacts ??= []).push({
      id: t.id,
      ownerId,
      enemyId: "grok_elite",
      x,
      y,
      radius: r.radius,
      damage: r.damage,
    });
    for (let i = 0; i < count; i++)
      orb(
        s,
        "grok_elite",
        e,
        (i * 2 * Math.PI) / count,
        r.shardSpeed,
        r.shardRadius,
        r.shardDamage,
      );
    events.push({
      type: "boss_skill_triggered",
      enemyId: "grok_elite",
      ownerId,
      x,
      y,
      skill: "grok_slam",
      radius: r.radius,
      count,
    });
  }
  restGrok(f, e);
}
