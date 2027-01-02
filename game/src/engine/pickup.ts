import {
  TICKS_PER_SECOND as Hz,
  WALKABLE,
  type CombatDropState,
  type PickupState,
  type EnemyState,
} from "../contract/types";
import { combatStats, pickupRadius, ticks, xpNeed, type Frame } from "./state";
import { distance, mobWalls, removeWall } from "./obstacle";
import { hit } from "./damage";
import { isBoss } from "./boss";

export function agePower({ s, events }: Frame) {
  const p = s.player;
  if (p.empCooldownTicks) p.empCooldownTicks--;
  if (p.shieldTicks && !--p.shieldTicks) p.shieldTotal = 0;
  if (s.wave.combatDropCooldownTicks) s.wave.combatDropCooldownTicks--;
  if (s.combatDrops?.length)
    s.combatDrops = s.combatDrops.filter((q) => {
      if (--q.ticksLeft > 0) return true;
      const { id, x, y, kind } = q;
      events.push({
        type: "combat_drop_expired",
        id,
        x,
        y,
        kind,
        reason: "timeout",
      });
      return false;
    });
}
export function clearPower({ s, events }: Frame) {
  for (const { id, x, y, kind } of s.combatDrops ?? [])
    events.push({
      type: "combat_drop_expired",
      id,
      x,
      y,
      kind,
      reason: "wave_sweep",
    });
  s.combatDrops = [];
  s.starMines = [];
  s.beams = [];
  const p = s.player;
  p.empCharge = p.empCooldownTicks = p.shieldTicks = p.shieldTotal = 0;
}
function pushMob({ s }: Frame, e: EnemyState, amount: number) {
  const dx = e.x - s.player.x,
    dy = e.y - s.player.y,
    len = Math.hypot(dx, dy);
  // 分步解重叠，避免大于墙厚的击退一步越过中心线。
  const n = s.obstacles?.length ? Math.ceil(amount / e.radius) : 1;
  for (let i = 0; i < n; i++) {
    e.x = Math.max(
      WALKABLE.minX,
      Math.min(WALKABLE.maxX, e.x + ((len ? dx / len : 1) * amount) / n),
    );
    e.y = Math.max(
      WALKABLE.minY,
      Math.min(WALKABLE.maxY, e.y + ((len ? dy / len : 0) * amount) / n),
    );
    if (s.obstacles?.length) mobWalls(s, e, false);
  }
}
function blast(
  f: Frame,
  radius: number,
  base: number,
  bossMul: number,
  wallMul: number,
  push: number,
) {
  const { s, c } = f,
    p = s.player;
  const damage =
    Math.round(base * c.waves[s.wave.wave - 1]!.mobHpMul) *
    (1 + combatStats(s, c).damagePct / 100);
  let hitCount = 0;
  for (const w of [...(s.obstacles ?? [])]) {
    if (distance(w, p) > radius + w.radius) continue;
    w.hp = Math.max(0, w.hp - damage * wallMul);
    if (!w.hp) removeWall(f, w, "destroyed");
  }
  for (const e of s.enemies) {
    if (e.hp <= 0 || Math.hypot(e.x - p.x, e.y - p.y) > radius + e.radius)
      continue;
    hitCount++;
    if (e.invulnerable) continue;
    const boss = isBoss(e.enemyId);
    hit(f, e, null, null, boss ? damage * bossMul : damage, false);
    if (!boss && e.hp > 0) pushMob(f, e, push);
  }
  s.enemies = s.enemies.filter((e) => e.hp > 0);
  return { damage, hitCount };
}
function charge(f: Frame, amount: number) {
  const { s, c, events } = f,
    p = s.player,
    r = c.rules.emp;
  if (
    !r ||
    !p.empMax ||
    s.phase !== "playing" ||
    p.empCooldownTicks ||
    (p.empWaveTriggers ?? 0) >= r.waveCap
  )
    return 0;
  const gained = Math.min(amount, p.empMax - (p.empCharge ?? 0));
  p.empCharge = (p.empCharge ?? 0) + gained;
  if (p.empCharge === p.empMax) {
    p.empCharge = 0;
    p.empCooldownTicks = ticks(r.cooldownSec);
    p.empWaveTriggers = (p.empWaveTriggers ?? 0) + 1;
    s.stats.empTriggered = (s.stats.empTriggered ?? 0) + 1;
    const radius = p.empRadius ?? r.baseRadius;
    const result = blast(
      f,
      radius,
      r.baseDamage,
      r.bossDamageMul,
      r.wallDamageMul,
      r.mobKnockback,
    );
    events.push({
      type: "emp_triggered",
      x: p.x,
      y: p.y,
      radius,
      ...result,
      waveTriggers: p.empWaveTriggers,
      waveCap: r.waveCap,
    });
  }
  return gained;
}
function fly({ s, c }: Frame, q: PickupState | CombatDropState, left: number) {
  const p = s.player;
  q.prevX = q.x;
  q.prevY = q.y;
  const d = Math.hypot(q.x - p.x, q.y - p.y);
  if (left || d <= pickupRadius(s, c)) q.attracted = true;
  if (!q.attracted) return false;
  const step = Math.max(c.rules.pickupFlySpeed / Hz, left ? d / left : 0);
  if (d > step) {
    q.x += ((p.x - q.x) * step) / d;
    q.y += ((p.y - q.y) * step) / d;
  }
  return d - step <= c.rules.pickupCollectDist;
}
function useDrop(f: Frame, { id, kind }: CombatDropState) {
  const { s, c, events } = f,
    r = c.rules.combatDrops!,
    p = s.player;
  const info = {
    type: "combat_drop_collected",
    id,
    x: p.x,
    y: p.y,
  } as const;
  s.stats.combatDropsCollected = (s.stats.combatDropsCollected ?? 0) + 1;
  if (kind === "drop_heal") {
    const heal = Math.min(
      p.stats.maxHp - p.hp,
      Math.max(r.healMin, Math.floor(p.stats.maxHp * r.healRatioOfMaxHp)),
    );
    p.hp += heal;
    events.push({
      ...info,
      kind: "drop_heal",
      heal,
      empChargeGained: heal ? 0 : charge(f, r.healFullHpEmpCharge),
    });
  } else if (kind === "drop_shield") {
    p.shieldTicks = p.shieldTotal = ticks(r.shieldSec);
    events.push({ ...info, kind: "drop_shield", shieldSec: r.shieldSec });
  } else {
    const before = s.projectiles.length;
    s.projectiles = s.projectiles.filter(
      (b) =>
        b.faction !== "enemy" ||
        Math.hypot(p.x - b.x, p.y - b.y) > r.bombClearBulletRadius,
    );
    const { damage, hitCount } = blast(
      f,
      r.bombRadius,
      r.bombBaseDamage,
      r.bombBossDamageMul,
      r.bombWallDamageMul,
      r.bombMobKnockback,
    );
    events.push({
      ...info,
      kind: "drop_bomb",
      bombRadius: r.bombRadius,
      bombDamage: damage,
      clearedBullets: before - s.projectiles.length,
      hitCount,
    });
  }
}
export function collect(f: Frame) {
  const { s, c, events } = f,
    p = s.player;
  const taken: CombatDropState[] = [];
  if (
    s.phase === "playing" &&
    p.hp > 0 &&
    c.rules.combatDrops &&
    s.combatDrops?.length
  )
    s.combatDrops = s.combatDrops.filter((q) => {
      if (!fly(f, q, 0)) return true;
      taken.push(q);
      return false;
    });
  // 先分离已收取的豆子，避免爆破击杀的新掉落被 filter 覆盖或在同帧重复吸收。
  const beans: PickupState[] = [];
  s.pickups = s.pickups.filter((q) => {
    if (!fly(f, q, s.wave.sweepTicksLeft)) return true;
    beans.push(q);
    return false;
  });
  for (const { kind, value } of beans) {
    events.push({ type: "pickup_collected", kind, value, x: p.x, y: p.y });
    if (kind === "gold") {
      s.gold += value;
      s.stats.goldCollected += value;
    } else {
      s.xp += value;
      while (s.xp >= s.xpNeed) {
        s.xp -= s.xpNeed;
        s.xpNeed = xpNeed(c, ++s.level);
        if (s.config?.levelUpEnabled) s.pendingLevelUps++;
        events.push({ type: "level_gained", level: s.level });
      }
    }
    charge(f, 1);
  }
  for (const q of taken) useDrop(f, q);
}
