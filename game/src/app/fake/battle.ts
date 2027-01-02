/** 简化战斗的主循环：只求画面和声音的素材齐全、像真的，不保证数值和规则与真引擎一致。 */
import type {
  BossId, EnemyId, GameEvent, GameState, InputFrame, Rect, WaveClearReason,
} from "../../contract/types";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../contract/types";
import { moveSpeed, previewMap } from "./arena";
import { stepDataNode } from "./dataNode";
import { addEnemy, cleanTelegraphs, isBoss, stepEnemies, stepTurretFire } from "./enemies";
import { addPickup, clampToArena, dist, DT, farPoint, farthestPoint, spawnBox, type Point } from "./geometry";
import { detonateWall } from "./gpt";
import {
  addCombatDrop, addEmpCharge, clearCombatDropsForSweep, effectivePickupRadius, stepCombatDrops, syncEmpMeta,
} from "./pickups";
import { addShot, hurtPlayer, moveProjectiles, stepStress } from "./projectiles";
import { DASH_COOLDOWN_TICKS } from "./snapshot";
import { removeWall, resolveWalls } from "./walls";
import type { Coordination } from "./targeting";
import { fireWeapons } from "./weapons";

const MARKER_TICKS = 48;
const DASH_TICKS = 11;
export const KNOCKBACK_TICKS = 7;
const BOSS_RETURN_TICKS = 180;
const BOSS_AWAY_TICKS = 480;
export const SWEEP_TICKS = 54;
/** 每波只打 15 秒，方便很快走完八波 */
export const WAVE_TICKS = 900;

/** normal 正常打完一波；battle 不会死也不结束；stress 另外把同屏数量钉在上限 */
export type BattleMode = "normal" | "battle" | "stress";
/** stress 场景钉住的同屏数量，也是性能验收的口径 */
export const STRESS = { mobs: 60, bosses: 2, turrets: 10, projectiles: 150, pickups: 200 };
export interface Battle {
  coordination?: Coordination;
  state: GameState;
  mode: BattleMode;
  random: () => number;
  /** battle 场景里贴着玩家来回晃的示范弹丸，不造成伤害，只供检查层级 */
  demoOrbId: number | null;
  /** 杂兵血量倍数。故意比 Spec 厚：站着不动也会受伤、阵亡，不用操作就能看到这两段表现 */
  hpMul: number;
  /** 场上杂兵上限，单看 Boss 的场景调低 */
  maxMobs: number;
  /** 只刷这些杂兵；null = 按波次配比 */
  mobs: readonly EnemyId[] | null;
  /** Boss 场景：被打死后过 3 秒重新出场 */
  bossLoop: BossId | null;
  bossReturnTicks: number;
  /** 还有几 tick 把 Boss 放到地图另一头，用来看屏幕外箭头；null = 不放 */
  bossAwayTicks: number | null;
  /** KOTH 预览场景：占满或超时后 3 秒自动刷下一个数据节点 */
  nodeLoop: boolean;
  nodeRespawnTicks: number;
  nodeSpawnedThisWave: boolean;
  /** pickup-emp 预览场景：循环补充限时战斗掉落与普通豆 */
  dropLoop: boolean;
  dropLoopTicks: number;
  /** 本 tick 由圆形落点技（重砸/陨星）产生的即时伤害候选 */
  pendingHazardHits: { id: number; from: Point; enemyId: EnemyId; damage: number }[];
  /** 是否开启 Gemini 双子三态循环（v0.2.0 第 1 批） */
  geminiCycle: boolean;
}

export const xpNeed = (level: number) =>
  Math.round(14 + (level - 1) * 10 + (level - 1) ** 1.45 * 4);

/** 每波的刷怪间隔（tick）与三种杂兵权重 */
const WAVES: readonly { interval: number; weights: readonly [number, number, number] }[] = [
  { interval: 60, weights: [100, 0, 0] },
  { interval: 57, weights: [70, 30, 0] },
  { interval: 50, weights: [55, 25, 20] },
  { interval: 45, weights: [50, 30, 20] },
  { interval: 40, weights: [45, 30, 25] },
  { interval: 40, weights: [45, 25, 30] },
  { interval: 40, weights: [40, 30, 30] },
  { interval: 40, weights: [40, 30, 30] },
];
export const waveBoss = (wave: number): BossId | null =>
  wave === 4 ? "grok_elite" : wave === 6 ? "gemini_twin" : wave === 8 ? "gpt_boss" : null;

