/** 杂兵与 Boss 的行为。节奏照 Spec 5.5，字段的用法照契约第 4 节。 */
import type { EnemyId, EnemyState, GameEvent, GameState, TelegraphState } from "../../contract/types";
import type { Battle } from "./battle";
import { ENEMIES } from "./catalog";
import { body, clampToArena, direction, dist, DT, inSight, type Point, reach } from "./geometry";
import { addShot } from "./projectiles";

const ORB_TICKS = 156;
const STAR_TICKS = 264;
const GROK = { chase: 132, aim: 51, dash: 25, rest: 42, speed: 600 };
const SWAP = { interval: 390, aim: 54, dash: 21 };
/** 视野框外开火倒计时停在 0.3 秒 */
const HOLD_TICKS = 18;
/** Boss 掉队时加速靠近 */
const CATCH_UP = { distance: 420, speed: 200 };

export const isBoss = (id: EnemyId) => id === "grok_elite" || id === "gemini_twin";

export function addEnemy(battle: Battle, enemyId: EnemyId, p: Point): EnemyState {
  const { state } = battle;
  const { radius, hp: baseHp } = ENEMIES[enemyId];
  const boss = isBoss(enemyId);
  const hp = boss ? baseHp : baseHp * battle.hpMul;
  const bossIndex = boss ? state.wave.bossesSpawned++ : 0;
  const enemy: EnemyState = {
    ...body(state, p, radius), enemyId, hp, maxHp: hp, bossIndex, action: "move",
    actionTicks: enemyId === "grok_elite" ? GROK.chase : 0,
    shotCooldownTicks: enemyId === "ad_turret" ? ORB_TICKS / 2
      : enemyId === "gemini_twin" ? STAR_TICKS / 2 * (bossIndex + 1) : 0,
    dirX: 0, dirY: 0, dashSpeed: 0,
    swapCooldownTicks: enemyId === "gemini_twin" ? SWAP.interval : 0,
  };
  state.enemies.push(enemy);
  state.stats.spawnedByEnemy[enemyId]++;
  return enemy;
}

/** 主人已死，或换位时少了一只，预警线立即消失 */
export function cleanTelegraphs(state: GameState) {
  const alive = new Set(state.enemies.map((e) => e.id));
  const twins = state.enemies.filter((e) => e.enemyId === "gemini_twin").length;
  state.telegraphs = state.telegraphs.filter((t) =>
    alive.has(t.ownerId) && (t.kind === "grok_dash" || twins === 2));
}

function warn(
  battle: Battle, owner: EnemyState, kind: TelegraphState["kind"], end: Point, ticks: number, events: GameEvent[],
) {
  const { state } = battle;
  const id = state.nextEntityId++;
  state.telegraphs.push({
    id, ownerId: owner.id, kind, x1: owner.x, y1: owner.y, x2: end.x, y2: end.y,
    width: owner.radius * 2, ticksLeft: ticks, ticksTotal: ticks,
  });
  const enemyId = kind === "grok_dash" ? "grok_elite" : "gemini_twin";
  events.push({ type: "dash_warned", telegraphId: id, ownerId: owner.id, enemyId });
}
const setAction = (e: EnemyState, action: EnemyState["action"], ticks: number) => {
  e.action = action;
  e.actionTicks = ticks;
  if (action === "aim" || action === "dash") return;
  e.dirX = e.dirY = e.dashSpeed = 0;
};
const walk = (e: EnemyState, dir: Point, speed: number) => {
  e.x += dir.x * speed * DT;
  e.y += dir.y * speed * DT;
};
/** 冲一步；碰到边界就停在边上，不沿边滑 */
const dash = (e: EnemyState) => {
  const dir = { x: e.dirX, y: e.dirY };
  walk(e, dir, reach(e, dir, e.dashSpeed * DT) / DT);
};

const bossSpeed = (e: EnemyState, player: Point) =>
  dist(e, player) > CATCH_UP.distance ? CATCH_UP.speed : ENEMIES[e.enemyId].speed;
/** 走一格开火倒计时，返回 true 表示这一 tick 开火；视野框外最低停在 0.3 秒，已低于它也退回来 */
function readyToFire(e: EnemyState, player: Point): boolean {
  if (e.shotCooldownTicks <= HOLD_TICKS && !inSight(player, e)) {
    e.shotCooldownTicks = HOLD_TICKS;
    return false;
  }
  return --e.shotCooldownTicks <= 0;
}

