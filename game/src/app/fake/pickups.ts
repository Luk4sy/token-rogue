/** 假引擎拾取 A+D（算力充能电磁脉冲 + 3 种限时战斗掉落 + 单层护盾） */
import type {
  CombatDropKind, CombatDropState, EnemyState, GameEvent, GameState,
} from "../../contract/types";
import { TICKS_PER_SECOND } from "../../contract/types";
import type { Battle } from "./battle";
import { isBoss } from "./enemies";
import { body, clampToArena, direction, dist, DT, type Point } from "./geometry";
import { removeWall, resolveWalls } from "./walls";
import { updateGptPhase } from "./gpt";

export const EMP = {
  threshold: 20,
  magnetPct: 15,
  magnetMaxStacks: 4,
  minThreshold: 12,
  cooldownTicks: Math.round(4.5 * TICKS_PER_SECOND),
  waveCap: 6,
  baseRadius: 180,
  radiusScale: 0.4,
  maxRadiusBonus: 70,
  pickupRadiusCap: 280,
  baseDamage: 45,
  bossMul: 0.55,
  mobKnockback: 55,
} as const;

export const DROP = {
  cooldownTicks: Math.round(3.5 * TICKS_PER_SECOND),
  maxAlive: 2,
  ttlTicks: Math.round(7.0 * TICKS_PER_SECOND),
  blinkTicks: Math.round(2.0 * TICKS_PER_SECOND),
  shieldTicks: Math.round(6.0 * TICKS_PER_SECOND),
  healMin: 12,
  healRatio: 0.15,
  fullHpCharge: 5,
  bombRadius: 220,
  bombClearRadius: 160,
  bombBaseDamage: 70,
  bombBossMul: 0.5,
  bombKnockback: 70,
} as const;

const WAVE_MOB_HP_MUL = [1.1, 1.45, 1.95, 2.8, 4, 5.6, 7.6, 9.5] as const;

export const effectivePickupRadius = (state: GameState) =>
  Math.min(EMP.pickupRadiusCap, state.player.stats.pickupRadius);

export function empThreshold(state: GameState): number {
  const stacks = Math.min(EMP.magnetMaxStacks, state.items.big_magnet);
  return Math.max(EMP.minThreshold, Math.floor(EMP.threshold / (1 + (stacks * EMP.magnetPct) / 100)));
}

export function empRadius(state: GameState): number {
  const extra = Math.max(0, effectivePickupRadius(state) - 100);
  return EMP.baseRadius + Math.min(EMP.maxRadiusBonus, Math.floor(extra * EMP.radiusScale));
}

export function syncEmpMeta(state: GameState) {
  state.player.empMax = empThreshold(state);
  state.player.empRadius = empRadius(state);
  state.player.empWaveCap = EMP.waveCap;
}

export function addCombatDrop(
  state: GameState,
  p: Point,
  kind: CombatDropKind,
  events: GameEvent[],
  ttlTicks: number = DROP.ttlTicks,
): CombatDropState {
  const drop: CombatDropState = {
    ...body(state, p, 0),
    kind,
    attracted: false,
    ticksLeft: ttlTicks,
    ticksTotal: ttlTicks,
  };
  (state.combatDrops ??= []).push(drop);
  events.push({
    type: "combat_drop_spawned",
    id: drop.id,
    kind,
    x: drop.x,
    y: drop.y,
    ttlSec: ttlTicks / TICKS_PER_SECOND,
  });
  return drop;
}

