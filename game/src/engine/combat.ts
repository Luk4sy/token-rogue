import {
  ARENA_WIDTH,
  ARENA_HEIGHT,
  TICKS_PER_SECOND as Hz,
  type EnemyState,
  type PickupState,
  type SlotIndex,
} from "../contract/types";
import { dist } from "./movement";
import { random, ticks, xpNeed, type Frame } from "./state";
export function fire({ s, c, events }: Frame) {
  const p = s.player,
    a = p.stats,
    r = c.rules;
  s.weapons.forEach((w, i) => {
    if (!w || w.weaponId !== "whale_gun") return;
    if (w.cooldownTicks > 0) {
      w.cooldownTicks--;
      return;
    }
    const gun = c.weapons.whale_gun,
      t = gun.tiers[w.tier - 1]!;
    let target: EnemyState | undefined,
      best = Infinity;
    for (const e of s.enemies) {
      const d = dist(p, e);
      if (d <= gun.range && d < best) {
        target = e;
        best = d;
      }
    }
    if (!target) return;
    const crit =
      random(s.rng, "combat") * 100 < Math.min(a.critChance, r.critChanceCap);
    const damage = Math.round(
      t.damage * (1 + a.damagePct / 100) * (crit ? r.critMultiplier : 1),
    );
    const vx = (best ? (target.x - p.x) / best : 1) * t.projectileSpeed,
      vy = (best ? (target.y - p.y) / best : 0) * t.projectileSpeed;
    s.projectiles.push({
      id: s.nextEntityId++,
      kind: "whale",
      faction: "player",
      x: p.x,
      y: p.y,
      prevX: p.x,
      prevY: p.y,
      radius: t.projectileRadius,
      vx,
      vy,
      damage,
      crit,
      tier: w.tier,
      sourceWeapon: w.weaponId,
      ticksLeft:
        t.maxTravel === null
          ? Number.MAX_SAFE_INTEGER
          : ticks(t.maxTravel / t.projectileSpeed),
      hitsLeft: t.maxHits,
      hitIds: [],
      returning: false,
    });
    events.push({
      type: "weapon_fired",
      weaponId: w.weaponId,
      tier: w.tier,
      slot: i as SlotIndex,
      x: p.x,
      y: p.y,
      targetX: target.x,
      targetY: target.y,
    });
    // 此 tick 已开火，余下 N-1 个 tick 跳过。
    w.cooldownTicks =
      ticks(
        Math.max(
          r.minCooldownSec,
          t.cooldownSec / (1 + a.attackSpeedPct / 100),
        ),
      ) - 1;
  });
}

function drop({ s, c }: Frame, e: EnemyState) {
  const def = c.enemies[e.enemyId];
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
  add("xp", def.xp);
  const mul = c.waves[s.wave.wave - 1]!.mobGoldMul;
  s.goldCarry +=
    def.gold * Math.round(mul * 100) * (100 + s.player.stats.goldDropPct);
  const total = Math.floor(s.goldCarry / 10000);
  s.goldCarry %= 10000;
  for (let i = 0; i < def.goldPieces; i++)
    add(
      "gold",
      Math.floor(total / def.goldPieces) + (i < total % def.goldPieces ? 1 : 0),
    );
}

export function shoot(f: Frame) {
  const { s, events } = f;
  s.projectiles = s.projectiles.filter((b) => {
    b.prevX = b.x;
    b.prevY = b.y;
    b.x += b.vx / Hz;
    b.y += b.vy / Hz;
    if (
      --b.ticksLeft <= 0 ||
      b.x < -b.radius ||
      b.y < -b.radius ||
      b.x > ARENA_WIDTH + b.radius ||
      b.y > ARENA_HEIGHT + b.radius
    )
      return false;
    const prev = { x: b.prevX, y: b.prevY };
    const hit = s.enemies.filter(
      (e) =>
        e.hp > 0 &&
        !b.hitIds.includes(e.id) &&
        dist(b, e) <= b.radius + e.radius,
    );
    hit.sort((a, z) => dist(prev, a) - dist(prev, z) || a.id - z.id);
    for (const e of hit) {
      b.hitIds.push(e.id);
      e.hp = Math.max(0, e.hp - b.damage);
      s.stats.damageByWeapon.whale_gun += b.damage;
      const info = { id: e.id, enemyId: e.enemyId, x: e.x, y: e.y };
      events.push({
        type: "enemy_hit",
        ...info,
        damage: b.damage,
        crit: b.crit,
        weaponId: "whale_gun",
      });
      if (!e.hp) {
        events.push({ type: "enemy_killed", ...info });
        s.stats.kills++;
        s.stats.killsByEnemy[e.enemyId]++;
        drop(f, e);
      }
      if (b.hitsLeft !== null && --b.hitsLeft === 0) return false;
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
        events.push({ type: "level_gained", level: s.level });
      }
    }
    return false;
  });
}
