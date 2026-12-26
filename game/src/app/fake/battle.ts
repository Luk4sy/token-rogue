/** 第 1 波的简化战斗：只求画面和声音的素材齐全、像真的，不保证数值和规则与真引擎一致。 */
import type {
  EnemyState, GameEvent, GameState, InputFrame, PickupState, ProjectileState, SlotIndex, WeaponId,
} from "../../contract/types";
import { ARENA_HEIGHT, ARENA_WIDTH, WALKABLE } from "../../contract/types";
import { GUN_COOLDOWN, GUN_HITS, GUN_RADIUS, WEAPONS } from "./catalog";
import { DASH_COOLDOWN_TICKS } from "./snapshot";

const DT = 1 / 60;
const MARKER_TICKS = 48;
const DASH_TICKS = 11;
const KNOCKBACK_TICKS = 7;
export const SWEEP_TICKS = 54;
export const WAVE_TICKS = 1500;

/** normal 正常打完一波；battle 不会死也不结束；stress 另外保持 60 怪 150 弹 100 掉落 */
export type BattleMode = "normal" | "battle" | "stress";
export interface Battle {
  state: GameState;
  mode: BattleMode;
  random: () => number;
  /** battle 场景里贴着玩家来回晃的示范弹丸，不造成伤害，只供检查层级 */
  demoOrbId: number | null;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);
export const xpNeed = (level: number) =>
  Math.round(14 + (level - 1) * 10 + (level - 1) ** 1.45 * 4);

function randomPoint({ random }: Battle) {
  return {
    x: WALKABLE.minX + random() * (WALKABLE.maxX - WALKABLE.minX),
    y: WALKABLE.minY + random() * (WALKABLE.maxY - WALKABLE.minY),
  };
}
/** 离玩家够远的随机点 */
export function farPoint(battle: Battle, min = 200) {
  let best = randomPoint(battle);
  for (let i = 0; i < 8 && dist(best, battle.state.player) < min; i++) {
    const next = randomPoint(battle);
    if (dist(next, battle.state.player) > dist(best, battle.state.player)) best = next;
  }
  return best;
}
const body = (state: GameState, p: { x: number; y: number }, radius: number) => ({
  id: state.nextEntityId++, x: p.x, y: p.y, prevX: p.x, prevY: p.y, radius,
});

export function addBug(battle: Battle, p: { x: number; y: number }): EnemyState {
  const { state } = battle;
  // 故意比 Spec 的 24 血厚：站着不动也会受伤、阵亡，不用操作就能看到这两段表现
  const hp = battle.mode === "battle" ? 240 : 72;
  const enemy: EnemyState = {
    ...body(state, p, 15), enemyId: "popup_bug", hp, maxHp: hp, action: "move", actionTicks: 0,
    shotCooldownTicks: 0, dirX: 0, dirY: 0, dashSpeed: 0, swapCooldownTicks: 0,
  };
  state.enemies.push(enemy);
  state.stats.spawnedByEnemy.popup_bug++;
  return enemy;
}
export function addPickup(battle: Battle, p: { x: number; y: number }, kind: PickupState["kind"]) {
  battle.state.pickups.push({
    ...body(battle.state, p, 6), kind, value: kind === "xp" ? 2 : 3, attracted: false,
  });
}
export function addMarker(battle: Battle, ticksLeft = MARKER_TICKS): GameEvent {
  const { state } = battle;
  const p = farPoint(battle);
  const id = state.nextEntityId++;
  state.spawnMarkers.push({
    id, enemyId: "popup_bug", ...p, ticksLeft, ticksTotal: MARKER_TICKS,
  });
  return { type: "spawn_warned", markerId: id, enemyId: "popup_bug", ...p };
}
export function addProjectile(
  battle: Battle, p: { x: number; y: number }, angle: number, enemy: boolean, tier: 1 | 2 | 3 | 4 = 1,
): ProjectileState {
  const speed = enemy ? 190 : 430;
  const projectile: ProjectileState = {
    ...body(battle.state, p, enemy ? 7 : GUN_RADIUS[tier - 1]!),
    kind: enemy ? "enemy_orb" : "whale",
    faction: enemy ? "enemy" : "player",
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    damage: enemy ? 10 : WEAPONS.whale_gun.damage[tier - 1]!,
    crit: false,
    tier: enemy ? null : tier,
    sourceWeapon: enemy ? null : "whale_gun",
    ticksLeft: enemy ? 6000 : 59,
    hitsLeft: enemy ? 1 : GUN_HITS[tier - 1]!,
    hitIds: [],
    returning: false,
  };
  battle.state.projectiles.push(projectile);
  return projectile;
}

