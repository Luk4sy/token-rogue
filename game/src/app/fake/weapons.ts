/** v8 预览。一轮只发一条事件，先定主靶，再发弹和结算射线。 */
import type { EnemyState, GameEvent, GameState, ShotRef, VolleyShot, WeaponVolley } from "../../contract/types";
import type { Battle } from "./battle";
import { BOOM_RADIUS, GUN_RADIUS, RAY_CRIT, TURRET_LIFE } from "./catalog";
import { cfg, muzzle, placement, previewPattern, rad, towerRadius, updateMounts } from "./formations";
import { body, direction, dist } from "./geometry";
import { addShot, hitEnemy } from "./projectiles";
import { allocation, baseDamage, period, readySlots, type Allocation, type Coordination, type Emitter, type Plan } from "./targeting";

function roll(b: Battle, w: Emitter) {
  const bonus = w.weaponId === "think_ray" ? RAY_CRIT[w.tier - 1]! : 0;
  const crit = b.random() * 100 < Math.min(75, b.state.player.stats.critChance + bonus);
  return { crit, damage: Math.round(baseDamage(b.state, w.weaponId, w.tier) * (crit ? 1.7 : 1)) };
}
function fire(s: GameState, events: GameEvent[], w: Emitter, target: EnemyState | null, shots: VolleyShot[], turretId?: number) {
  const { slot, weaponId, tier, from: { x, y } } = w;
  const volleyId = s.nextVolleyId ?? 1;
  s.nextVolleyId = volleyId + 1;
  const volley: WeaponVolley = { volleyId, tick: s.tick, slot, weaponId, tier, targetId: target?.id ?? null,
    shots, ...(turretId !== undefined && { turretId }) };
  if (w.tower) events.push({ type: "turret_fired", turretId: w.tower.id, x, y, volley });
  else {
    s.weapons[slot]!.lastFiredTick = s.tick;
    if (target) s.weapons[slot]!.lastTargetId = target.id;
    events.push({ type: "weapon_fired", weaponId, tier, slot, x, y,
      targetX: target?.x ?? x, targetY: target?.y ?? y, volley });
  }
  return (shotIndex: number): ShotRef => ({ slot, volleyId, shotIndex, ...(turretId !== undefined && { turretId }) });
}

function deploy(s: GameState, w: Emitter, coord: Coordination) {
  const { slot, tier } = w;
  const mine = s.turrets.filter(t => t.slot === slot);
  const extra = mine.length >= 2 ? mine[0] : s.turrets.length >= 10 ? s.turrets[0] : null;
  const turns = coord.turns[slot] ?? 0;
  const p = placement(s, slot, turns, extra?.id);
  if (!p) {
    s.weapons[slot]!.cooldownTicks = cfg.turretRetryTicks;
    return;
  }
  if (extra) s.turrets = s.turrets.filter(t => t !== extra);
  const tower = { ...body(s, p, towerRadius), slot, tier, ticksLeft: TURRET_LIFE[tier - 1]! * 60,
    cooldownTicks: 0, aimX: 1, aimY: 0 };
  s.turrets.push(tower);
  coord.turns[slot] = (turns + 1) % cfg.turretCandidates;
  s.weapons[slot]!.cooldownTicks = period(s, w.weaponId, tier);
  return { emitter: { ...w, from: p }, turretId: tower.id };
}

function ray(b: Battle, events: GameEvent[], w: Plan) {
  const { state: s } = b;
  const { target, tier, weaponId, from } = w;
  const branch = previewPattern(weaponId, tier).branch;
  const burst = tier === 4;
  const nearby = s.enemies.filter(e => e.hp > 0 && e.id !== target.id &&
    dist(target, e) <= (branch?.radius ?? 70) + e.radius);
  const others = burst ? nearby : !branch || target.invulnerable ? [] :
    nearby.sort((a, b) => b.hp - a.hp || dist(a, target) - dist(b, target) || a.id - b.id).slice(0, branch.count);
  const endpoints = burst ? [target] : [target, ...others];
  const shots: VolleyShot[] = endpoints.map((e, shotIndex) => ({
    kind: "ray", shotIndex, x: shotIndex ? target.x : from.x, y: shotIndex ? target.y : from.y,
    targetId: e.id, targetX: e.x, targetY: e.y, vx: 0, vy: 0,
  }));
  const ref = fire(s, events, w, target, shots);
  const { damage, crit } = roll(b, w);
  hitEnemy(b, target, damage, crit, weaponId, tier, events, ref(0));
  if (burst) events.push({ type: "explosion", x: target.x, y: target.y, radius: 70, shot: ref(0) });
  others.forEach((e, i) => hitEnemy(b, e, Math.round(damage * (branch?.damageRatio ?? 0.5)),
    false, weaponId, tier, events, ref(burst ? 0 : i + 1)));
}

