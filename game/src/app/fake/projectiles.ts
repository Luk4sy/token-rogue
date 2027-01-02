/** 弹丸、命中与玩家受伤 */
import type {
  EnemyId, EnemyState, GameEvent, ProjectileKind, ProjectileState, ShotRef, Rect, Tier, WeaponId,
} from "../../contract/types";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../contract/types";
import { type Battle, KNOCKBACK_TICKS } from "./battle";
import { BOOM_RADIUS, ENEMIES, GUN_HITS, GUN_RADIUS, WEAPONS } from "./catalog";
import {
  addPickup, body, clamp, clampToArena, direction, dist, DT, type Point, segmentDist, sightBox, walkableSight,
} from "./geometry";
import { hitWalls, removeWall } from "./walls";
import { updateGptPhase } from "./gpt";
import { GEMINI_PHASE, isBoss, updateGrokEnrage } from "./enemies";
import { maybeSpawnCombatDrop } from "./pickups";

const SPEED: Record<ProjectileKind, number> = {
  whale: 430, boomerang: 380, turret_shot: 400, enemy_orb: 190, enemy_star: 210,
};
const WEAPON_OF = { whale: "whale_gun", boomerang: "boom_whale", turret_shot: "mini_turret" } as const;
const RETURN_SPEED = 460;
const FOREVER = 6000;
/** 敌弹离玩家超过这么远就移除 */
const ENEMY_SHOT_MAX_DIST = 900;

export function addShot(
  { state }: Battle, kind: ProjectileKind, p: Point, angle: number, tier: Tier = 1, speedOverride?: number,
): ProjectileState {
  const speed = speedOverride ?? SPEED[kind];
  const base = { ...body(state, p, 7), kind, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed };
  const rest = { crit: false, hitIds: [], returning: false };
  let shot: ProjectileState;
  if (kind === "enemy_orb" || kind === "enemy_star") {
    shot = {
      ...base, ...rest, faction: "enemy", sourceEnemy: kind === "enemy_star" ? "gemini_twin" : "ad_turret", radius: kind === "enemy_orb" ? 7 : 8,
      damage: kind === "enemy_orb" ? 9 : 12, tier: null, sourceWeapon: null, ticksLeft: FOREVER, hitsLeft: 1,
    };
  } else {
    const sourceWeapon = WEAPON_OF[kind];
    shot = {
      ...base, ...rest, faction: "player", tier, sourceWeapon,
      radius: kind === "whale" ? GUN_RADIUS[tier - 1]! : kind === "boomerang" ? BOOM_RADIUS[tier - 1]! : 7,
      damage: WEAPONS[sourceWeapon].damage[tier - 1]!,
      ticksLeft: kind === "whale" ? 59 : kind === "boomerang" ? 57 : 48,
      hitsLeft: kind === "whale" ? GUN_HITS[tier - 1]! : kind === "boomerang" ? null : 1,
    };
  }
  state.projectiles.push(shot);
  return shot;
}

export function hitEnemy(
  battle: Battle, e: EnemyState, damage: number, crit: boolean, weaponId: WeaponId | null, tier: Tier | null,
  events: GameEvent[], shot?: ShotRef,
) {
  const { state, random } = battle;
  const { enemyId, id, x, y } = e;
  if (e.invulnerable) {
    if (weaponId && (e.immuneNotifyCooldownTicks ?? 0) <= 0) {
      e.immuneNotifyCooldownTicks = GEMINI_PHASE.immuneCooldown;
      events.push({ type: "enemy_immune", ...(shot && { shot }), id, enemyId, x, y, weaponId });
    }
    return;
  }
  const mul = e.damageTakenMul ?? 1;
  const finalDamage = mul === 1 ? damage : Math.round(damage * mul);
  const vulnerable = mul > 1;
  e.hp = Math.max(0, e.hp - finalDamage);
  if (weaponId && tier) {
    state.stats.damageByWeapon[weaponId] += finalDamage;
    events.push({
      type: "enemy_hit", ...(shot && { shot }),
      id,
      enemyId,
      x,
      y,
      damage: finalDamage,
      crit,
      weaponId,
      tier,
      ...(vulnerable ? { vulnerable: true } : {}),
    });
  }
  if (enemyId === "grok_elite") {
    updateGrokEnrage(e, events);
  }
  if (enemyId === "gpt_boss") {
    updateGptPhase(battle, e, events);
    if (!e.hp) {
      for (const w of [...(state.obstacles ?? [])]) removeWall(state, w, "boss_dead", events);
      state.telegraphs = state.telegraphs.filter(t => t.ownerId !== id);
      state.beams = (state.beams ?? []).filter(b => b.ownerId !== id);
    }
  }
  if (e.hp > 0) return;
  if (enemyId === "gemini_twin" && !state.enemies.some((other) => other.id !== id && other.enemyId === "gemini_twin" && other.hp > 0)) {
    state.starMines = [];
  }
  state.stats.kills++;
  state.stats.killsByEnemy[enemyId]++;
  events.push({ type: "enemy_killed", id, enemyId, x, y });
  maybeSpawnCombatDrop(battle, e, events);
  const { xp, gold } = ENEMIES[enemyId];
  const pieces = enemyId === "gpt_boss" ? 12 : isBoss(enemyId) ? 10 : 1;
  const drop = (kind: "xp" | "gold", value: number) => {
    const p = { x: x + (random() - 0.5) * e.radius * 2, y: y + (random() - 0.5) * e.radius * 2 };
    clampToArena(p);
    addPickup(battle, p, kind, value);
  };
  if (xp > 0) drop("xp", xp);
  state.goldCarry += gold * 100 * (100 + state.player.stats.goldDropPct);
  const amount = Math.floor(state.goldCarry / 10000);
  state.goldCarry %= 10000;
  for (let i = 0; i < pieces; i++) drop("gold", Math.floor(amount / pieces) + Number(i < amount % pieces));
}