export function stepPlaying(battle: Battle, input: InputFrame): GameEvent[] {
  const { state, mode } = battle;
  const events: GameEvent[] = [];
  state.tick++;
  state.stats.ticksPlayed++;
  state.wave.ticksLeft--;
  movePlayer(state, input, events);
  stepMarkers(battle, events);
  moveEnemies(state);
  if (mode === "stress") {
    stepStress(battle, events);
  } else {
    fireGuns(battle, events);
    moveProjectiles(battle, events);
  }
  hurtPlayer(battle, events);
  stepPickups(state, events, false);
  if (mode === "stress") {
    while (state.pickups.length < 100) {
      addPickup(battle, farPoint(battle), state.pickups.length % 2 ? "xp" : "gold");
    }
  }

  if (state.wave.ticksLeft <= 0 && mode !== "normal") state.wave.ticksLeft = state.wave.ticksTotal;
  if (state.wave.ticksLeft <= 0) {
    state.player.hp = Math.max(1, state.player.hp);
    state.phase = "wave_sweep";
    state.wave.sweepTicksLeft = SWEEP_TICKS;
    state.enemies = [];
    state.projectiles = [];
    state.spawnMarkers = [];
    for (const pickup of state.pickups) pickup.attracted = true;
    events.push({ type: "wave_cleared", wave: 1, reason: "timeout" });
    events.push({ type: "phase_changed", from: "playing", to: "wave_sweep" });
  } else if (state.player.hp <= 0) {
    state.phase = "gameover";
    events.push({ type: "player_died", x: state.player.x, y: state.player.y });
    events.push({ type: "phase_changed", from: "playing", to: "gameover" });
  }
  return events;
}

/** 返回 true 表示吸豆结束，由外层进商店 */
export function stepSweep(battle: Battle, input: InputFrame, events: GameEvent[]): boolean {
  const { state } = battle;
  state.tick++;
  state.stats.ticksPlayed++;
  movePlayer(state, input, events);
  stepPickups(state, events, true);
  state.wave.sweepTicksLeft--;
  return state.wave.sweepTicksLeft <= 0;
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
  const speed = 220 * (1 + p.stats.moveSpeedPct / 100) * DT;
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
  p.x = clamp(p.x, WALKABLE.minX, WALKABLE.maxX);
  p.y = clamp(p.y, WALKABLE.minY, WALKABLE.maxY);
}

function stepMarkers(battle: Battle, events: GameEvent[]) {
  const { state } = battle;
  const { wave } = state;
  if (--wave.nextSpawnTicks <= 0) {
    wave.nextSpawnTicks = 69;
    const lastsLongEnough = battle.mode !== "normal" || wave.ticksLeft > MARKER_TICKS;
    const count = 1 + Math.floor(battle.random() * 2);
    for (let i = 0; i < count && lastsLongEnough &&
      state.enemies.length + state.spawnMarkers.length < 60; i++) {
      events.push(addMarker(battle));
    }
  }
  state.spawnMarkers = state.spawnMarkers.filter((marker) => {
    if (--marker.ticksLeft > 0) return true;
    if (dist(marker, state.player) < 180) {
      const p = farPoint(battle);
      Object.assign(marker, p, { ticksLeft: MARKER_TICKS });
      events.push({ type: "spawn_relocated", markerId: marker.id, ...p });
      return true;
    }
    const enemy = addBug(battle, marker);
    events.push({ type: "enemy_spawned", id: enemy.id, enemyId: enemy.enemyId, x: enemy.x, y: enemy.y });
    return false;
  });
}

