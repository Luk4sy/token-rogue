/** 四种武器开火与分身炮台 */
import type { EnemyState, GameEvent, SlotIndex, Tier, WeaponId } from "../../contract/types";
import type { Battle } from "./battle";
import {
  BOOM_COOLDOWN, GUN_COOLDOWN, RAY_COOLDOWN, RAY_CRIT, TURRET_COOLDOWN, TURRET_FIRE, TURRET_LIFE, WEAPONS,
} from "./catalog";
import { NODE_OVERCLOCK_DMG_PCT, NODE_OVERCLOCK_SPD_PCT } from "./dataNode";
import { body, direction, dist, type Point } from "./geometry";
import { addShot, hitEnemy } from "./projectiles";

const COOLDOWN = {
  whale_gun: GUN_COOLDOWN, think_ray: RAY_COOLDOWN, boom_whale: BOOM_COOLDOWN, mini_turret: TURRET_COOLDOWN,
};
const RANGE = { whale_gun: 420, think_ray: 460, boom_whale: 360, mini_turret: 320 };
const EXPLOSION_RADIUS = 70;

function nearest({ state }: Battle, from: Point, range: number): EnemyState | null {
  let best: EnemyState | null = null;
  for (const e of state.enemies) {
    if (e.hp > 0 && dist(e, from) <= range && (!best || dist(e, from) < dist(best, from))) best = e;
  }
  return best;
}
function rollDamage({ state, random }: Battle, weaponId: WeaponId, tier: Tier, bonusCrit = 0) {
  const { player } = state;
  const { stats } = player;
  const dmgPct = stats.damagePct + ((player.overclockTicks ?? 0) > 0 ? NODE_OVERCLOCK_DMG_PCT : 0);
  const crit = random() * 100 < Math.min(75, stats.critChance + bonusCrit);
  const base = WEAPONS[weaponId].damage[tier - 1]!;
  return { crit, damage: Math.round(base * (1 + dmgPct / 100) * (crit ? 1.7 : 1)) };
}
const cooldown = ({ state }: Battle, sec: number) => {
  const { player } = state;
  const spdPct = player.stats.attackSpeedPct + ((player.overclockTicks ?? 0) > 0 ? NODE_OVERCLOCK_SPD_PCT : 0);
  return Math.round(Math.max(0.12, sec / (1 + spdPct / 100)) * 60);
};

export function fireWeapons(battle: Battle, events: GameEvent[]) {
  const { state } = battle;
  const p = state.player;
  state.weapons.forEach((weapon, i) => {
    if (!weapon) return;
    if (weapon.cooldownTicks > 0) weapon.cooldownTicks--;
    if (weapon.cooldownTicks > 0) return;
    const { weaponId, tier } = weapon;
    const slot = i as SlotIndex;
    const sec = COOLDOWN[weaponId][tier - 1]!;
    if (weaponId === "mini_turret") {
      state.turrets.push({
        ...body(state, p, 14), slot, tier, ticksLeft: TURRET_LIFE[tier - 1]! * 60, cooldownTicks: 0,
        aimX: 1, aimY: 0,
      });
      const mine = state.turrets.filter((t) => t.slot === slot);
      const extra = mine.length > 2 ? mine[0] : state.turrets.length > 10 ? state.turrets[0] : null;
      if (extra) state.turrets = state.turrets.filter((t) => t !== extra);
      weapon.cooldownTicks = Math.round(sec * 60);
      events.push({ type: "weapon_fired", weaponId, tier, slot, x: p.x, y: p.y, targetX: p.x, targetY: p.y });
      return;
    }
    let target = nearest(battle, p, RANGE[weaponId]);
    if (!target) return;
    if (weaponId === "think_ray") {
      for (const e of state.enemies) if (dist(e, p) <= RANGE.think_ray && e.hp > target.hp) target = e;
    }
    weapon.cooldownTicks = cooldown(battle, sec);
    events.push({
      type: "weapon_fired", weaponId, tier, slot, x: p.x, y: p.y, targetX: target.x, targetY: target.y,
    });
    if (weaponId === "think_ray") {
      const { damage, crit } = rollDamage(battle, weaponId, tier, RAY_CRIT[tier - 1]!);
      hitEnemy(battle, target, damage, crit, weaponId, tier, events);
      if (tier < 4) return;
      const { x, y } = target;
      events.push({ type: "explosion", x, y, radius: EXPLOSION_RADIUS });
      for (const e of state.enemies) {
        if (e === target || e.hp <= 0 || dist(e, target) > EXPLOSION_RADIUS + e.radius) continue;
        hitEnemy(battle, e, Math.round(damage / 2), false, weaponId, tier, events);
      }
      return;
    }
    const shot = addShot(
      battle, weaponId === "whale_gun" ? "whale" : "boomerang", p,
      Math.atan2(target.y - p.y, target.x - p.x), tier,
    );
    Object.assign(shot, rollDamage(battle, weaponId, tier));
  });
}

export function stepTurrets(battle: Battle, events: GameEvent[]) {
  const { state } = battle;
  state.turrets = state.turrets.filter((t) => --t.ticksLeft > 0);
  for (const t of state.turrets) {
    if (t.cooldownTicks > 0) t.cooldownTicks--;
    if (t.cooldownTicks > 0) continue;
    const target = nearest(battle, t, RANGE.mini_turret);
    if (!target) continue;
    const dir = direction(t, target);
    t.aimX = dir.x;
    t.aimY = dir.y;
    t.cooldownTicks = cooldown(battle, TURRET_FIRE[t.tier - 1]!);
    const shot = addShot(battle, "turret_shot", t, Math.atan2(dir.y, dir.x), t.tier);
    Object.assign(shot, rollDamage(battle, "mini_turret", t.tier));
    events.push({ type: "turret_fired", turretId: t.id, x: t.x, y: t.y });
  }
}
