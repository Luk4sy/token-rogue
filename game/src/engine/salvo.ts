import {
  WALKABLE,
  TICKS_PER_SECOND as Hz,
  type WeaponTierBase,
  type WeaponVolley,
  type ShotRef,
  type VolleyShot,
  type MapPoint,
} from "../contract/types";
import {
  allocate,
  distanceTo,
  retarget,
  type Budget,
  type Plan,
} from "./targeting";
import { combatStats, random, ticks, type Frame } from "./state";
import { spacing } from "./obstacle";
import { hit } from "./damage";

const rad = Math.PI / 180;
const angleTo = (from: MapPoint, to: MapPoint) =>
  Math.atan2(to.y - from.y, to.x - from.x);

function rollDamage({ s, c }: Frame, t: WeaponTierBase, bonus = 0) {
  const stats = combatStats(s, c);
  const crit =
    random(s.rng, "combat") * 100 <
    Math.min(c.rules.critChanceCap, stats.critChance + bonus);
  return {
    crit,
    damage: Math.round(
      t.damage *
        (1 + stats.damagePct / 100) *
        (crit ? c.rules.critMultiplier : 1),
    ),
  };
}
function ref(v: WeaponVolley, shotIndex: number): ShotRef {
  return {
    slot: v.slot,
    volleyId: v.volleyId,
    shotIndex,
    ...(v.turretId !== undefined && { turretId: v.turretId }),
  };
}
function fireEvent({ s, events }: Frame, v: WeaponVolley, aim: MapPoint) {
  events.push({
    type: "weapon_fired",
    weaponId: v.weaponId,
    slot: v.slot,
    tier: v.tier,
    x: v.targetId === null ? aim.x : s.player.x,
    y: v.targetId === null ? aim.y : s.player.y,
    targetX: aim.x,
    targetY: aim.y,
    volley: v,
  });
}
function ray(f: Frame, q: Plan, v: WeaponVolley, budget: Budget) {
  const { s, c, events } = f,
    main = q.target;
  const tier = c.weapons.think_ray.tiers[q.tier - 1]!;
  const { damage, crit } = rollDamage(f, tier, tier.bonusCritChance);
  const branch = tier.pattern?.branch;
  const area = tier.explosion ?? (!main.invulnerable ? branch : undefined);
  const secondaries = area
    ? s.enemies.filter(
        (e) =>
          e !== main &&
          e.hp > 0 &&
          distanceTo(e, main) <= area.radius + e.radius,
      )
    : [];
  if (branch) {
    secondaries.sort(
      (a, b) =>
        b.hp - a.hp || distanceTo(a, main) - distanceTo(b, main) || a.id - b.id,
    );
    secondaries.splice(branch.count);
  }
  v.shots = [main, ...(branch ? secondaries : [])].map((e, i) => ({
    kind: "ray",
    shotIndex: i,
    x: i ? main.x : q.origin.x,
    y: i ? main.y : q.origin.y,
    vx: 0,
    vy: 0,
    targetId: e.id,
    targetX: e.x,
    targetY: e.y,
  }));
  fireEvent(f, v, main);
  budget.add(main.id, -q.amount);
  hit(f, main, "think_ray", q.tier, damage, crit, ref(v, 0));
  if (!area) return;
  if (tier.explosion)
    events.push({
      type: "explosion",
      shot: ref(v, 0),
      x: main.x,
      y: main.y,
      radius: area.radius,
    });
  secondaries.forEach((e, i) => {
    if (e.hp > 0)
      hit(
        f,
        e,
        "think_ray",
        q.tier,
        Math.round(damage * area.damageRatio),
        false,
        ref(v, branch ? i + 1 : 0),
      );
  });
}

// 偏置不能越过墙胶囊或地图边缘。整个平行组仍使用同一条主轴。
function muzzle({ s }: Frame, p: MapPoint, a: number, offset: number) {
  if (!offset) return p;
  const x = p.x - Math.sin(a) * offset,
    y = p.y + Math.cos(a) * offset;
  if (
    x < WALKABLE.minX ||
    x > WALKABLE.maxX ||
    y < WALKABLE.minY ||
    y > WALKABLE.maxY ||
    s.obstacles?.some(
      (w) => spacing(w, { x1: p.x, y1: p.y, x2: x, y2: y }) <= w.radius,
    )
  )
    return p;
  return { x, y };
}