function moveEnemies(state: GameState) {
  for (const e of state.enemies) {
    const d = dist(e, state.player);
    e.prevX = e.x;
    e.prevY = e.y;
    if (d > 1) {
      e.x += (state.player.x - e.x) / d * 96 * DT;
      e.y += (state.player.y - e.y) / d * 96 * DT;
    }
  }
  for (let i = 0; i < state.enemies.length; i++) {
    for (let j = i + 1; j < state.enemies.length; j++) {
      const a = state.enemies[i]!;
      const b = state.enemies[j]!;
      const d = dist(a, b);
      const push = (a.radius + b.radius - d) / 2;
      if (push <= 0) continue;
      const nx = d > 0 ? (a.x - b.x) / d : 1;
      const ny = d > 0 ? (a.y - b.y) / d : 0;
      a.x += nx * push;
      a.y += ny * push;
      b.x -= nx * push;
      b.y -= ny * push;
    }
  }
}

function fireGuns(battle: Battle, events: GameEvent[]) {
  const { state } = battle;
  const p = state.player;
  state.weapons.forEach((weapon, i) => {
    if (!weapon) return;
    if (weapon.cooldownTicks > 0) weapon.cooldownTicks--;
    if (weapon.cooldownTicks > 0 || weapon.weaponId !== "whale_gun") return;
    let target: EnemyState | null = null;
    for (const e of state.enemies) if (!target || dist(e, p) < dist(target, p)) target = e;
    if (!target || dist(target, p) > 420) return;
    const crit = battle.random() * 100 < p.stats.critChance;
    const shot = addProjectile(
      battle, p, Math.atan2(target.y - p.y, target.x - p.x), false, weapon.tier,
    );
    shot.crit = crit;
    shot.damage = Math.round(shot.damage * (1 + p.stats.damagePct / 100) * (crit ? 1.7 : 1));
    weapon.cooldownTicks = Math.round(
      GUN_COOLDOWN[weapon.tier - 1]! / (1 + p.stats.attackSpeedPct / 100) * 60,
    );
    events.push({
      type: "weapon_fired", weaponId: "whale_gun", tier: weapon.tier, slot: i as SlotIndex,
      x: p.x, y: p.y, targetX: target.x, targetY: target.y,
    });
  });
}

function hitEnemy(
  battle: Battle, e: EnemyState, damage: number, crit: boolean, weaponId: WeaponId, events: GameEvent[],
) {
  const { state } = battle;
  e.hp = Math.max(0, e.hp - damage);
  state.stats.damageByWeapon[weaponId] += damage;
  events.push({
    type: "enemy_hit", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y, damage, crit, weaponId,
  });
  if (e.hp > 0) return;
  state.stats.kills++;
  state.stats.killsByEnemy[e.enemyId]++;
  events.push({ type: "enemy_killed", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y });
  for (const kind of ["xp", "gold"] as const) {
    addPickup(battle, {
      x: clamp(e.x + (battle.random() - 0.5) * 30, WALKABLE.minX, WALKABLE.maxX),
      y: clamp(e.y + (battle.random() - 0.5) * 30, WALKABLE.minY, WALKABLE.maxY),
    }, kind);
  }
}