function launch(b: Battle, events: GameEvent[], w: Plan, plan: Allocation) {
  const { state: s } = b;
  const { weaponId: id, tier, target, from, tower } = w;
  const spec = previewPattern(id, tier);
  const shots: VolleyShot[] = [];
  const ref = fire(s, events, w, target, shots, tower?.id);
  const aim = Math.atan2(target.y - from.y, target.x - from.x);
  const max = rad(Math.max(...spec.lanes.map(l => Math.abs(l.angleDeg))));
  const radius = (id === "boom_whale" ? BOOM_RADIUS : GUN_RADIUS)[tier - 1]!;
  const focus = Math.asin(Math.min(1, (target.radius + radius - (spec.focusMargin ?? 0)) / Math.max(1, dist(from, target))));
  const hit = new Set([target.id]);
  for (const lane of spec.lanes) {
    const i = shots.length;
    const angle = rad(lane.angleDeg);
    const delta = (e: EnemyState) => {
      const diff = Math.atan2(e.y - from.y, e.x - from.x) - aim;
      return Math.atan2(Math.sin(diff), Math.cos(diff));
    };
    const side = i && (tower || angle) ? plan.pick(w, e => !hit.has(e.id) &&
      (!!tower || (Math.sign(delta(e)) === Math.sign(angle) && Math.abs(delta(e) - angle) <= rad(spec.sideAimDeg ?? 0)))) : undefined;
    const lock = side ?? target;
    hit.add(lock.id);
    if (i && !(id === "whale_gun" && tier === 2)) plan.reserve(w, lock);
    const offset = spec.alternateBarrels && tower?.barrelIndex ? -lane.offset : lane.offset;
    const start = muzzle(s, from, aim, offset);
    const directionAngle = tower || side ? Math.atan2(lock.y - start.y, lock.x - start.x) :
      aim + (max ? angle * Math.min(1, focus / max) : 0);
    const kind = tower ? "turret_shot" : id === "whale_gun" ? "whale" : "boomerang";
    const p = addShot(b, kind, start, directionAngle, tier);
    p.shot = ref(i);
    Object.assign(p, roll(b, w));
    const speed = Math.hypot(p.vx, p.vy);
    p.estimate = { targetId: lock.id, damage: Math.round(baseDamage(s, id, tier)),
      expiresTick: s.tick + Math.ceil(60 * dist(start, lock) / speed) + cfg.estimateGraceTicks };
    if (kind === "boomerang") p.curve = { ...start, nominalDeg: lane.angleDeg,
      amplitude: spec.lateralAmplitude ?? 0, totalTicks: p.ticksLeft };
    shots.push({ kind: "projectile", shotIndex: i, projectileId: p.id, ...start, vx: p.vx, vy: p.vy,
      targetId: lock.id, targetX: lock.x, targetY: lock.y, nominalDeg: lane.angleDeg });
  }
  if (tower) {
    const dir = direction(from, target);
    tower.aimX = dir.x; tower.aimY = dir.y;
    if (spec.alternateBarrels) tower.barrelIndex = tower.barrelIndex ? 0 : 1;
  }
}

export function fireWeapons(b: Battle, events: GameEvent[]) {
  const s = b.state;
  const coord: Coordination = b.coordination ??= { started: new Set(), rotations: new Map(), turns: [] };
  s.turrets = s.turrets.filter(t => --t.ticksLeft > 0);
  const plan = allocation(s, coord);
  // 选位时立即占位，发布和分配轮号则与其他武器共用槽序队列。
  const queued: (Plan | { emitter: Emitter; turretId: number })[] = [];
  for (const w of readySlots(b, coord)) {
    if (w.weaponId === "mini_turret") {
      const deployment = deploy(s, w, coord);
      if (deployment) queued.push(deployment);
    } else {
      const target = plan.main(w);
      if (target) queued.push({ ...w, target });
    }
  }
  for (const tower of s.turrets) {
    if (tower.cooldownTicks > 0 && --tower.cooldownTicks > 0) continue;
    const w: Emitter = { slot: tower.slot, tier: tower.tier, weaponId: "mini_turret", tower, from: tower };
    const target = plan.main(w);
    if (target) queued.push({ ...w, target });
  }
  for (const w of queued) {
    if ("emitter" in w) {
      const { emitter, turretId } = w;
      fire(s, events, emitter, null, [
        { kind: "deploy", turretId, shotIndex: 0, ...emitter.from, vx: 0, vy: 0 },
      ], turretId);
      continue;
    }
    if (w.target.hp <= 0) {
      const next = plan.main(w);
      if (!next) continue;
      w.target = next;
    }
    (w.tower ?? s.weapons[w.slot]!).cooldownTicks = period(s, w.weaponId, w.tier, !!w.tower);
    if (w.weaponId === "think_ray") {
      const before = new Map(s.enemies.map(e => [e.id, e.hp]));
      ray(b, events, w);
      plan.settleRay(before, w.target, w.tier);
    } else launch(b, events, w, plan);
  }
  updateMounts(s);
}
