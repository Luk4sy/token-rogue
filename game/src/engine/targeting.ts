import type {
  EnemyState,
  GameState,
  MapPoint,
  SlotIndex,
  Tier,
  TurretState,
  WeaponId,
} from "../contract/types";
import { combatStats, ticks, type Frame } from "./state";
import { deploy, formation, type Rotation } from "./formation";

export const distanceTo = (a: MapPoint, b: MapPoint) =>
  Math.hypot(a.x - b.x, a.y - b.y);
export type Emitter = {
  slot: SlotIndex;
  weaponId: WeaponId;
  tier: Tier;
  origin: MapPoint;
  tower?: TurretState;
  period: number;
};
export type Plan = Emitter & {
  target: EnemyState;
  candidates: EnemyState[];
  amount: number;
  rotation: Rotation;
};
export type Deployment = { deployed: TurretState };

function candidates({ s, c }: Frame, source: Emitter) {
  const range = c.weapons[source.weaponId].range;
  const live = s.enemies.filter(
    (e) => e.hp > 0 && distanceTo(source.origin, e) <= range,
  );
  const pool = live.some((e) => !e.invulnerable)
    ? live.filter((e) => !e.invulnerable)
    : live;
  return pool.sort(
    (a, b) =>
      (source.weaponId === "think_ray" ? b.hp - a.hp : 0) ||
      distanceTo(source.origin, a) - distanceTo(source.origin, b) ||
      a.id - b.id,
  );
}

export function prune(s: GameState) {
  for (const p of s.projectiles)
    if (p.estimate) {
      const { targetId, expiresTick } = p.estimate;
      if (
        p.returning ||
        p.hitIds.length ||
        s.tick >= expiresTick ||
        !s.enemies.some((e) => e.id === targetId && e.hp > 0)
      )
        delete p.estimate;
    }
}

export class Budget {
  private amounts = new Map<number, number>();
  private selected = new Set<number>();
  constructor(s: GameState) {
    for (const q of s.projectiles)
      if (q.estimate) this.add(q.estimate.targetId, q.estimate.damage);
  }
  add(id: number, damage: number) {
    this.amounts.set(id, (this.amounts.get(id) ?? 0) + damage);
  }
  reserve(e: EnemyState, damage: number) {
    this.selected.add(e.id);
    this.add(e.id, damage);
  }
  choose(pool: EnemyState[], seen: Map<number, number>, side = false) {
    const free = (e: EnemyState) => e.hp > (this.amounts.get(e.id) ?? 0);
    const fresh = pool.find(
      (e) => free(e) && !this.selected.has(e.id) && !seen.has(e.id),
    );
    return side
      ? fresh
      : (fresh ?? pool.find(free) ?? pool.find((e) => e.hp > 0));
  }
}