function moveProjectiles(battle: Battle, events: GameEvent[]) {
  const { state } = battle;
  state.projectiles = state.projectiles.filter((shot) => {
    shot.prevX = shot.x;
    shot.prevY = shot.y;
    if (shot.id === battle.demoOrbId) {
      shot.x = state.player.x + 26 * Math.sin(state.tick / 40);
      shot.y = state.player.y;
      return true;
    }
    shot.x += shot.vx * DT;
    shot.y += shot.vy * DT;
    for (const e of state.enemies) {
      if (shot.hitsLeft === 0) break;
      if (e.hp <= 0 || shot.hitIds.includes(e.id) || dist(shot, e) > shot.radius + e.radius) continue;
      shot.hitIds.push(e.id);
      if (shot.hitsLeft !== null) shot.hitsLeft--;
      hitEnemy(battle, e, shot.damage, shot.crit, "whale_gun", events);
    }
    return shot.hitsLeft !== 0 && --shot.ticksLeft > 0;
  });
  state.enemies = state.enemies.filter((e) => e.hp > 0);
}

/** 弹丸穿来穿去不消失；命中只出事件不扣血，数量因此保持恒定 */
function stepStress(battle: Battle, events: GameEvent[]) {
  const { state, random } = battle;
  for (const shot of state.projectiles) {
    shot.prevX = shot.x;
    shot.prevY = shot.y;
    shot.x += shot.vx * DT;
    shot.y += shot.vy * DT;
    if (shot.x < 0 || shot.x > ARENA_WIDTH || shot.y < 0 || shot.y > ARENA_HEIGHT) {
      shot.x = shot.prevX = (shot.x + ARENA_WIDTH) % ARENA_WIDTH;
      shot.y = shot.prevY = (shot.y + ARENA_HEIGHT) % ARENA_HEIGHT;
    }
  }
  if (state.tick % 4 === 0) {
    const e = state.enemies[Math.floor(random() * state.enemies.length)]!;
    const crit = random() < 0.2;
    events.push({
      type: "enemy_hit", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y,
      damage: crit ? 31 : 18, crit, weaponId: "whale_gun",
    });
  }
  if (state.tick % 8 === 0) {
    const { x, y } = state.player;
    const target = state.enemies[0]!;
    events.push({
      type: "weapon_fired", weaponId: "whale_gun", tier: 1, slot: 0, x, y,
      targetX: target.x, targetY: target.y,
    });
  }
}

function hurtPlayer(battle: Battle, events: GameEvent[]) {
  const { state, mode } = battle;
  const p = state.player;
  if (p.invulnTicks > 0 || p.dashTicks > 0) return;
  const source = state.enemies.find((e) => dist(e, p) < e.radius + p.radius);
  if (!source) return;
  const d = dist(source, p);
  p.hp = Math.max(0, p.hp - 8);
  if (p.hp === 0 && mode !== "normal") p.hp = p.stats.maxHp;
  p.invulnTicks = 39;
  p.knockbackTicks = KNOCKBACK_TICKS;
  p.knockbackDirX = d > 0 ? (p.x - source.x) / d : 1;
  p.knockbackDirY = d > 0 ? (p.y - source.y) / d : 0;
  state.stats.damageTaken += 8;
  // 与契约一致：同 tick 过波时保底 1 血
  const hp = state.wave.ticksLeft <= 0 ? Math.max(1, p.hp) : p.hp;
  events.push({ type: "player_hit", damage: 8, hp, x: p.x, y: p.y });
}

function stepPickups(state: GameState, events: GameEvent[], sweeping: boolean) {
  const p = state.player;
  const last = sweeping && state.wave.sweepTicksLeft <= 1;
  state.pickups = state.pickups.filter((pickup) => {
    pickup.prevX = pickup.x;
    pickup.prevY = pickup.y;
    const d = dist(pickup, p);
    if (d <= p.stats.pickupRadius) pickup.attracted = true;
    if (!pickup.attracted) return true;
    const speed = sweeping ? Math.max(460 * DT, d / state.wave.sweepTicksLeft) : 460 * DT;
    if (d > 0) {
      pickup.x += (p.x - pickup.x) / d * Math.min(d, speed);
      pickup.y += (p.y - pickup.y) / d * Math.min(d, speed);
    }
    if (!last && dist(pickup, p) > 28) return true;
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
        events.push({ type: "level_gained", level: state.level });
      }
    }
    return false;
  });
}
