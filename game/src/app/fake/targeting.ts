import type { EnemyState, GameState, SlotIndex, Tier, TurretState, WeaponId } from "../../contract/types";
import type { Battle } from "./battle";
import { BOOM_COOLDOWN, GUN_COOLDOWN, RAY_COOLDOWN, TURRET_COOLDOWN, TURRET_FIRE, WEAPONS } from "./catalog";
import { NODE_OVERCLOCK_DMG_PCT, NODE_OVERCLOCK_SPD_PCT } from "./dataNode";
import { cfg } from "./formations";
import { dist, type Point } from "./geometry";

const COOLDOWN = {
  whale_gun: GUN_COOLDOWN, think_ray: RAY_COOLDOWN, boom_whale: BOOM_COOLDOWN, mini_turret: TURRET_COOLDOWN,
};
const RANGE = { whale_gun: 420, think_ray: 460, boom_whale: 360, mini_turret: 320 };
type Rotation = { expires: number; targets: Map<number, number>; fired: Set<number> };
export interface Coordination {
  started: Set<WeaponId>;
  rotations: Map<WeaponId, Rotation>;
  turns: number[];
}
export interface Emitter {
  slot: SlotIndex;
  weaponId: WeaponId;
  tier: Tier;
  from: Point;
  tower?: TurretState;
}
export type Plan = Emitter & { target: EnemyState };

export function baseDamage(s: GameState, id: WeaponId, tier: Tier) {
  const p = s.player;
  const pct = p.stats.damagePct + ((p.overclockTicks ?? 0) > 0 ? NODE_OVERCLOCK_DMG_PCT : 0);
  return WEAPONS[id].damage[tier - 1]! * (1 + pct / 100);
}

export function period(s: GameState, id: WeaponId, tier: Tier, tower = false) {
  const sec = (tower ? TURRET_FIRE : COOLDOWN[id])[tier - 1]!;
  if (id === "mini_turret" && !tower) return Math.round(sec * 60);
  const p = s.player;
  const speed = p.stats.attackSpeedPct + ((p.overclockTicks ?? 0) > 0 ? NODE_OVERCLOCK_SPD_PCT : 0);
  return Math.round(Math.max(0.12, sec / (1 + speed / 100)) * 60);
}

/** 倒计时表示离下次尝试尚余多少步。首次有靶才设组相位，不在每轮重排。 */
export function readySlots(b: Battle, coord: Coordination) {
  const s = b.state;
  const slots: Emitter[] = [];
  s.weapons.forEach((w, i) => {
    if (!w) return;
    if (w.cooldownTicks > 0) w.cooldownTicks--;
    slots.push({ slot: i as SlotIndex, weaponId: w.weaponId, tier: w.tier, from: s.player });
  });
  const ready: Emitter[] = [];
  for (const id of new Set(slots.map(w => w.weaponId))) {
    const group = slots.filter(w => w.weaponId === id);
    const available = id === "mini_turret" || s.enemies.some(e => e.hp > 0 && dist(e, s.player) <= RANGE[id]);
    if (!available) {
      if (group.every(w => !s.weapons[w.slot]!.cooldownTicks)) {
        coord.started.delete(id);
        coord.rotations.delete(id);
      }
      continue;
    }
    if (!coord.started.has(id)) {
      if (group.some(w => s.weapons[w.slot]!.cooldownTicks > 0)) continue;
      const min = Math.min(...group.map(w => period(s, id, w.tier)));
      group.forEach((w, j) => { s.weapons[w.slot]!.cooldownTicks = Math.floor(j * min / group.length); });
      coord.started.add(id);
    }
    ready.push(...group.filter(w => !s.weapons[w.slot]!.cooldownTicks));
  }
  return ready.sort((a, b) => a.slot - b.slot);
}

export function initPhases(s: GameState) {
  s.weapons.forEach(w => {
    if (!w) return;
    const first = s.weapons.findIndex(other => other?.weaponId === w.weaponId);
    w.cooldownTicks = 1 + Math.round(first * cfg.initialDelayPerSlot);
    delete w.lastFiredTick;
    delete w.lastTargetId;
  });
}