function ready(f: Frame) {
  const { s, c } = f,
    state = formation(s);
  const stats = combatStats(s, c);
  const period = (sec: number) =>
    ticks(
      Math.max(c.rules.minCooldownSec, sec / (1 + stats.attackSpeedPct / 100)),
    );
  const groups = new Map<WeaponId, Emitter[]>();
  s.weapons.forEach((w, i) => {
    if (!w) return;
    const { weaponId, tier } = w;
    const sec = c.weapons[weaponId].tiers[tier - 1]!.cooldownSec;
    const group = groups.get(weaponId) ?? [];
    group.push({
      slot: i as SlotIndex,
      weaponId,
      tier,
      origin: s.player,
      period: weaponId === "mini_turret" ? ticks(sec) : period(sec),
    });
    groups.set(weaponId, group);
  });
  // 先等组首延迟及首次接敌，再展开相位。短暂断靶不重排未冷却的槽。
  for (const [id, group] of groups) {
    const available =
      id === "mini_turret" ||
      s.enemies.some(
        (e) => e.hp > 0 && distanceTo(e, s.player) <= c.weapons[id].range,
      );
    if (!available && group.every((q) => !s.weapons[q.slot]!.cooldownTicks)) {
      state.active.delete(id);
      state.rotations.delete(id);
    }
    if (
      !state.active.has(id) &&
      available &&
      !s.weapons[group[0]!.slot]!.cooldownTicks
    ) {
      const shortest = Math.min(...group.map((q) => q.period));
      group.forEach(
        (q, j) =>
          (s.weapons[q.slot]!.cooldownTicks = Math.floor(
            (j * shortest) / group.length,
          )),
      );
      state.active.add(id);
    }
  }
  s.turrets = s.turrets.filter((q) => --q.ticksLeft > 0);
  const queue: (Emitter | Deployment)[] = [];
  for (const q of [...groups.values()].flat().sort((a, b) => a.slot - b.slot)) {
    const w = s.weapons[q.slot]!;
    if (w.cooldownTicks > 0) {
      w.cooldownTicks--;
      continue;
    }
    if (q.weaponId === "mini_turret") {
      const tower = deploy(f, q.slot, q.tier);
      if (!tower) {
        w.cooldownTicks = (c.weaponCoordination?.turretRetryTicks ?? 12) - 1;
        continue;
      }
      w.cooldownTicks = q.period - 1;
      w.lastFiredTick = s.tick;
      queue.push({ deployed: tower });
    } else queue.push(q);
  }
  const towers: Emitter[] = s.turrets.map((tower) => ({
    tower,
    origin: tower,
    slot: tower.slot,
    tier: tower.tier,
    weaponId: "mini_turret",
    period: period(
      c.weapons.mini_turret.tiers[tower.tier - 1]!.turretFireCooldownSec,
    ),
  }));
  groups.set("mini_turret", towers);
  for (const q of towers) {
    if (q.tower!.cooldownTicks > 0) q.tower!.cooldownTicks--;
    else queue.push(q);
  }
  return { groups, queue };
}

const key = (q: Emitter) => q.tower?.id ?? q.slot;
export function allocate(f: Frame) {
  const { s, c } = f;
  prune(s);
  const { groups, queue } = ready(f);
  const { rotations } = formation(s);
  const budget = new Budget(s);
  const plans: (Plan | Deployment)[] = [];
  for (const [id, rotation] of rotations) {
    const group = groups.get(id);
    if (
      !group?.length ||
      group.every((q) => rotation.fired.has(key(q))) ||
      s.tick >= rotation.expires
    ) {
      rotations.delete(id);
      continue;
    }
    for (const [target, owner] of rotation.targets) {
      const e = s.enemies.find((e) => e.id === target && e.hp > 0);
      if (
        !e ||
        !group.some(
          (q) =>
            key(q) === owner && distanceTo(e, q.origin) <= c.weapons[id].range,
        )
      )
        rotation.targets.delete(target);
    }
  }
  // 先锁定全部主靶，之后才允许副弹使用剩余预算。
  for (const q of queue) {
    if ("deployed" in q) {
      plans.push(q);
      continue;
    }
    const pool = candidates(f, q);
    if (!pool.length) continue;
    const id = q.weaponId;
    const rotation = rotations.get(id) ?? {
      expires: s.tick + Math.min(...groups.get(id)!.map((m) => m.period)),
      fired: new Set<number>(),
      targets: new Map<number, number>(),
    };
    rotations.set(id, rotation);
    const target = budget.choose(pool, rotation.targets)!;
    const tier = c.weapons[id].tiers[q.tier - 1]!;
    const count =
      id === "whale_gun" && q.tier === 2
        ? (tier.pattern?.lanes.length ?? 1)
        : 1;
    const amount =
      Math.round(tier.damage * (1 + combatStats(s, c).damagePct / 100)) * count;
    budget.reserve(target, amount);
    rotation.fired.add(key(q));
    rotation.targets.set(target.id, key(q));
    plans.push({ ...q, target, candidates: pool, amount, rotation });
  }
  return { plans, budget };
}

export function retarget(f: Frame, q: Plan, budget: Budget) {
  if (q.target.hp > 0) return true;
  budget.add(q.target.id, -q.amount);
  q.candidates = candidates(f, q);
  const target = budget.choose(q.candidates, q.rotation.targets);
  if (!target) return false;
  q.target = target;
  budget.reserve(target, q.amount);
  q.rotation.targets.set(target.id, key(q));
  return true;
}