function rollMob({ state, mobs, random }: Battle): EnemyId {
  if (mobs) return mobs[Math.floor(random() * mobs.length)]!;
  const [bug, turret] = WAVES[state.wave.wave - 1]!.weights;
  const roll = random() * 100;
  return roll < bug ? "popup_bug" : roll < bug + turret ? "ad_turret" : "fat_slime";
}

/** 换点和 Boss 用：8 个候选里最远的，第二只双子还要避开第一只 */
function farSpawn(battle: Battle, enemyId: EnemyId, box: Rect, self?: Point): Point {
  const { enemies, spawnMarkers } = battle.state;
  const other = enemyId !== "gemini_twin" ? undefined
    : [...enemies, ...spawnMarkers].find((e) => e !== self && e.enemyId === enemyId);
  return farthestPoint(battle, other, box);
}

export function addMarker(battle: Battle, enemyId: EnemyId, ticksLeft = MARKER_TICKS, box = spawnBox(battle.state.player)): GameEvent {
  const { state } = battle;
  const p = isBoss(enemyId) ? farSpawn(battle, enemyId, box) : farPoint(battle, 240, box);
  const id = state.nextEntityId++;
  state.spawnMarkers.push({ id, enemyId, ...p, ticksLeft, ticksTotal: MARKER_TICKS });
  return { type: "spawn_warned", markerId: id, enemyId, ...p };
}
export function warnBoss(battle: Battle, enemyId: BossId, box = spawnBox(battle.state.player)): GameEvent[] {
  const { wave } = battle.state;
  wave.bossesExpected = enemyId === "gemini_twin" ? 2 : 1;
  wave.bossesSpawned = 0;
  return Array.from({ length: wave.bossesExpected }, () => addMarker(battle, enemyId, MARKER_TICKS, box));
}

/** 进入吸豆：与契约第 2 节一致，清空一切敌方与友方的战斗实体 */
export function beginSweep({ state }: Battle, reason: WaveClearReason): GameEvent[] {
  state.player.hp = Math.max(1, state.player.hp);
  state.phase = "wave_sweep";
  state.weaponMounts = [];
  state.wave.sweepTicksLeft = SWEEP_TICKS;
  state.wave.clearReason = reason;
  const broken: GameEvent[] = [];
  for (const w of [...(state.obstacles ?? [])]) removeWall(state, w, "wave_sweep", broken);
  clearCombatDropsForSweep(state, broken);
  state.enemies = [];
  state.projectiles = [];
  state.turrets = [];
  state.spawnMarkers = [];
  state.telegraphs = [];
  state.starMines = [];
  state.beams = [];
  state.dataNode = null;
  state.player.overclockTicks = 0;
  state.player.overclockTotal = 0;
  state.player.shieldTicks = 0;
  state.player.shieldTotal = 0;
  state.player.empCharge = 0;
  state.player.empCooldownTicks = 0;
  state.player.empCooldownTotal = 0;
  for (const pickup of state.pickups) pickup.attracted = true;
  return [
    ...broken,
    { type: "wave_cleared", wave: state.wave.wave, reason },
    { type: "phase_changed", from: "playing", to: "wave_sweep" },
  ];
}

