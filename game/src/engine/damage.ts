import {
  TICKS_PER_SECOND as Hz,
  type CombatDropRulesDef,
  type EnemyState,
  type ShotRef,
  type WeaponId,
  type Tier,
} from "../contract/types";
import { scatter } from "./scatter";
import { enrage } from "./grok";
import { isBoss, twinDown } from "./boss";
import { updatePhase } from "./gpt";
import { clearWalls } from "./obstacle";
import { random, weighted, ticks, type Frame } from "./state";

export function combatDropKind(
  r: CombatDropRulesDef,
  hpRatio: number,
  unit: number,
) {
  const w = r.weights;
  // 残血冷却液占整张表的 55%，护盾和电容平分剩余概率。
  const other = (100 - r.lowHpHealWeight) / 2;
  const weights =
    hpRatio < r.lowHpRatio
      ? [r.lowHpHealWeight, other, other]
      : [w.drop_heal, w.drop_shield, w.drop_bomb];
  return (["drop_heal", "drop_shield", "drop_bomb"] as const)[
    weighted(weights, unit)
  ]!;
}

function rollDrop({ s, c, events }: Frame, e: EnemyState) {
  const r = c.rules.combatDrops;
  if (
    !r ||
    isBoss(e.enemyId) ||
    s.wave.combatDropCooldownTicks ||
    (s.combatDrops?.length ?? 0) >= r.maxAlive
  )
    return;
  if (random(s.rng, "combat") >= r.mobChance[e.enemyId]) return;
  const kind = combatDropKind(
    r,
    s.player.hp / s.player.stats.maxHp,
    random(s.rng, "combat"),
  );
  const { x, y } = e,
    id = s.nextEntityId++,
    life = ticks(r.ttlSec);
  (s.combatDrops ??= []).push({
    id,
    x,
    y,
    prevX: x,
    prevY: y,
    kind,
    attracted: false,
    radius: 0,
    ticksLeft: life,
    ticksTotal: life,
  });
  s.wave.combatDropCooldownTicks = ticks(r.globalCooldownSec);
  events.push({
    type: "combat_drop_spawned",
    id,
    kind,
    x,
    y,
    ttlSec: r.ttlSec,
  });
}

// 非武器范围伤害只共用免疫、阶段、击杀和掉落，不伪造武器命中。
export function hit(
  f: Frame,
  e: EnemyState,
  weaponId: WeaponId | null,
  tier: Tier | null,
  damage: number,
  crit: boolean,
  shot?: ShotRef,
) {
  const { s, events } = f;
  const info = { id: e.id, enemyId: e.enemyId, x: e.x, y: e.y };
  if (e.invulnerable) {
    if (weaponId && !e.immuneNotifyCooldownTicks) {
      e.immuneNotifyCooldownTicks = Math.round(
        Hz / f.c.enemies.gemini_twin.phaseCycle!.immuneNotifyPerSec,
      );
      events.push({
        type: "enemy_immune",
        ...info,
        weaponId,
        ...(shot && { shot }),
      });
    }
    return;
  }
  const mul = e.damageTakenMul ?? 1;
  if (mul > 1) damage = Math.round(damage * mul);
  e.hp = Math.max(0, e.hp - damage);
  if (weaponId && tier) {
    s.stats.damageByWeapon[weaponId] += damage;
    events.push({
      type: "enemy_hit",
      ...(shot && { shot }),
      ...(mul > 1 ? { vulnerable: true } : {}),
      ...info,
      damage,
      crit,
      weaponId,
      tier,
    });
  }
  if (e.enemyId === "grok_elite") enrage(f, e);
  if (e.enemyId === "gpt_boss") updatePhase(f, e);
  if (e.hp === 0) {
    events.push({ type: "enemy_killed", ...info });
    if (e.enemyId === "gemini_twin") twinDown(f);
    if (e.enemyId === "gpt_boss") clearWalls(f, "boss_dead");
    if (e.enemyId === "grok_elite")
      s.telegraphs = s.telegraphs.filter((t) => t.ownerId !== e.id);
    s.stats.kills++;
    s.stats.killsByEnemy[e.enemyId]++;
    drop(f, e);
    rollDrop(f, e);
  }
}

export function goldAmount(s: Frame["s"], base: number, mul: number) {
  s.goldCarry +=
    base * Math.round(mul * 100) * (100 + s.player.stats.goldDropPct);
  const total = Math.floor(s.goldCarry / 10000);
  s.goldCarry %= 10000;
  return total;
}
function drop({ s, c }: Frame, e: EnemyState) {
  const def = c.enemies[e.enemyId];
  scatter(s, e, "xp", def.xp, 1);
  const mul = isBoss(e.enemyId) ? 1 : c.waves[s.wave.wave - 1]!.mobGoldMul;
  scatter(s, e, "gold", goldAmount(s, def.gold, mul), def.goldPieces);
}