function stepGrok(battle: Battle, e: EnemyState, events: GameEvent[]) {
  const { player } = battle.state;
  if (e.action === "move" && dist(e, player) > 1) walk(e, direction(e, player), bossSpeed(e, player));
  if (e.action === "dash") dash(e);
  // 视野框外不开始瞄准，停在最后 1 tick 继续追
  if (e.action === "move" && e.actionTicks <= 1 && !inSight(player, e)) return;
  if (--e.actionTicks > 0) return;
  switch (e.action) {
    case "move": {
      const dir = direction(e, player);
      const length = reach(e, dir, GROK.dash * GROK.speed * DT);
      setAction(e, "aim", GROK.aim);
      e.dirX = dir.x;
      e.dirY = dir.y;
      e.dashSpeed = GROK.speed;
      warn(battle, e, "grok_dash", { x: e.x + dir.x * length, y: e.y + dir.y * length }, GROK.aim, events);
      break;
    }
    case "aim":
      setAction(e, "dash", GROK.dash);
      events.push({ type: "boss_dashed", id: e.id, enemyId: "grok_elite" });
      break;
    case "dash":
      setAction(e, "rest", GROK.rest);
      break;
    case "rest":
      setAction(e, "move", GROK.chase);
  }
}

function stepTwins(battle: Battle, twins: EnemyState[], events: GameEvent[]) {
  const { player } = battle.state;
  const [a, b] = twins;
  if (a && b) {
    // 两只都在视野框内才开始换位，否则停在最后 1 tick
    if (a.swapCooldownTicks > 1 || (inSight(player, a) && inSight(player, b))) a.swapCooldownTicks--;
    b.swapCooldownTicks = a.swapCooldownTicks;
    if (a.swapCooldownTicks <= 0) {
      for (const [e, other] of [[a, b], [b, a]] as const) {
        const dir = direction(e, other);
        setAction(e, "aim", SWAP.aim);
        e.dirX = dir.x;
        e.dirY = dir.y;
        e.dashSpeed = dist(a, b) / SWAP.dash / DT;
        e.swapCooldownTicks = SWAP.interval;
      }
      warn(battle, a, "gemini_swap", b, SWAP.aim, events);
      return;
    }
  }
  for (const e of twins) {
    if (e.action === "aim" && !b) setAction(e, "move", 0);
    if (e.action === "aim") {
      if (--e.actionTicks > 0) continue;
      setAction(e, "dash", SWAP.dash);
      events.push({ type: "boss_dashed", id: e.id, enemyId: "gemini_twin" });
      continue;
    }
    if (e.action === "dash") {
      dash(e);
      if (--e.actionTicks <= 0) setAction(e, "move", 0);
      continue;
    }
    const d = dist(e, player);
    const dir = direction(e, player);
    walk(e, d < 240 ? { x: -dir.x, y: -dir.y } : d > 320 ? dir : { x: dir.y, y: -dir.x }, bossSpeed(e, player));
    clampToArena(e);
    if (battle.mode === "stress" || !readyToFire(e, player)) continue;
    e.shotCooldownTicks = STAR_TICKS;
    const aim = Math.atan2(player.y - e.y, player.x - e.x);
    for (let i = -2; i <= 2; i++) addShot(battle, "enemy_star", e, aim + i * Math.PI / 12);
    events.push({ type: "enemy_fired", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y });
  }
}

export function stepEnemies(battle: Battle, events: GameEvent[]) {
  const { state } = battle;
  const { player } = state;
  state.telegraphs = state.telegraphs.filter((t) => --t.ticksLeft > 0);
  for (const e of state.enemies) {
    e.prevX = e.x;
    e.prevY = e.y;
    if (e.enemyId === "grok_elite") stepGrok(battle, e, events);
    if (isBoss(e.enemyId)) continue;
    if (dist(e, player) > 1) walk(e, direction(e, player), ENEMIES[e.enemyId].speed);
    if (e.enemyId !== "ad_turret" || battle.mode === "stress" || !readyToFire(e, player)) continue;
    e.shotCooldownTicks = ORB_TICKS;
    addShot(battle, "enemy_orb", e, Math.atan2(player.y - e.y, player.x - e.x));
    events.push({ type: "enemy_fired", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y });
  }
  stepTwins(battle, state.enemies.filter((e) => e.enemyId === "gemini_twin"), events);
  pushApart(state);
}

/** 杂兵互相挤开；Boss 不会被挤动，两只双子也互不推开 */
function pushApart({ enemies }: GameState) {
  enemies.forEach((a, i) => {
    for (const b of enemies.slice(i + 1)) {
      const overlap = a.radius + b.radius - dist(a, b);
      const aBoss = isBoss(a.enemyId);
      const bBoss = isBoss(b.enemyId);
      if (overlap <= 0 || (aBoss && bBoss)) continue;
      const dir = direction(a, b);
      const share = aBoss || bBoss ? overlap : overlap / 2;
      if (!aBoss) {
        a.x -= dir.x * share;
        a.y -= dir.y * share;
      }
      if (!bBoss) {
        b.x += dir.x * share;
        b.y += dir.y * share;
      }
    }
  });
}