export function stepPlaying(battle: Battle, input: InputFrame): GameEvent[] {
  const { state, mode } = battle;
  const events: GameEvent[] = [];
  battle.pendingHazardHits = [];
  state.tick++;
  state.stats.ticksPlayed++;
  state.wave.ticksLeft--;
  syncEmpMeta(state);
  if ((state.player.overclockTicks ?? 0) > 0) {
    state.player.overclockTicks = state.player.overclockTicks! - 1;
    if (state.player.overclockTicks <= 0) {
      state.player.overclockTicks = 0;
      state.player.overclockTotal = 0;
    }
  }
  if ((state.player.empCooldownTicks ?? 0) > 0) {
    state.player.empCooldownTicks = state.player.empCooldownTicks! - 1;
    if (state.player.empCooldownTicks <= 0) {
      state.player.empCooldownTicks = 0;
      state.player.empCooldownTotal = 0;
    }
  }
  if ((state.player.shieldTicks ?? 0) > 0) {
    state.player.shieldTicks = state.player.shieldTicks! - 1;
    if (state.player.shieldTicks <= 0) {
      state.player.shieldTicks = 0;
      state.player.shieldTotal = 0;
    }
  }
  if ((state.wave.combatDropCooldownTicks ?? 0) > 0) {
    state.wave.combatDropCooldownTicks = state.wave.combatDropCooldownTicks! - 1;
  }
  for (const wall of [...(state.obstacles ?? [])]) {
    if ((wall.detonateTicks ?? 0) > 0) {
      wall.detonateTicks = wall.detonateTicks! - 1;
      if (wall.detonateTicks <= 0) {
        detonateWall(battle, wall, events);
      }
      continue;
    }
    if (--wall.ticksLeft <= 0) removeWall(state, wall, "expired", events);
  }
  const dashing = state.player.dashTicks > 0 || (input.dash && state.player.dashCooldownTicks <= 1);
  movePlayer(state, input, events);
  resolveWalls(state, events, dashing);
  // 玩家本步位移后、刷怪前计时。只释放已有实体，不走死亡、掉落或补召流程。
  if (mode !== "stress") {
    state.enemies = state.enemies.filter(e => {
      if (isBoss(e.enemyId)) return true;
      e.farTicks = dist(e, state.player) > previewMap.recycleDistance ? (e.farTicks ?? 0) + 1 : 0;
      return e.farTicks < previewMap.recycleTicks;
    });
  }
  stepDataNode(battle, events);
  const firstNewId = state.nextEntityId;
  // dashTicks 在 movePlayer 内递减，末步和贴边冲刺仍使用本步锁定方向。
  const box = spawnBox(state.player, dashing);
  stepMarkers(battle, events, box);
  if (battle.bossAwayTicks !== null) stepBossAway(battle, battle.bossAwayTicks - 1);
  stepBeams(battle);
  stepEnemies(battle, events, firstNewId);
  stepStarMines(battle, events);
  resolveWalls(state, events, false);
  if (mode === "stress") {
    stepStress(battle, events);
  } else {
    fireWeapons(battle, events);
    moveProjectiles(battle, events);
  }
  state.enemies = state.enemies.filter((e) => e.hp > 0);
  const { wave } = state;
  hurtPlayer(battle, events);
  const dropCount = state.combatDrops?.length ?? 0;
  stepPickups(battle, events, false);
  stepCombatDrops(battle, events, dropCount);
  state.enemies = state.enemies.filter((e) => e.hp > 0);
  if (mode !== "stress") {
    stepTurretFire(battle, events);
    for (const p of state.projectiles) {
      if (p.estimate && !state.enemies.some(e => e.id === p.estimate!.targetId)) delete p.estimate;
    }
  }
  cleanTelegraphs(state);
  const bossesDead = wave.bossesExpected > 0 && wave.bossesSpawned === wave.bossesExpected &&
    !state.enemies.some((e) => isBoss(e.enemyId));
  const finalKill = bossesDead && wave.wave === 8;
  if (mode === "normal" && (finalKill || wave.ticksLeft <= 0) && state.player.hp === 0) {
    state.player.hp = 1;
    state.stats.killedBy = null;
    const hit = events.find(e => e.type === "player_hit");
    if (hit) hit.hp = 1;
  }
  if (battle.dropLoop && ++battle.dropLoopTicks >= 240) {
    battle.dropLoopTicks = 0;
    const kinds = ["drop_heal", "drop_shield", "drop_bomb"] as const;
    if ((state.combatDrops?.length ?? 0) < 2) {
      const next = kinds[(state.tick / 240 | 0) % kinds.length]!;
      addCombatDrop(state, farPoint(battle, 140), next, events);
    }
    for (let i = 0; i < 6; i++) {
      addPickup(battle, farPoint(battle, 120), i % 2 ? "xp" : "gold", i % 2 ? 2 : 3);
    }
  }
  while (mode === "stress" && state.pickups.length < STRESS.pickups) {
    addPickup(battle, farPoint(battle, 200), state.pickups.length % 2 ? "xp" : "gold", 1);
  }

  if (mode !== "normal") {
    if (wave.ticksLeft <= 0) wave.ticksLeft = wave.ticksTotal;
    if (battle.bossLoop && bossesDead) {
      wave.bossesExpected = 0;
      battle.bossReturnTicks = BOSS_RETURN_TICKS;
    } else if (battle.bossReturnTicks > 0 && --battle.bossReturnTicks === 0) {
      events.push(...warnBoss(battle, battle.bossLoop!, box));
    }
  } else if (finalKill) {
    events.push(...beginSweep(battle, "bosses_dead"));
  } else if (wave.ticksLeft <= 0) {
    events.push(...beginSweep(battle, "timeout"));
  } else if (state.player.hp <= 0) {
    state.phase = "gameover";
    events.push({ type: "player_died", x: state.player.x, y: state.player.y });
    events.push({ type: "phase_changed", from: "playing", to: "gameover" });
  }
  return events;
}