export function moveProjectiles(battle: Battle, events: GameEvent[]) {
  const { state } = battle;
  const p = state.player;
  state.projectiles = state.projectiles.filter((shot) => {
    shot.prevX = shot.x;
    shot.prevY = shot.y;
    if (shot.id === battle.demoOrbId) {
      shot.x = p.x + 26 * Math.sin(state.tick / 40);
      shot.y = p.y;
      return true;
    }
    if (shot.returning) {
      const dir = direction(shot, p);
      shot.vx = dir.x * RETURN_SPEED;
      shot.vy = dir.y * RETURN_SPEED;
    }
    shot.ticksLeft--;
    if (shot.curve && !shot.returning) {
      const { x, y, amplitude, nominalDeg, totalTicks } = shot.curve;
      const elapsed = totalTicks - shot.ticksLeft;
      const lateral = -Math.sign(nominalDeg) * amplitude * Math.sin(2 * Math.PI * elapsed / totalTicks);
      const speed = Math.hypot(shot.vx, shot.vy);
      shot.x = x + shot.vx * elapsed * DT - (shot.vy / speed) * lateral;
      shot.y = y + shot.vy * elapsed * DT + (shot.vx / speed) * lateral;
    } else {
      shot.x += shot.vx * DT;
      shot.y += shot.vy * DT;
    }
    if (shot.faction === "enemy") {
      const { x, y, radius: r } = shot;
      return x > -r && y > -r && x < ARENA_WIDTH + r && y < ARENA_HEIGHT + r && dist(shot, p) <= ENEMY_SHOT_MAX_DIST;
    }
    if (hitWalls(battle, shot, events)) return false;
    for (const e of state.enemies) {
      if (shot.hitsLeft === 0) break;
      if (e.hp <= 0 || shot.hitIds.includes(e.id) || dist(shot, e) > shot.radius + e.radius) continue;
      delete shot.estimate;
      shot.hitIds.push(e.id);
      if (shot.hitsLeft !== null) shot.hitsLeft--;
      hitEnemy(battle, e, shot.damage, shot.crit, shot.sourceWeapon!, shot.tier!, events, shot.shot);
    }
    if (shot.kind !== "boomerang") return shot.hitsLeft !== 0 && shot.ticksLeft > 0;
    if (shot.returning) return shot.ticksLeft > 0 && dist(shot, p) > 24;
    const x = clamp(shot.x, 0, ARENA_WIDTH);
    const y = clamp(shot.y, 0, ARENA_HEIGHT);
    // 飞满或圆心碰到场地边缘就折返，不会飞出去消失
    if (shot.ticksLeft <= 0 || x !== shot.x || y !== shot.y) {
      delete shot.estimate;
      Object.assign(shot, { x, y, returning: true, ticksLeft: 180, hitIds: [] });
    }
    return true;
  });
}