/** 同一逻辑步共享预计剩余血量；只读当前世界，不改变敌人 HP 或战斗随机流。 */
export function allocation(s: GameState, coord: Coordination) {
  const left = new Map(s.enemies.filter(e => e.hp > 0).map(e => [e.id, e.hp]));
  const used = new Set<number>();
  // 两轮之间短暂出射程也要解除占用。
  for (const [id, rot] of coord.rotations) {
    if (s.tick >= rot.expires) {
      coord.rotations.delete(id);
      continue;
    }
    for (const [targetId, key] of rot.targets) {
      const origin = id === "mini_turret" ? s.turrets.find(t => t.id === key) : s.player;
      const e = s.enemies.find(e => e.id === targetId && e.hp > 0);
      if (!origin || !e || dist(origin, e) > RANGE[id]) rot.targets.delete(targetId);
    }
  }
  for (const p of s.projectiles) {
    const hold = p.estimate;
    if (!hold) continue;
    if (!left.has(hold.targetId) || s.tick >= hold.expiresTick || p.returning || p.hitIds.length) delete p.estimate;
    else left.set(hold.targetId, left.get(hold.targetId)! - hold.damage);
  }
  function reserve(w: Emitter, e: EnemyState, count = 1) {
    used.add(e.id);
    left.set(e.id, (left.get(e.id) ?? e.hp) - count * Math.round(baseDamage(s, w.weaponId, w.tier)));
  }
  function pick(w: Emitter, side?: (e: EnemyState) => boolean) {
    const { weaponId: id, from } = w;
    const all = s.enemies.filter(e => e.hp > 0 && dist(from, e) <= RANGE[id]);
    const vulnerable = all.filter(e => !e.invulnerable);
    const list = (vulnerable.length ? vulnerable : all).sort((a, b) =>
      (id === "think_ray" ? b.hp - a.hp : 0) || dist(from, a) - dist(from, b) || a.id - b.id);
    const rotation = coord.rotations.get(id);
    const free = list.filter(e => (left.get(e.id) ?? 0) > 0);
    const fresh = free.filter(e => !used.has(e.id) && !rotation?.targets.has(e.id));
    if (side) return fresh.find(e => !e.invulnerable && side(e));
    const target = fresh[0] ?? free[0] ?? list[0];
    if (!target) return;
    reserve(w, target, id === "whale_gun" && w.tier === 2 ? 2 : 1);
    return target;
  }
  function main(w: Emitter) {
    const { weaponId: id } = w;
    const group = w.tower ? s.turrets.map(t => ({ key: t.id, from: t, tier: t.tier }))
      : s.weapons.flatMap((v, i) => v?.weaponId === id ? [{ key: i, from: s.player, tier: v.tier }] : []);
    let rot = coord.rotations.get(id);
    if (!rot || s.tick >= rot.expires || group.every(g => rot!.fired.has(g.key))) {
      rot = { expires: s.tick + Math.min(...group.map(g => period(s, id, g.tier, !!w.tower))), targets: new Map(), fired: new Set() };
      coord.rotations.set(id, rot);
    }
    const target = pick(w);
    if (target) {
      const key = w.tower?.id ?? w.slot;
      rot.targets.set(target.id, key);
      rot.fired.add(key);
    }
    return target;
  }
  function settleRay(before: Map<number, number>, main: EnemyState, tier: Tier) {
    // 把主束的预扣换成实际结果，并计入副伤，保留其他尚在途的预扣。
    left.set(main.id, (left.get(main.id) ?? 0) + Math.round(baseDamage(s, "think_ray", tier)));
    for (const e of s.enemies) {
      const hp = before.get(e.id);
      if (hp !== undefined && hp !== e.hp) left.set(e.id, (left.get(e.id) ?? 0) + e.hp - hp);
    }
  }
  return { main, pick, reserve, settleRay };
}
export type Allocation = ReturnType<typeof allocation>;
