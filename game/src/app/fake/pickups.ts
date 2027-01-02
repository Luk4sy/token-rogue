/** 假引擎拾取 A+D（算力充能电磁脉冲 + 3 种限时战斗掉落 + 单层护盾） */
import type {
  CombatDropKind, CombatDropState, EnemyState, GameEvent, GameState,
} from "../../contract/types";
import { TICKS_PER_SECOND } from "../../contract/types";
import type { Battle } from "./battle";
import { NODE_OVERCLOCK_DMG_PCT } from "./dataNode";
import { isBoss } from "./enemies";
import { body, clampToArena, direction, dist, DT, type Point } from "./geometry";
import { removeWall, resolveWalls, wallDistance } from "./walls";
import { hitEnemy } from "./projectiles";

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

export function combatDropKind(lowHp: boolean, roll: number): CombatDropKind {
  const heal = lowHp ? 0.55 : 0.4;
  return roll < heal ? "drop_heal" : roll < (1 + heal) / 2 ? "drop_shield" : "drop_bomb";
}

export function maybeSpawnCombatDrop(battle: Battle, e: EnemyState, events: GameEvent[]) {
  const { state } = battle;
  if (battle.mode === "stress" || isBoss(e.enemyId)) return;
  if ((state.wave.combatDropCooldownTicks ?? 0) > 0) return;
  if ((state.combatDrops?.length ?? 0) >= DROP.maxAlive) return;
  const chance = e.enemyId === "fat_slime" ? 0.04 : 0.022;
  if (nextCombatRandom(state) >= chance) return;
  const kind = combatDropKind(state.player.hp < state.player.stats.maxHp * 0.5, nextCombatRandom(state));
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
  const bonus = (p.overclockTicks ?? 0) > 0 ? NODE_OVERCLOCK_DMG_PCT : 0;
  const damage = Math.round(baseDamage * waveMul) * (1 + (p.stats.damagePct + bonus) / 100);
  let hitCount = 0;

  for (const w of [...(state.obstacles ?? [])]) {
    const mid = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 };
    if (wallDistance(p, w) > radius + w.radius) continue;
    w.hp = Math.max(0, w.hp - damage);
    if (!w.hp) {
      removeWall(state, w, "destroyed", events);
      state.stats.wallsDestroyed = (state.stats.wallsDestroyed ?? 0) + 1;
      state.pickups.push({ ...body(state, mid, 0), kind: "gold", value: 2, attracted: false });
    }
  }

  for (const e of state.enemies) {
    if (e.hp <= 0 || dist(e, p) > radius + e.radius) continue;
    hitCount++;
    if (e.invulnerable) continue;
    const boss = isBoss(e.enemyId);
    hitEnemy(battle, e, boss ? damage * bossMul : damage, false, null, null, events);
    if (e.hp <= 0 || boss) continue;
    const dir = direction(p, e);
    const steps = Math.ceil(knockback / e.radius);
    for (let i = 0; i < steps; i++) {
      e.x += dir.x * knockback / steps;
      e.y += dir.y * knockback / steps;
      clampToArena(e);
      resolveWalls(state, events, false);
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

export function stepCombatDrops(battle: Battle, events: GameEvent[], dropCount: number) {
  const { state } = battle;
  const p = state.player;
  const pickupRange = effectivePickupRadius(state);
  const taken: CombatDropState[] = [];
  state.combatDrops = (state.combatDrops ?? []).filter((drop, index) => {
    // 本轮拾豆触发 EMP 新产生的战斗掉落，下帧才开始计时与吸附。
    if (index >= dropCount) return true;
    drop.prevX = drop.x;
    drop.prevY = drop.y;
    if (--drop.ticksLeft <= 0) {
      events.push({ type: "combat_drop_expired", id: drop.id, kind: drop.kind, x: drop.x, y: drop.y, reason: "timeout" });
      return false;
    }
    const d = dist(drop, p);
    if (p.hp <= 0) return true;
    if (d <= pickupRange) drop.attracted = true;
    if (!drop.attracted) return true;
    const step = 460 * DT;
    if (d > 0) {
      drop.x += ((p.x - drop.x) / d) * Math.min(d, step);
      drop.y += ((p.y - drop.y) / d) * Math.min(d, step);
    }
    if (dist(drop, p) > 28) return true;

    taken.push(drop);
    return false;
  });
  for (const drop of taken) {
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
        // battle 的置顶验收标记不参与碰撞或消弹计数。
        if (shot.id !== battle.demoOrbId && shot.faction === "enemy" && dist(shot, p) <= DROP.bombClearRadius) {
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
  }
}

export function clearCombatDropsForSweep(state: GameState, events: GameEvent[]) {
  for (const drop of state.combatDrops ?? []) {
    events.push({ type: "combat_drop_expired", id: drop.id, kind: drop.kind, x: drop.x, y: drop.y, reason: "wave_sweep" });
  }
  state.combatDrops = [];
}
