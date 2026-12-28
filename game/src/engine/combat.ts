import { inSight } from "./sight";
import { twinDown } from "./boss";
import {
  ARENA_WIDTH,
  ARENA_HEIGHT,
  TICKS_PER_SECOND as Hz,
  type EnemyState,
  type PickupState,
  type SlotIndex,
  type Tier,
  type ProjectileState,
  type WeaponId,
  type WeaponTierBase,
} from "../contract/types";
import { dist } from "./movement";
import { combatStats, random, ticks, xpNeed, type Frame } from "./state";

type Point = { x: number; y: number };
function targetOf(f: Frame, origin: Point, range: number, highest = false) {
  let target: EnemyState | undefined,
    best = Infinity;
  // enemies 保持出场顺序，完全并列时保留先出场的目标。
  for (const e of f.s.enemies) {
    if (e.hp <= 0) continue;
    const d = dist(origin, e);
    if (d > range) continue;
    if (
      !target ||
      (highest && e.hp !== target.hp ? e.hp > target.hp : d < best)
    ) {
      target = e;
      best = d;
    }
  }
  return target;
}
function rollDamage({ s, c }: Frame, t: WeaponTierBase, bonus = 0) {
  const a = combatStats(s, c),
    r = c.rules;
  const crit =
    random(s.rng, "combat") * 100 <
    Math.min(a.critChance + bonus, r.critChanceCap);
  return {
    crit,
    damage: Math.round(
      t.damage * (1 + a.damagePct / 100) * (crit ? r.critMultiplier : 1),
    ),
  };
}
function hit(
  f: Frame,
  e: EnemyState,
  weaponId: WeaponId,
  tier: Tier,
  damage: number,
  crit: boolean,
) {
  const { s, events } = f;
  const info = { id: e.id, enemyId: e.enemyId, x: e.x, y: e.y };
  if (e.invulnerable) {
    if (!e.immuneNotifyCooldownTicks) {
      e.immuneNotifyCooldownTicks = Math.round(
        Hz / f.c.enemies.gemini_twin.phaseCycle!.immuneNotifyPerSec,
      );
      events.push({ type: "enemy_immune", ...info, weaponId });
    }
    return;
  }
  const mul = e.damageTakenMul ?? 1;
  if (mul > 1) damage = Math.round(damage * mul);
  e.hp = Math.max(0, e.hp - damage);
  s.stats.damageByWeapon[weaponId] += damage;
  events.push({
    type: "enemy_hit",
    ...(mul > 1 ? { vulnerable: true } : {}),
    ...info,
    damage,
    crit,
    weaponId,
    tier,
  });
  if (e.hp === 0) {
    events.push({ type: "enemy_killed", ...info });
    if (e.enemyId === "gemini_twin") twinDown(f);
    if (e.enemyId === "grok_elite")
      s.telegraphs = s.telegraphs.filter((t) => t.ownerId !== e.id);
    s.stats.kills++;
    s.stats.killsByEnemy[e.enemyId]++;
    drop(f, e);
  }
}