/** 只结算伤害最高的一次；真正打中的那颗弹丸才消失 */
export function hurtPlayer(battle: Battle, events: GameEvent[]) {
  const { state, mode } = battle;
  const p = state.player;
  if (p.invulnTicks > 0 || p.dashTicks > 0) return;
  let hit: { id: number; from: Point; enemyId: EnemyId; damage: number } | null = null;
  const consider = (id: number, from: Point, enemyId: EnemyId, damage: number) => {
    if (!hit || damage > hit.damage) hit = { id, from, enemyId, damage };
  };
  for (const e of state.enemies) {
    if (e.hp <= 0 || segmentDist(p, { x: e.prevX, y: e.prevY }, e) >= e.radius + p.radius) continue;
    consider(e.id, e, e.enemyId, e.enemyId === "grok_elite" && e.action === "dash" ? 18 : ENEMIES[e.enemyId].contact);
  }
  if (mode !== "stress") {
    for (const s of state.projectiles) {
      if (s.faction !== "enemy" || s.id === battle.demoOrbId || dist(s, p) >= s.radius + p.radius) continue;
      consider(s.id, s, s.sourceEnemy ?? (s.kind === "enemy_star" ? "gemini_twin" : "ad_turret"), s.damage);
    }
    for (const beam of state.beams ?? []) {
      const end = { x: beam.x + Math.cos(beam.angle) * beam.length, y: beam.y + Math.sin(beam.angle) * beam.length };
      if (segmentDist(p, beam, end) <= beam.width / 2 + p.radius) {
        consider(beam.id, beam, beam.enemyId, beam.damage);
      }
    }
    for (const h of battle.pendingHazardHits) {
      consider(h.id, h.from, h.enemyId, h.damage);
    }
  }
  const taken = hit as { id: number; from: Point; enemyId: EnemyId; damage: number } | null;
  if (!taken) return;
  state.projectiles = state.projectiles.filter((s) => s.id !== taken.id);
  const dir = direction(taken.from, p);
  if ((p.shieldTicks ?? 0) > 0) {
    p.shieldTicks = 0;
    p.shieldTotal = 0;
    p.invulnTicks = 39;
    p.knockbackTicks = KNOCKBACK_TICKS;
    p.knockbackDirX = dir.x;
    p.knockbackDirY = dir.y;
    events.push({ type: "shield_blocked", blockedDamage: taken.damage, x: p.x, y: p.y });
    return;
  }
  p.hp = Math.max(0, p.hp - taken.damage);
  if (p.hp === 0 && mode !== "normal") p.hp = p.stats.maxHp;
  if (p.hp === 0) state.stats.killedBy = taken.enemyId;
  p.invulnTicks = 39;
  p.knockbackTicks = KNOCKBACK_TICKS;
  p.knockbackDirX = dir.x;
  p.knockbackDirY = dir.y;
  state.stats.damageTaken += taken.damage;
  events.push({ type: "player_hit", damage: taken.damage, hp: p.hp, x: p.x, y: p.y });
}

/** 弹丸穿来穿去不消失；命中只出事件不扣血，数量因此保持恒定。事件密度按六把红武估 */
export function stepStress(battle: Battle, events: GameEvent[]) {
  const { state, random } = battle;
  const { tick, enemies, turrets, player: { x, y } } = state;
  // 出了视野框就从另一边进来，玩家走动时同屏数量也不变
  const box = sightBox(state.player);
  const ground = walkableSight(state.player);
  const wrap = (v: number, min: number, max: number) => v < min ? max : v > max ? min : v;
  const keepIn = (b: Point & { prevX: number; prevY: number }, { minX, minY, maxX, maxY }: Rect) => {
    const wrapped = { x: wrap(b.x, minX, maxX), y: wrap(b.y, minY, maxY) };
    if (wrapped.x !== b.x || wrapped.y !== b.y) Object.assign(b, wrapped, { prevX: wrapped.x, prevY: wrapped.y });
  };
  for (const b of [...turrets, ...state.pickups]) keepIn(b, ground);
  // 换位中的双子不搬，预警线要和本体对上
  for (const e of enemies) if (e.action === "move") keepIn(e, ground);
  for (const shot of state.projectiles) {
    shot.prevX = shot.x;
    shot.prevY = shot.y;
    shot.x += shot.vx * DT;
    shot.y += shot.vy * DT;
    keepIn(shot, box);
  }
  const target = enemies[Math.floor(random() * enemies.length)]!;
  if (tick % 2 === 0) {
    const crit = random() < 0.3;
    events.push({
      type: "enemy_hit", id: target.id, enemyId: target.enemyId, x: target.x, y: target.y,
      damage: crit ? 133 : 78, crit, weaponId: "whale_gun", tier: 4,
    });
  }
  const turret = turrets[tick % turrets.length]!;
  if (tick % 3 === 0) events.push({ type: "turret_fired", turretId: turret.id, x: turret.x, y: turret.y });
  if (tick % 8 === 0) {
    const weaponId = (["whale_gun", "boom_whale", "think_ray"] as const)[tick / 8 % 3]!;
    events.push({
      type: "weapon_fired", weaponId, tier: 4, slot: 0, x, y, targetX: target.x, targetY: target.y,
    });
    if (weaponId === "think_ray") events.push({ type: "explosion", x: target.x, y: target.y, radius: 70 });
  }
}