function nextCombatRandom(state: GameState): number {
  state.rng.combat = (state.rng.combat + 0x6d2b79f5) >>> 0;
  let t = state.rng.combat;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function maybeSpawnCombatDrop(battle: Battle, e: EnemyState, events: GameEvent[]) {
  const { state } = battle;
  if (battle.mode === "stress" || isBoss(e.enemyId)) return;
  if ((state.wave.combatDropCooldownTicks ?? 0) > 0) return;
  if ((state.combatDrops?.length ?? 0) >= DROP.maxAlive) return;
  const chance = e.enemyId === "fat_slime" ? 0.04 : 0.022;
  if (nextCombatRandom(state) >= chance) return;
  const lowHp = state.player.hp < state.player.stats.maxHp * 0.5;
  const healW = lowHp ? 55 : 40;
  const shieldW = 30;
  const bombW = 30;
  const roll = nextCombatRandom(state) * (healW + shieldW + bombW);
  const kind: CombatDropKind = roll < healW ? "drop_heal" : roll < healW + shieldW ? "drop_shield" : "drop_bomb";
  state.wave.combatDropCooldownTicks = DROP.cooldownTicks;
  const pos = { x: e.x, y: e.y };
  clampToArena(pos);
  addCombatDrop(state, pos, kind, events);
}

function applyNonWeaponAoE(
  battle: Battle,
  radius: number,
  baseDamage: number,
  bossMul: number,
  knockback: number,
  events: GameEvent[],
): { damage: number; hitCount: number } {
  const { state } = battle;
  const p = state.player;
  const waveMul = WAVE_MOB_HP_MUL[Math.max(0, Math.min(WAVE_MOB_HP_MUL.length - 1, state.wave.wave - 1))] ?? 1.1;
  const damage = Math.round(Math.round(baseDamage * waveMul) * (1 + p.stats.damagePct / 100));
  let hitCount = 0;

  for (const e of state.enemies) {
    if (e.hp <= 0 || dist(e, p) > radius + e.radius) continue;
    hitCount++;
    if (!e.invulnerable) {
      const mul = (isBoss(e.enemyId) ? bossMul : 1) * (e.damageTakenMul ?? 1);
      const dealt = Math.round(damage * mul);
      e.hp = Math.max(0, e.hp - dealt);
      if (e.enemyId === "gpt_boss") {
        updateGptPhase(battle, e, events);
        if (!e.hp) {
          for (const w of state.obstacles ?? []) removeWall(state, w, "boss_dead", events);
          state.telegraphs = state.telegraphs.filter((t) => t.ownerId !== e.id);
          state.beams = (state.beams ?? []).filter((b) => b.ownerId !== e.id);
        }
      }
      if (e.hp <= 0) {
        state.stats.kills++;
        state.stats.killsByEnemy[e.enemyId]++;
        events.push({ type: "enemy_killed", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y });
      }
    }
    if (e.hp > 0 && !isBoss(e.enemyId) && knockback > 0) {
      const dir = direction(p, e);
      e.x += dir.x * knockback;
      e.y += dir.y * knockback;
      clampToArena(e);
    }
  }
  resolveWalls(state, events, false);

  for (const w of [...(state.obstacles ?? [])]) {
    const mid = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 };
    if (dist(mid, p) > radius + 80 + w.radius) continue;
    w.hp = Math.max(0, w.hp - damage);
    if (!w.hp) {
      removeWall(state, w, "destroyed", events);
      state.stats.wallsDestroyed = (state.stats.wallsDestroyed ?? 0) + 1;
      state.pickups.push({ ...body(state, mid, 0), kind: "gold", value: 2, attracted: false });
    }
  }

  return { damage, hitCount };
}