function direction(from: Point, to: Point) {
  const d = dist(from, to);
  return d
    ? { x: (to.x - from.x) / d, y: (to.y - from.y) / d }
    : { x: 1, y: 0 };
}
function launch(
  f: Frame,
  origin: Point,
  target: Point,
  weaponId: Exclude<WeaponId, "think_ray">,
  tier: Tier,
) {
  const w = f.c.weapons[weaponId],
    t = w.tiers[tier - 1]!;
  const speed = "outSpeed" in t ? t.outSpeed : t.projectileSpeed;
  const range = "maxTravel" in t ? t.maxTravel : w.range;
  const dir = direction(origin, target);
  const { x, y } = origin;
  f.s.projectiles.push({
    id: f.s.nextEntityId++,
    kind:
      weaponId === "boom_whale"
        ? "boomerang"
        : weaponId === "mini_turret"
          ? "turret_shot"
          : "whale",
    faction: "player",
    x,
    y,
    prevX: x,
    prevY: y,
    radius: t.projectileRadius,
    vx: dir.x * speed,
    vy: dir.y * speed,
    ...rollDamage(f, t),
    tier,
    sourceWeapon: weaponId,
    ticksLeft: range === null ? Number.MAX_SAFE_INTEGER : ticks(range / speed),
    hitsLeft: "maxHits" in t ? t.maxHits : weaponId === "boom_whale" ? null : 1,
    hitIds: [],
    returning: false,
  });
  return dir;
}
function place({ s, c }: Frame, slot: SlotIndex, tier: Tier) {
  const t = c.weapons.mini_turret.tiers[tier - 1]!;
  const same = s.turrets.filter((q) => q.slot === slot);
  if (same.length >= c.rules.turretPerSlot)
    s.turrets.splice(s.turrets.indexOf(same[0]!), 1);
  if (s.turrets.length >= c.rules.turretGlobalCap) s.turrets.shift();
  const { x, y } = s.player;
  s.turrets.push({
    id: s.nextEntityId++,
    x,
    y,
    prevX: x,
    prevY: y,
    radius: 0,
    slot,
    tier,
    ticksLeft: ticks(t.turretLifeSec),
    cooldownTicks: 0,
    aimX: 1,
    aimY: 0,
  });
}

export function fire(f: Frame) {
  const { s, c, events } = f,
    p = s.player;
  // 当前 tick 已开火，跳过接下来的 N-1 个 tick。
  const cooldown = (sec: number) =>
    ticks(
      Math.max(
        c.rules.minCooldownSec,
        sec / (1 + combatStats(s, c).attackSpeedPct / 100),
      ),
    ) - 1;
  if (s.turrets.length) s.turrets = s.turrets.filter((q) => --q.ticksLeft > 0);
  s.weapons.forEach((w, i) => {
    if (!w) return;
    if (w.cooldownTicks > 0) {
      w.cooldownTicks--;
      return;
    }
    const { weaponId, tier } = w,
      slot = i as SlotIndex,
      def = c.weapons[weaponId];
    const target =
      weaponId === "mini_turret"
        ? undefined
        : targetOf(f, p, def.range, weaponId === "think_ray");
    if (!target && weaponId !== "mini_turret") return;
    events.push({
      type: "weapon_fired",
      weaponId,
      tier,
      slot,
      x: p.x,
      y: p.y,
      targetX: target?.x ?? p.x,
      targetY: target?.y ?? p.y,
    });
    const sec = def.tiers[tier - 1]!.cooldownSec;
    w.cooldownTicks =
      weaponId === "mini_turret" ? ticks(sec) - 1 : cooldown(sec);
    if (weaponId === "mini_turret") place(f, slot, tier);
    else if (weaponId === "think_ray" && target) {
      const t = c.weapons.think_ray.tiers[tier - 1]!;
      const { damage, crit } = rollDamage(f, t, t.bonusCritChance);
      hit(f, target, weaponId, tier, damage, crit);
      if (t.explosion) {
        const { radius, damageRatio } = t.explosion;
        events.push({ type: "explosion", x: target.x, y: target.y, radius });
        for (const other of s.enemies)
          if (
            other !== target &&
            other.hp > 0 &&
            dist(target, other) <= radius + other.radius
          )
            hit(
              f,
              other,
              weaponId,
              tier,
              Math.round(damage * damageRatio),
              false,
            );
      }
    } else if (weaponId !== "think_ray" && target)
      launch(f, p, target, weaponId, tier);
  });
  for (const q of s.turrets) {
    if (q.cooldownTicks > 0) {
      q.cooldownTicks--;
      continue;
    }
    const def = c.weapons.mini_turret,
      target = targetOf(f, q, def.range);
    if (!target) continue;
    const dir = launch(f, q, target, "mini_turret", q.tier);
    q.aimX = dir.x;
    q.aimY = dir.y;
    q.cooldownTicks = cooldown(def.tiers[q.tier - 1]!.turretFireCooldownSec);
    events.push({ type: "turret_fired", turretId: q.id, x: q.x, y: q.y });
  }
}

