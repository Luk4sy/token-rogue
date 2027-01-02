import { resetSlots } from "./formation";
import {
  ARENA_WIDTH,
  ARENA_HEIGHT,
  TICKS_PER_SECOND as Hz,
  type BossId,
  type BossCatchUp,
  type GameContent,
  type GameEvent,
  type GameState,
  type RngState,
  type RunConfig,
  type GamePhase,
  type StatBlock,
  type StatKey,
  type WeaponSlots,
  type WaveDef,
  type WaveRuntime,
} from "../contract/types";
export interface Frame {
  s: GameState;
  c: GameContent;
  events: GameEvent[];
  // 当帧落地的伤害区域，和碰撞、弹丸一起择最高伤。
  impacts?: {
    id: number;
    ownerId: number;
    enemyId: BossId;
    x: number;
    y: number;
    radius: number;
    damage: number;
  }[];
}
export const ticks = (sec: number) => Math.round(sec * Hz);
export const speed = (c: GameContent, stats: StatBlock) =>
  c.hero.baseMoveSpeed * (1 + stats.moveSpeedPct / 100);
export function pursuit(c: GameContent, stats: StatBlock, boost: BossCatchUp) {
  return Math.max(boost.speed, speed(c, stats) * (boost.speedPlayerMul ?? 0));
}
export function xpNeed(c: GameContent, lv: number) {
  const { base, linear, power, powerMul } = c.rules.xpCurve;
  return Math.round(base + (lv - 1) * linear + (lv - 1) ** power * powerMul);
}
export function change({ s, events }: Frame, to: GamePhase) {
  events.push({ type: "phase_changed", from: s.phase, to });
  s.phase = to;
}
function derive(seed: number, name: string) {
  let h = seed ^ 2166136261;
  for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
// mulberry32 的唯一可变状态在快照内，四条流互不推进。
export function random(rng: RngState, key: keyof RngState) {
  let t = (rng[key] = (rng[key] + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export function weighted(weights: readonly number[], unit: number) {
  let v = unit * weights.reduce((a, b) => a + b, 0);
  return weights.findIndex((w) => (v -= w) < 0);
}
function waveState(wave?: WaveDef): WaveRuntime {
  const duration = ticks(wave?.durationSec ?? 0);
  return {
    wave: wave?.wave ?? 0,
    ticksLeft: duration,
    ticksTotal: duration,
    nextSpawnTicks: ticks(wave?.firstSpawnSec ?? 0),
    bossesExpected: wave?.boss?.count ?? 0,
    bossesSpawned: 0,
    clearReason: null,
    sweepTicksLeft: 0,
    combatDropCooldownTicks: 0,
  };
}

export function nextWave(f: Frame) {
  const { s, c, events } = f;
  s.dataNode = null;
  resetPower(s, c);
  s.wave = waveState(c.waves[s.wave.wave]!);
  const x = ARENA_WIDTH / 2,
    y = ARENA_HEIGHT / 2;
  Object.assign(s.player, {
    x,
    y,
    prevX: x,
    prevY: y,
    hp: s.player.stats.maxHp,
    moving: false,
    invulnTicks: 0,
    overclockTicks: 0,
    overclockTotal: 0,
    knockbackTicks: 0,
    knockbackDirX: 0,
    knockbackDirY: 0,
    dashTicks: 0,
    dashDirX: 0,
    dashDirY: 0,
    dashCooldownTicks: 0,
  });
  resetSlots(s, c);
  // 敌人和弹丸已在过波时清空，掉落已全部结算。
  change(f, "playing");
  events.push({ type: "wave_started", wave: s.wave.wave });
}
export function fresh(
  c: GameContent,
  runId = 0,
  config: RunConfig | null = null,
): GameState {
  const seed = config?.seed ?? 0,
    x = ARENA_WIDTH / 2,
    y = ARENA_HEIGHT / 2;
  const stats = { ...c.hero.baseStats };
  const runConfig = config && { ...config };
  if (runConfig?.metaBonuses) {
    const bonuses = { ...runConfig.metaBonuses };
    runConfig.metaBonuses = bonuses;
    for (const key of Object.keys(stats) as StatKey[]) {
      stats[key] += bonuses[key] ?? 0;
    }
  }
  const counts = {
    popup_bug: 0,
    ad_turret: 0,
    fat_slime: 0,
    grok_elite: 0,
    gemini_twin: 0,
    gpt_boss: 0,
  };
  const weapons: WeaponSlots = [null, null, null, null, null, null];
  c.hero.startingWeapons.forEach(
    (w, i) =>
      (weapons[i] = {
        ...w,
        cooldownTicks: 0,
      }),
  );
  const state: GameState = {
    runId,
    config: runConfig,
    tick: 0,
    phase: "title",
    rng: {
      spawn: derive(seed, "spawn"),
      combat: derive(seed, "combat"),
      shop: derive(seed, "shop"),
      levelup: derive(seed, "levelup"),
    },
    nextEntityId: 2,
    player: {
      id: 1,
      x,
      y,
      prevX: x,
      prevY: y,
      radius: c.hero.hitRadius,
      hp: stats.maxHp,
      stats,
      facingX: 1,
      facingY: 0,
      moving: false,
      invulnTicks: 0,
      overclockTicks: 0,
      overclockTotal: 0,
      knockbackTicks: 0,
      knockbackDirX: 0,
      knockbackDirY: 0,
      dashTicks: 0,
      dashDirX: 0,
      dashDirY: 0,
      dashCooldownTicks: 0,
    },
    weapons,
    items: {
      token_hp: 0,
      compute_dmg: 0,
      infer_spd: 0,
      crit_hit: 0,
      light_shoes: 0,
      big_magnet: 0,
    },
    gold: config?.metaStartGold ?? 0,
    goldCarry: 0,
    level: 1,
    xp: 0,
    xpNeed: xpNeed(c, 1),
    pendingLevelUps: 0,
    wave: waveState(config ? c.waves[0] : undefined),
    enemies: [],
    projectiles: [],
    turrets: [],
    pickups: [],
    combatDrops: [],
    starMines: [],
    beams: [],
    spawnMarkers: [],
    telegraphs: [],
    obstacles: [],
    upgradeOptions: null,
    shop: null,
    dataNode: null,
    stats: {
      nodesCaptured: 0,
      empTriggered: 0,
      combatDropsCollected: 0,
      wallsDestroyed: 0,
      ticksPlayed: 0,
      kills: 0,
      killsByEnemy: { ...counts },
      spawnedByEnemy: { ...counts },
      goldCollected: 0,
      goldSpent: 0,
      damageByWeapon: {
        whale_gun: 0,
        think_ray: 0,
        boom_whale: 0,
        mini_turret: 0,
      },
      damageTaken: 0,
      dashCount: 0,
      killedBy: null,
    },
  };
  state.nextVolleyId = 1;
  resetSlots(state, c);
  resetPower(state, c);
  return state;
}

export function pickupRadius(s: GameState, c: GameContent) {
  return Math.min(
    c.rules.pickupRadiusCap ?? Infinity,
    s.player.stats.pickupRadius,
  );
}
export function empChargeEfficiencyPct(s: GameState, c: GameContent) {
  const r = c.rules.emp;
  return r
    ? Math.min(r.magnetMaxStacks, s.items.big_magnet) * r.magnetEfficiencyPct
    : 0;
}
export function syncPower(s: GameState, c: GameContent) {
  const p = s.player,
    r = c.rules.emp;
  if (!r) return;
  const efficiency = empChargeEfficiencyPct(s, c);
  p.empMax = Math.max(
    r.minChargeThreshold,
    Math.floor(r.chargeThreshold / (1 + efficiency / 100)),
  );
  p.empRadius =
    r.baseRadius +
    Math.min(
      r.maxRadiusBonus,
      Math.floor(
        Math.max(0, pickupRadius(s, c) - c.hero.baseStats.pickupRadius) *
          r.pickupRadiusScale,
      ),
    );
  p.empWaveCap = r.waveCap;
  p.empCooldownTotal = ticks(r.cooldownSec);
}
function resetPower(s: GameState, c: GameContent) {
  Object.assign(s.player, {
    empCharge: 0,
    empCooldownTicks: 0,
    empWaveTriggers: 0,
    shieldTicks: 0,
    shieldTotal: 0,
  });
  syncPower(s, c);
}

export function combatStats(s: GameState, c: GameContent) {
  const p = s.player,
    r = c.rules.dataNode;
  if (!p.overclockTicks || !r) return p.stats;
  return {
    ...p.stats,
    damagePct: p.stats.damagePct + r.overclockDamagePct,
    attackSpeedPct: p.stats.attackSpeedPct + r.overclockAttackSpeedPct,
  };
}