export function addEmpCharge(battle: Battle, amount: number, events: GameEvent[]): number {
  const { state } = battle;
  if (battle.mode === "stress") return 0;
  const p = state.player;
  syncEmpMeta(state);
  const triggers = p.empWaveTriggers ?? 0;
  if ((p.empCooldownTicks ?? 0) > 0 || triggers >= EMP.waveCap || amount <= 0) return 0;
  const max = p.empMax ?? EMP.threshold;
  const before = p.empCharge ?? 0;
  const next = before + amount;
  if (next < max) {
    p.empCharge = next;
    return amount;
  }
  const gained = Math.min(amount, max - before);
  p.empCharge = 0;
  p.empCooldownTicks = EMP.cooldownTicks;
  p.empCooldownTotal = EMP.cooldownTicks;
  p.empWaveTriggers = triggers + 1;
  state.stats.empTriggered = (state.stats.empTriggered ?? 0) + 1;
  const radius = p.empRadius ?? EMP.baseRadius;
  const { damage, hitCount } = applyNonWeaponAoE(battle, radius, EMP.baseDamage, EMP.bossMul, EMP.mobKnockback, events);
  events.push({
    type: "emp_triggered",
    x: p.x,
    y: p.y,
    radius,
    damage,
    hitCount,
    waveTriggers: p.empWaveTriggers,
    waveCap: EMP.waveCap,
  });
  return gained;
}

export function stepCombatDrops(battle: Battle, events: GameEvent[]) {
  const { state } = battle;
  const p = state.player;
  const pickupRange = effectivePickupRadius(state);
  state.combatDrops = (state.combatDrops ?? []).filter((drop) => {
    drop.prevX = drop.x;
    drop.prevY = drop.y;
    if (--drop.ticksLeft <= 0) {
      events.push({ type: "combat_drop_expired", id: drop.id, kind: drop.kind, x: drop.x, y: drop.y, reason: "timeout" });
      return false;
    }
    const d = dist(drop, p);
    if (d <= pickupRange) drop.attracted = true;
    if (!drop.attracted) return true;
    const step = 460 * DT;
    if (d > 0) {
      drop.x += ((p.x - drop.x) / d) * Math.min(d, step);
      drop.y += ((p.y - drop.y) / d) * Math.min(d, step);
    }
    if (dist(drop, p) > 28) return true;

    state.stats.combatDropsCollected = (state.stats.combatDropsCollected ?? 0) + 1;
    if (drop.kind === "drop_heal") {
      const want = Math.max(DROP.healMin, Math.floor(p.stats.maxHp * DROP.healRatio));
      const heal = Math.min(p.stats.maxHp - p.hp, want);
      p.hp += heal;
      let empChargeGained = 0;
      if (heal === 0) {
        empChargeGained = addEmpCharge(battle, DROP.fullHpCharge, events);
      }
      events.push({
        type: "combat_drop_collected",
        id: drop.id,
        kind: "drop_heal",
        x: p.x,
        y: p.y,
        heal,
        empChargeGained,
      });
    } else if (drop.kind === "drop_shield") {
      p.shieldTicks = DROP.shieldTicks;
      p.shieldTotal = DROP.shieldTicks;
      events.push({
        type: "combat_drop_collected",
        id: drop.id,
        kind: "drop_shield",
        x: p.x,
        y: p.y,
        shieldSec: DROP.shieldTicks / TICKS_PER_SECOND,
      });
    } else {
      let clearedBullets = 0;
      state.projectiles = state.projectiles.filter((shot) => {
        if (shot.faction === "enemy" && shot.id !== battle.demoOrbId && dist(shot, p) <= DROP.bombClearRadius) {
          clearedBullets++;
          return false;
        }
        return true;
      });
      const { damage, hitCount } = applyNonWeaponAoE(
        battle,
        DROP.bombRadius,
        DROP.bombBaseDamage,
        DROP.bombBossMul,
        DROP.bombKnockback,
        events,
      );
      events.push({
        type: "combat_drop_collected",
        id: drop.id,
        kind: "drop_bomb",
        x: p.x,
        y: p.y,
        bombRadius: DROP.bombRadius,
        bombDamage: damage,
        clearedBullets,
        hitCount,
      });
    }
    return false;
  });
}

export function clearCombatDropsForSweep(state: GameState, events: GameEvent[]) {
  for (const drop of state.combatDrops ?? []) {
    events.push({ type: "combat_drop_expired", id: drop.id, kind: drop.kind, x: drop.x, y: drop.y, reason: "wave_sweep" });
  }
  state.combatDrops = [];
}