export function scatter(
  s: Frame["s"],
  e: Point & { radius: number },
  kind: PickupState["kind"],
  total: number,
  pieces: number,
) {
  function add(kind: PickupState["kind"], value: number) {
    if (!value) return;
    if (s.pickups.length >= 200) {
      const nearest = s.pickups
        .filter((q) => q.kind === kind)
        .sort((a, b) => dist(a, e) - dist(b, e))[0];
      if (nearest) {
        nearest.value += value;
        return;
      }
    }
    const angle = random(s.rng, "combat") * 2 * Math.PI;
    const x = e.x + Math.cos(angle) * e.radius,
      y = e.y + Math.sin(angle) * e.radius;
    s.pickups.push({
      id: s.nextEntityId++,
      x,
      y,
      prevX: x,
      prevY: y,
      radius: 0,
      kind,
      value,
      attracted: false,
    });
  }
  for (let i = 0; i < pieces; i++)
    add(kind, Math.floor(total / pieces) + (i < total % pieces ? 1 : 0));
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
  const mul =
    e.enemyId === "grok_elite" || e.enemyId === "gemini_twin"
      ? 1
      : c.waves[s.wave.wave - 1]!.mobGoldMul;
  scatter(s, e, "gold", goldAmount(s, def.gold, mul), def.goldPieces);
}

function advance(f: Frame, b: ProjectileState) {
  const { s, c } = f;
  const boom =
    b.kind === "boomerang"
      ? c.weapons.boom_whale.tiers[b.tier! - 1]
      : undefined;
  if (boom && b.returning) {
    if (dist(b, s.player) <= boom.catchRadius) return false;
    const dir = direction(b, s.player);
    b.vx = dir.x * boom.returnSpeed;
    b.vy = dir.y * boom.returnSpeed;
  }
  b.prevX = b.x;
  b.prevY = b.y;
  b.x += b.vx / Hz;
  b.y += b.vy / Hz;
  b.ticksLeft--;
  if (!boom)
    return (
      b.ticksLeft > 0 &&
      b.x >= -b.radius &&
      b.y >= -b.radius &&
      b.x <= ARENA_WIDTH + b.radius &&
      b.y <= ARENA_HEIGHT + b.radius &&
      (b.faction !== "enemy" ||
        dist(b, s.player) <= (c.rules.enemyShotMaxDist ?? Infinity))
    );
  if (b.returning)
    return b.ticksLeft > 0 && dist(b, s.player) > boom.catchRadius;
  b.x = Math.min(ARENA_WIDTH, Math.max(0, b.x));
  b.y = Math.min(ARENA_HEIGHT, Math.max(0, b.y));
  return true;
}

