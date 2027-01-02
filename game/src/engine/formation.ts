import {
  WALKABLE,
  TICKS_PER_SECOND,
  type GameContent,
  type GameState,
  type SlotIndex,
  type Tier,
  type TurretState,
  type WeaponId,
  type WaveRuntime,
} from "../contract/types";
import { distance } from "./obstacle";
import type { Frame } from "./state";

export type Rotation = {
  expires: number;
  fired: Set<number>;
  targets: Map<number, number>;
};
export type Formation = {
  active: Set<WeaponId>;
  placements: number[];
  rotations: Map<WeaponId, Rotation>;
};
// 私有调度记录按波隔离。换波、重开自然丢弃，不把 Set/Map 放进 JSON 快照。
const waves = new WeakMap<WaveRuntime, Formation>();
export function formation(s: GameState) {
  let result = waves.get(s.wave);
  if (!result) {
    result = { active: new Set(), placements: [], rotations: new Map() };
    waves.set(s.wave, result);
  }
  return result;
}

export function mounts(s: GameState, c: GameContent) {
  const cfg = c.weaponCoordination;
  if (!cfg) return;
  const n = s.weapons.filter(Boolean).length;
  const points = (s.weaponMounts ??= []);
  let j = 0;
  s.weapons.forEach((w, i) => {
    if (!w) return;
    const a =
      ((s.tick * cfg.orbitDegPerTick) / 180 - 0.5 + (2 * j) / n) * Math.PI;
    const recoilPx = w.lastFiredTick === s.tick ? (cfg.recoilPx ?? 0) : 0;
    const x = s.player.x + Math.cos(a) * cfg.orbitRadius;
    const y = s.player.y + Math.sin(a) * cfg.orbitRadius;
    points[j++] = {
      slot: i as SlotIndex,
      weaponId: w.weaponId,
      tier: w.tier,
      x,
      y,
      recoilPx,
    };
  });
  points.length = j;
}

export function resetSlots(s: GameState, c: GameContent) {
  const lead = new Map<WeaponId, number>();
  s.weapons.forEach((w, i) => {
    if (!w) return;
    delete w.lastTargetId;
    delete w.lastFiredTick;
    const delay = Math.round(
      (c.weaponCoordination?.initialDelayPerSlot ??
        TICKS_PER_SECOND * c.rules.slotFireStaggerSec) * i,
    );
    if (!lead.has(w.weaponId)) lead.set(w.weaponId, delay);
    w.cooldownTicks = lead.get(w.weaponId)!;
  });
  mounts(s, c);
}

export function deploy({ s, c }: Frame, slot: SlotIndex, tier: Tier) {
  // v7 没有协调表。旧配置也要经过同一套合法性检查，不能回退到玩家脚下。
  const cfg = c.weaponCoordination;
  const count = formation(s).placements;
  const same = s.turrets.filter((q) => q.slot === slot);
  const replace =
    same.length >= c.rules.turretPerSlot
      ? same[0]
      : s.turrets.length >= c.rules.turretGlobalCap
        ? s.turrets[0]
        : undefined;
  const gap = cfg?.turretClearance ?? 4;
  const min = cfg?.turretMinDistance ?? 36;
  const radius = cfg?.turretRadius ?? 14;
  const candidates = cfg?.turretCandidates ?? 12;
  const occupied = [
    s.player,
    ...s.enemies.filter((e) => e.hp > 0),
    ...s.spawnMarkers.map((m) => ({
      x: m.x,
      y: m.y,
      radius: c.enemies[m.enemyId].radius,
    })),
  ];
  const step = (2 * Math.PI) / candidates;
  const base =
    -Math.PI / 2 +
    (2 * Math.PI * slot) / s.weapons.length +
    (count[slot] ?? 0) * step;
  for (const ring of cfg?.turretRings ?? [56, 88, 120])
    for (let i = 0; i < candidates; i++) {
      const a = base + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * step;
      const x = s.player.x + ring * Math.cos(a),
        y = s.player.y + ring * Math.sin(a);
      if (
        x - radius < WALKABLE.minX ||
        x + radius > WALKABLE.maxX ||
        y - radius < WALKABLE.minY ||
        y + radius > WALKABLE.maxY
      )
        continue;
      if (
        occupied.some(
          (e) => Math.hypot(x - e.x, y - e.y) < radius + e.radius + gap,
        )
      )
        continue;
      if (
        s.obstacles?.some(
          (w) => distance(w, { x, y }) < radius + w.radius + gap,
        )
      )
        continue;
      if (
        s.turrets.some(
          (q) => q !== replace && Math.hypot(x - q.x, y - q.y) < min,
        )
      )
        continue;
      if (replace) s.turrets.splice(s.turrets.indexOf(replace), 1);
      const tower: TurretState = {
        id: s.nextEntityId++,
        slot,
        tier,
        x,
        y,
        prevX: x,
        prevY: y,
        radius,
        ticksLeft: Math.round(
          TICKS_PER_SECOND *
            c.weapons.mini_turret.tiers[tier - 1]!.turretLifeSec,
        ),
        aimX: 1,
        aimY: 0,
        cooldownTicks: 0,
        barrelIndex: 0,
      };
      count[slot] = (count[slot] ?? 0) + 1;
      s.turrets.push(tower);
      return tower;
    }
}