/** 返回 true 表示吸豆结束，由外层决定去升级、商店还是通关 */
export function stepSweep(battle: Battle, input: InputFrame, events: GameEvent[]): boolean {
  const { state } = battle;
  state.tick++;
  state.stats.ticksPlayed++;
  movePlayer(state, input, events);
  stepPickups(battle, events, true);
  state.wave.sweepTicksLeft--;
  return state.wave.sweepTicksLeft <= 0;
}

function stepStarMines(battle: Battle, events: GameEvent[]) {
  const { state } = battle;
  state.starMines = (state.starMines ?? []).filter((mine) => {
    if (--mine.ticksLeft > 0) return true;
    const baseAngle = Math.atan2(mine.normalY, mine.normalX);
    for (const dir of [0, Math.PI]) {
      const shot = addShot(battle, "enemy_star", mine, baseAngle + dir, 1, 185);
      Object.assign(shot, { sourceEnemy: "gemini_twin", damage: 14, radius: 8 });
    }
    events.push({ type: "star_mine_detonated", id: mine.id, ownerId: mine.ownerId, x: mine.x, y: mine.y });
    return false;
  });
}

function stepBeams(battle: Battle) {
  const { state } = battle;
  state.beams = (state.beams ?? []).filter((beam) => {
    const owner = state.enemies.find((e) => e.id === beam.ownerId && e.hp > 0);
    if (!owner || --beam.ticksLeft <= 0) return false;
    beam.x = owner.x;
    beam.y = owner.y;
    const progress = (beam.ticksTotal - beam.ticksLeft) / Math.max(1, beam.ticksTotal - 1);
    beam.angle = beam.startAngle + (beam.endAngle - beam.startAngle) * progress;
    return true;
  });
}

/** 时间到了就送走。正在瞄准或冲锋时先等它做完，否则预警线会和本体对不上 */
function stepBossAway(battle: Battle, left: number) {
  const { state } = battle;
  const busy = state.enemies.some((e) => e.action === "aim" || e.action === "dash");
  battle.bossAwayTicks = left > 0 || busy ? left : BOSS_AWAY_TICKS;
  if (left <= 0 && !busy) sendBossesAway(state);
}
/** 玩家在左半边就放到右边，反之亦然；两只分在上下两角 */
function sendBossesAway({ player, enemies }: GameState) {
  for (const e of enemies) {
    if (e.enemyId !== "grok_elite" && e.enemyId !== "gemini_twin") continue;
    e.x = player.x < ARENA_WIDTH / 2 ? ARENA_WIDTH : 0;
    e.y = e.bossIndex ? ARENA_HEIGHT : 0;
    clampToArena(e);
    e.prevX = e.x;
    e.prevY = e.y;
  }
}

function movePlayer(state: GameState, input: InputFrame, events: GameEvent[]) {
  const p = state.player;
  p.prevX = p.x;
  p.prevY = p.y;
  if (p.invulnTicks > 0) p.invulnTicks--;
  if (p.dashCooldownTicks > 0) p.dashCooldownTicks--;
  let dx = input.moveX;
  let dy = input.moveY;
  let limit = Infinity;
  if (!dx && !dy && input.pointer) {
    dx = input.pointer.x - p.x;
    dy = input.pointer.y - p.y;
    limit = Math.max(0, Math.hypot(dx, dy) - 8);
  }
  const length = Math.hypot(dx, dy);
  p.moving = length > 0 && limit > 0;
  if (p.moving) {
    p.facingX = dx / length;
    p.facingY = dy / length;
  }
  if (input.dash && p.dashCooldownTicks === 0) {
    p.dashTicks = DASH_TICKS;
    p.dashDirX = p.facingX;
    p.dashDirY = p.facingY;
    p.dashCooldownTicks = DASH_COOLDOWN_TICKS;
    state.stats.dashCount++;
    events.push({ type: "player_dashed", x: p.x, y: p.y, dirX: p.dashDirX, dirY: p.dashDirY });
  }
  const speed = moveSpeed(p) * DT;
  if (p.dashTicks > 0) {
    p.dashTicks--;
    p.x += p.dashDirX * speed * 2.6;
    p.y += p.dashDirY * speed * 2.6;
  } else if (p.moving) {
    p.x += p.facingX * Math.min(speed, limit);
    p.y += p.facingY * Math.min(speed, limit);
  }
  if (p.knockbackTicks > 0) {
    p.knockbackTicks--;
    p.x += p.knockbackDirX * 24 / KNOCKBACK_TICKS;
    p.y += p.knockbackDirY * 24 / KNOCKBACK_TICKS;
  }
  clampToArena(p);
}

