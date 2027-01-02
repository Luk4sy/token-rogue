/** v8 开发预览，逐项镜像主策表。正式数据、数值检验归 data 和 engine。 */
import type {
  GameState, PerTier, SlotIndex, Tier, VolleyPattern, WeaponCoordination, WeaponId, WeaponMount,
} from "../../contract/types";
import { WALKABLE } from "../../contract/types";
import { BOOM_COOLDOWN, ENEMIES, GUN_COOLDOWN, GUN_HITS, RAY_COOLDOWN, TURRET_COOLDOWN, TURRET_FIRE, WEAPONS } from "./catalog";
import { dist, type Point } from "./geometry";
import { wallDistance } from "./walls";

export const cfg = {
  orbitRadius: 42, orbitDegPerTick: 1, recoilPx: 4, initialDelayPerSlot: 4.8, estimateGraceTicks: 2,
  turretRadius: 14, turretRings: [56, 88, 120], turretCandidates: 12, turretClearance: 4, turretMinDistance: 36, turretRetryTicks: 12,
} satisfies WeaponCoordination;
const labels: Record<WeaponId, PerTier<string>> = {
  whale_gun: ["单发", "平行双发", "三发扇射", "五发齐射"],
  boom_whale: ["直返", "双翼对开", "中轴双翼", "两对交叉"],
  think_ray: ["单束", "分叉 1×15%", "分叉 2×25%", "范围爆破 50%"],
  mini_turret: ["单管", "双管交替", "双管并射", "三管分靶"],
};
const angles = (list: number[]) => list.map(angleDeg => ({ angleDeg, offset: 0 }));
const barrels = (list: number[]) => list.map(offset => ({ angleDeg: 0, offset }));
const patterns: Record<WeaponId, PerTier<Omit<VolleyPattern, "form">>> = {
  whale_gun: [
    { lanes: angles([0]) }, { lanes: barrels([-6, 6]) },
    { lanes: angles([0, -12, 12]), sideAimDeg: 6, focusMargin: 4 },
    { lanes: angles([0, -10, 10, -20, 20]), sideAimDeg: 6, focusMargin: 4 },
  ],
  boom_whale: [
    { lanes: angles([0]) },
    { lanes: angles([-14, 14]), sideAimDeg: 8, focusMargin: 16, lateralAmplitude: 12 },
    { lanes: angles([0, -21, 21]), sideAimDeg: 8, focusMargin: 16, lateralAmplitude: 12 },
    { lanes: angles([-10, 10, -28, 28]), sideAimDeg: 8, focusMargin: 16, lateralAmplitude: 12 },
  ],
  think_ray: [
    { lanes: [] }, { lanes: [], branch: { count: 1, radius: 70, damageRatio: 0.15 } },
    { lanes: [], branch: { count: 2, radius: 70, damageRatio: 0.25 } }, { lanes: [] },
  ],
  mini_turret: [
    { lanes: barrels([0]) }, { lanes: barrels([-4]), alternateBarrels: true },
    { lanes: barrels([-5, 5]) }, { lanes: barrels([0, -5, 5]) },
  ],
};
function description(id: WeaponId, tier: Tier, p: Omit<VolleyPattern, "form">) {
  const i = tier - 1;
  const damage = WEAPONS[id].damage[i];
  const batch = `${damage}×${p.lanes.length}`;
  switch (id) {
    case "whale_gun": return `${batch} · ${GUN_COOLDOWN[i]}s/轮 · 每粒至多命中${GUN_HITS[i]}次`;
    case "boom_whale": return `每程${batch} · ${BOOM_COOLDOWN[i]}s/轮 · 每鱼每程同敌一次，不限穿透`;
    case "think_ray": return `主束${damage} · ${RAY_COOLDOWN[i]}s/轮 · ${tier === 1 ? "单体" : labels[id][i] + "（半径70）"}`;
    case "mini_turret": return `${batch} · 部署${TURRET_COOLDOWN[i]}s · 射击${TURRET_FIRE[i]}s · 每粒命中一次`;
  }
}
export function previewPattern(id: WeaponId, tier: Tier): VolleyPattern {
  const p = patterns[id][tier - 1]!;
  return { ...p, form: { label: labels[id][tier - 1]!, description: description(id, tier, p), projectileCount: p.lanes.length } };
}
export function forms(id: WeaponId, tier: Tier) {
  return { form: previewPattern(id, tier).form,
    ...(tier < 4 ? { nextForm: previewPattern(id, (tier + 1) as Tier).form } : {}) };
}
export const rad = (deg: number) => deg * Math.PI / 180;
export function updateMounts(s: GameState) {
  const count = s.weapons.filter(Boolean).length;
  const mounts: WeaponMount[] = [];
  s.weapons.forEach((w, i) => {
    if (!w) return;
    const a = rad(-90 + s.tick * cfg.orbitDegPerTick + mounts.length * 360 / count);
    mounts.push({ slot: i as SlotIndex, weaponId: w.weaponId, tier: w.tier,
      x: s.player.x + Math.cos(a) * cfg.orbitRadius, y: s.player.y + Math.sin(a) * cfg.orbitRadius,
      recoilPx: s.tick === w.lastFiredTick ? cfg.recoilPx : 0 });
  });
  s.weaponMounts = mounts;
}

export const towerRadius = cfg.turretRadius ?? 14;
export function placement(s: GameState, slot: SlotIndex, turns: number, removed?: number) {
  const gap = towerRadius + cfg.turretClearance;
  for (const r of cfg.turretRings) {
    for (let i = 0; i < cfg.turretCandidates; i++) {
      const step = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
      const a = rad(-90 + 60 * slot + (turns + step) * 360 / cfg.turretCandidates);
      const p = { x: s.player.x + r * Math.cos(a), y: s.player.y + r * Math.sin(a) };
      if (p.x < WALKABLE.minX + towerRadius || p.x > WALKABLE.maxX - towerRadius ||
          p.y < WALKABLE.minY + towerRadius || p.y > WALKABLE.maxY - towerRadius ||
          dist(p, s.player) < s.player.radius + gap ||
          s.turrets.some(t => t.id !== removed && dist(t, p) < cfg.turretMinDistance) ||
          s.enemies.some(e => e.hp > 0 && dist(e, p) < e.radius + gap) ||
          s.spawnMarkers.some(m => dist(m, p) < ENEMIES[m.enemyId].radius + gap) ||
          s.obstacles?.some(w => wallDistance(p, w) < w.radius + gap)) continue;
      return p;
    }
  }
}
export function muzzle(s: GameState, from: Point, angle: number, offset: number) {
  const x = from.x - Math.sin(angle) * offset, y = from.y + Math.cos(angle) * offset;
  // 偏置至多 6，短于墙半径；跨墙必有一端落入胶囊。
  if (x < WALKABLE.minX || x > WALKABLE.maxX || y < WALKABLE.minY || y > WALKABLE.maxY ||
      s.obstacles?.some(w => Math.min(wallDistance(from, w), wallDistance({ x, y }, w)) <= w.radius))
    return { x: from.x, y: from.y };
  return { x, y };
}