export function shoot(f: Frame) {
  const { s, c } = f;
  s.projectiles = s.projectiles.filter((b) => {
    if (!advance(f, b)) return false;
    if (b.faction === "enemy") return true;
    const prev = { x: b.prevX, y: b.prevY };
    const targets = s.enemies.filter(
      (e) =>
        e.hp > 0 &&
        Math.abs(b.x - e.x) <= b.radius + e.radius &&
        Math.abs(b.y - e.y) <= b.radius + e.radius &&
        !b.hitIds.includes(e.id) &&
        dist(b, e) <= b.radius + e.radius,
    );
    targets.sort((a, z) => dist(prev, a) - dist(prev, z) || a.id - z.id);
    for (const e of targets) {
      b.hitIds.push(e.id);
      hit(f, e, b.sourceWeapon!, b.tier!, b.damage, b.crit);
      if (b.hitsLeft !== null && --b.hitsLeft === 0) return false;
    }
    // 折返点属于去程，结算后再清空命中记录。
    if (
      b.kind === "boomerang" &&
      !b.returning &&
      (b.ticksLeft <= 0 ||
        b.x === 0 ||
        b.y === 0 ||
        b.x === ARENA_WIDTH ||
        b.y === ARENA_HEIGHT)
    ) {
      b.returning = true;
      b.hitIds = [];
      b.ticksLeft = ticks(
        c.weapons.boom_whale.tiers[b.tier! - 1]!.maxReturnSec,
      );
    }
    return true;
  });
  s.enemies = s.enemies.filter((e) => e.hp > 0);
}
export function collect({ s, c, events }: Frame) {
  const p = s.player,
    left = s.wave.sweepTicksLeft;
  s.pickups = s.pickups.filter((q) => {
    q.prevX = q.x;
    q.prevY = q.y;
    const d = dist(q, p);
    if (left || d <= p.stats.pickupRadius) q.attracted = true;
    if (!q.attracted) return true;
    const step = Math.max(c.rules.pickupFlySpeed / Hz, left ? d / left : 0);
    if (d > step) {
      q.x += ((p.x - q.x) * step) / d;
      q.y += ((p.y - q.y) * step) / d;
      if (d - step > c.rules.pickupCollectDist) return true;
    }
    events.push({
      type: "pickup_collected",
      kind: q.kind,
      value: q.value,
      x: p.x,
      y: p.y,
    });
    if (q.kind === "gold") {
      s.gold += q.value;
      s.stats.goldCollected += q.value;
    } else {
      s.xp += q.value;
      while (s.xp >= s.xpNeed) {
        s.xp -= s.xpNeed;
        s.xpNeed = xpNeed(c, ++s.level);
        if (s.config?.levelUpEnabled) s.pendingLevelUps++;
        events.push({ type: "level_gained", level: s.level });
      }
    }
    return false;
  });
}

// 出场 tick 保留完整的首发倒计时，之后按 1/60 秒推进。
export function enemyFire({ s, c, events }: Frame, firstNewId: number) {
  const hold = ticks(c.rules.enemyHoldFireSec ?? 0);
  for (const e of s.enemies) {
    if (
      (e.enemyId !== "ad_turret" && e.enemyId !== "gemini_twin") ||
      e.bossPhase === "burnout" ||
      e.action !== "move" ||
      e.id >= firstNewId
    )
      continue;
    // 准备开火时离框，回到框内仍需完整预警。
    if (e.shotCooldownTicks <= hold && !inSight(s.player, e)) {
      e.shotCooldownTicks = hold;
      continue;
    }
    if (--e.shotCooldownTicks > 0) continue;
    const cycle =
      e.bossPhase === "god" ? c.enemies.gemini_twin.phaseCycle : undefined;
    const shot = cycle?.godShot ?? c.enemies[e.enemyId].shot,
      count =
        cycle &&
        !s.enemies.some(
          (other) => other !== e && other.enemyId === "gemini_twin",
        )
          ? cycle.godSoloShotCount
          : shot.count,
      dir = direction(e, s.player);
    e.shotCooldownTicks = ticks(shot.intervalSec);
    const { x, y, id, enemyId } = e;
    for (let i = 0; i < count; i++) {
      const angle = ((i - (count - 1) / 2) * shot.spreadDeg * Math.PI) / 180;
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      s.projectiles.push({
        id: s.nextEntityId++,
        x,
        y,
        prevX: x,
        prevY: y,
        radius: shot.radius,
        kind: enemyId === "ad_turret" ? "enemy_orb" : "enemy_star",
        faction: "enemy",
        vx: (dir.x * cos - dir.y * sin) * shot.speed,
        vy: (dir.x * sin + dir.y * cos) * shot.speed,
        damage: shot.damage,
        crit: false,
        tier: null,
        sourceWeapon: null,
        ticksLeft:
          shot.maxTravel === null
            ? Number.MAX_SAFE_INTEGER
            : ticks(shot.maxTravel / shot.speed),
        hitsLeft: 1,
        hitIds: [],
        returning: false,
      });
    }
    events.push({ type: "enemy_fired", id, enemyId, x, y });
  }
}