function projectiles(f: Frame, q: Plan, v: WeaponVolley, budget: Budget) {
  const { s, c } = f,
    { weaponId, tier, origin, tower, target } = q;
  if (weaponId === "think_ray") return;
  const w = c.weapons[weaponId],
    t = w.tiers[tier - 1]!;
  // 旧表 damage 是整发数值，未声明形态时只发一粒轴向弹。
  const pattern = t.pattern;
  const lanes = pattern?.lanes ?? [{ angleDeg: 0, offset: 0 }];
  const speed = "outSpeed" in t ? t.outSpeed : t.projectileSpeed;
  const travel = "maxTravel" in t ? t.maxTravel : w.range;
  const life =
    travel === null ? Number.MAX_SAFE_INTEGER : ticks(travel / speed);
  const axis = angleTo(origin, target);
  const widest = Math.max(...lanes.map((l) => Math.abs(l.angleDeg))) * rad;
  const focus = Math.min(
    widest,
    Math.asin(
      Math.min(
        1,
        (target.radius + t.projectileRadius - (pattern?.focusMargin ?? 0)) /
          Math.max(1, distanceTo(origin, target)),
      ),
    ),
  );
  const used = new Set([target.id]);
  const normal = Math.round(t.damage * (1 + combatStats(s, c).damagePct / 100));
  const shots: VolleyShot[] = [];
  for (const [i, lane] of lanes.entries()) {
    const nominal = lane.angleDeg * rad;
    const alternate = pattern?.alternateBarrels && tower?.barrelIndex;
    const start = muzzle(
      f,
      origin,
      axis,
      alternate ? -lane.offset : lane.offset,
    );
    let aim = target;
    if (i && (tower || nominal)) {
      const others = q.candidates.filter((e) => {
        if (used.has(e.id) || e.invulnerable || e.hp <= 0) return false;
        if (tower) return true;
        const a = angleTo(origin, e) - axis;
        const delta = Math.atan2(Math.sin(a), Math.cos(a));
        return (
          delta * nominal > 0 &&
          Math.abs(delta - nominal) <= (pattern?.sideAimDeg ?? 0) * rad + 1e-10
        );
      });
      aim = budget.choose(others, q.rotation.targets, true) ?? target;
      used.add(aim.id);
      budget.reserve(aim, normal);
    }
    const a = tower
      ? angleTo(start, aim)
      : aim !== target
        ? angleTo(origin, aim)
        : axis + (widest ? (nominal * focus) / widest : 0);
    const vx = Math.cos(a) * speed,
      vy = Math.sin(a) * speed;
    const { x, y } = start,
      id = s.nextEntityId++;
    const estimate = {
      targetId: aim.id,
      damage: normal,
      expiresTick:
        s.tick +
        Math.ceil((Hz * distanceTo(start, aim)) / speed) +
        (c.weaponCoordination?.estimateGraceTicks ?? 2),
    };
    const amplitude = pattern?.lateralAmplitude;
    s.projectiles.push({
      id,
      x,
      y,
      prevX: x,
      prevY: y,
      vx,
      vy,
      radius: t.projectileRadius,
      kind: tower
        ? "turret_shot"
        : weaponId === "boom_whale"
          ? "boomerang"
          : "whale",
      faction: "player",
      sourceWeapon: weaponId,
      tier,
      shot: ref(v, i),
      estimate,
      ...(amplitude && nominal
        ? {
            curve: {
              x,
              y,
              nominalDeg: lane.angleDeg,
              amplitude,
              totalTicks: life,
            },
          }
        : {}),
      ticksLeft: life,
      hitsLeft:
        "maxHits" in t ? t.maxHits : weaponId === "boom_whale" ? null : 1,
      returning: false,
      hitIds: [],
      ...rollDamage(f, t),
    });
    shots.push({
      kind: "projectile",
      shotIndex: i,
      projectileId: id,
      x,
      y,
      vx,
      vy,
      nominalDeg: lane.angleDeg,
      targetX: aim.x,
      targetY: aim.y,
      targetId: aim.id,
    });
  }
  v.shots = shots;
  if (tower) {
    tower.aimX = Math.cos(axis);
    tower.aimY = Math.sin(axis);
    if (pattern?.alternateBarrels)
      tower.barrelIndex = tower.barrelIndex ? 0 : 1;
    f.events.push({
      type: "turret_fired",
      turretId: tower.id,
      x: tower.x,
      y: tower.y,
      volley: v,
    });
  } else fireEvent(f, v, target);
}

export function fire(f: Frame) {
  const { s } = f;
  const { plans, budget } = allocate(f);
  s.nextVolleyId ??= 1;
  for (const q of plans) {
    if ("deployed" in q) {
      const { id, slot, tier, x, y } = q.deployed;
      fireEvent(
        f,
        {
          volleyId: s.nextVolleyId++,
          tick: s.tick,
          slot,
          tier,
          weaponId: "mini_turret",
          turretId: id,
          targetId: null,
          shots: [
            {
              kind: "deploy",
              shotIndex: 0,
              x,
              y,
              vx: 0,
              vy: 0,
              turretId: id,
              targetId: null,
            },
          ],
        },
        q.deployed,
      );
      continue;
    }
    if (!retarget(f, q, budget)) continue;
    const { slot, weaponId, tier, tower, target } = q;
    const v: WeaponVolley = {
      volleyId: s.nextVolleyId++,
      tick: s.tick,
      slot,
      weaponId,
      tier,
      targetId: target.id,
      shots: [],
      ...(tower && { turretId: tower.id }),
    };
    if (tower) tower.cooldownTicks = q.period - 1;
    else {
      const w = s.weapons[slot]!;
      w.cooldownTicks = q.period - 1;
      w.lastTargetId = target.id;
      w.lastFiredTick = s.tick;
    }
    if (weaponId === "think_ray") ray(f, q, v, budget);
    else projectiles(f, q, v, budget);
  }
}