function stepMarkers(battle: Battle, events: GameEvent[], box: Rect) {
  const { state } = battle;
  const { wave } = state;
  const priorMarkers = state.spawnMarkers.length;
  const boss = battle.mode === "normal" ? waveBoss(wave.wave) : null;
  if (boss && wave.ticksTotal - wave.ticksLeft === 60) events.push(...warnBoss(battle, boss, box));
  if (battle.mode !== "stress" && --wave.nextSpawnTicks <= 0) {
    wave.nextSpawnTicks = WAVES[wave.wave - 1]!.interval;
    const lastsLongEnough = battle.mode !== "normal" || wave.ticksLeft > MARKER_TICKS;
    const count = 1 + Math.floor(battle.random() * 2);
    for (let i = 0; i < count && lastsLongEnough &&
      state.enemies.length + state.spawnMarkers.length < battle.maxMobs; i++) {
      events.push(addMarker(battle, rollMob(battle), MARKER_TICKS, box));
    }
  }
  state.spawnMarkers = state.spawnMarkers.filter((marker, index) => {
    if (index >= priorMarkers || --marker.ticksLeft > 0) return true;
    if (dist(marker, state.player) < 180) {
      const { x, y } = farSpawn(battle, marker.enemyId, box, marker);
      const p = { x, y };
      Object.assign(marker, p, { ticksLeft: MARKER_TICKS });
      events.push({ type: "spawn_relocated", markerId: marker.id, ...p });
      return true;
    }
    const enemy = addEnemy(battle, marker.enemyId, marker);
    events.push({ type: "enemy_spawned", id: enemy.id, enemyId: enemy.enemyId, x: enemy.x, y: enemy.y });
    return false;
  });
}

function stepPickups(battle: Battle, events: GameEvent[], sweeping: boolean) {
  const { state } = battle;
  const p = state.player;
  const range = effectivePickupRadius(state);
  const last = sweeping && state.wave.sweepTicksLeft <= 1;
  const taken: typeof state.pickups = [];
  state.pickups = state.pickups.filter((pickup) => {
    pickup.prevX = pickup.x;
    pickup.prevY = pickup.y;
    const d = dist(pickup, p);
    if (d <= range) pickup.attracted = true;
    if (!pickup.attracted) return true;
    const speed = sweeping ? Math.max(460 * DT, d / state.wave.sweepTicksLeft) : 460 * DT;
    if (d > 0) {
      pickup.x += (p.x - pickup.x) / d * Math.min(d, speed);
      pickup.y += (p.y - pickup.y) / d * Math.min(d, speed);
    }
    if (!last && dist(pickup, p) > 28) return true;
    taken.push(pickup);
    return false;
  });
  // 先移除本帧收取的豆子，再结算。脉冲新掉落保留至下一帧。
  for (const pickup of taken) {
    events.push({
      type: "pickup_collected", kind: pickup.kind, value: pickup.value, x: pickup.x, y: pickup.y,
    });
    if (pickup.kind === "gold") {
      state.gold += pickup.value;
      state.stats.goldCollected += pickup.value;
    } else {
      state.xp += pickup.value;
      while (state.xp >= state.xpNeed) {
        state.xp -= state.xpNeed;
        state.level++;
        state.xpNeed = xpNeed(state.level);
        if (state.config?.levelUpEnabled) state.pendingLevelUps++;
        events.push({ type: "level_gained", level: state.level });
      }
    }
    if (!sweeping) addEmpCharge(battle, 1, events);
  }
}
