/** 杂兵与 Boss 的行为。节奏照 Spec 5.5，字段的用法照契约第 4 节。 */
import type { BossPhase, EnemyId, EnemyState, GameEvent, GameState, TelegraphState } from "../../contract/types";
import { TICKS_PER_SECOND } from "../../contract/types";
import type { Battle } from "./battle";
import { ENEMIES } from "./catalog";
import { body, clampToArena, direction, dist, DT, inSight, type Point, reach } from "./geometry";
import { chaseDirection } from "./walls";
import { stepGpt } from "./gpt";
import { addShot } from "./projectiles";

const ORB_TICKS = 156;
const STAR_TICKS = 264;
const GROK = { chase: 132, aim: 51, dash: 25, rest: 42, speed: 600 };
const SWAP = { interval: 390, aim: 54, dash: 21 };
/** 视野框外开火倒计时停在 0.3 秒 */
const HOLD_TICKS = 18;
/** Boss 掉队时加速靠近 */
const CATCH_UP = { distance: 420, speed: 200 };
/** Gemini 三态循环常量（设计案 3.2） */
export const GEMINI_PHASE = {
  firstNormal: Math.round(4.0 * TICKS_PER_SECOND),
  normal: Math.round(3.0 * TICKS_PER_SECOND),
  chargeWarn: Math.round(1.0 * TICKS_PER_SECOND),
  god: Math.round(6.0 * TICKS_PER_SECOND),
  godForcedSwapAt: Math.round(2.5 * TICKS_PER_SECOND),
  godStarTicks: Math.round(3.0 * TICKS_PER_SECOND),
  godStarSpeed: 230,
  godStarSpreadRad: (14 * Math.PI) / 180,
  burnout: Math.round(5.5 * TICKS_PER_SECOND),
  burnoutDamageMul: 1.5,
  burnoutSpeedMul: 0.35,
  immuneCooldown: Math.round(TICKS_PER_SECOND / 3),
} as const;

export const isBoss = (id: EnemyId) => id === "grok_elite" || id === "gemini_twin" || id === "gpt_boss";

export function addEnemy(battle: Battle, enemyId: EnemyId, p: Point): EnemyState {
  const { state } = battle;
  const { radius, hp: baseHp } = ENEMIES[enemyId];
  const boss = isBoss(enemyId);
  const hp = boss ? baseHp : baseHp * battle.hpMul;
  const bossIndex = boss ? state.wave.bossesSpawned++ : 0;
  const siblingTwin = enemyId === "gemini_twin"
    ? state.enemies.find((e) => e.enemyId === "gemini_twin")
    : undefined;
  const isTwinCycle = enemyId === "gemini_twin" && battle.geminiCycle;
  const bossPhase: BossPhase = siblingTwin?.bossPhase ?? "normal";
  const bossPhaseTicks = isTwinCycle ? (siblingTwin?.bossPhaseTicks ?? GEMINI_PHASE.firstNormal) : 0;
  const bossPhaseTotal = isTwinCycle ? (siblingTwin?.bossPhaseTotal ?? GEMINI_PHASE.firstNormal) : 0;
  const invulnerable = siblingTwin?.invulnerable ?? false;
  const damageTakenMul = siblingTwin?.damageTakenMul ?? 1;
  const phaseCharging = siblingTwin?.phaseCharging ?? false;
  const enemy: EnemyState = {
    ...body(state, p, radius), enemyId, hp, maxHp: hp, bossIndex, action: "move",
    actionTicks: enemyId === "grok_elite" ? GROK.chase : 0,
    shotCooldownTicks: enemyId === "ad_turret" ? ORB_TICKS / 2
      : enemyId === "gemini_twin" ? STAR_TICKS / 2 * (bossIndex + 1) : 0,
    dirX: 0, dirY: 0, dashSpeed: 0,
    swapCooldownTicks: enemyId === "gemini_twin" ? SWAP.interval : 0,
    bossPhase,
    bossPhaseTicks,
    bossPhaseTotal,
    invulnerable,
    damageTakenMul,
    phaseCharging,
    immuneNotifyCooldownTicks: 0,
  };
  if (enemyId === "gpt_boss") {
    enemy.gptPhase = 1;
    enemy.actionTicks = 192;
    enemy.shotCooldownTicks = 108;
    enemy.wallFormation = "shield";
  }
  state.enemies.push(enemy);
  state.stats.spawnedByEnemy[enemyId]++;
  return enemy;
}

/** 主人已死，或换位时少了一只，预警线立即消失 */
export function cleanTelegraphs(state: GameState) {
  const alive = new Set(state.enemies.map((e) => e.id));
  const twins = state.enemies.filter((e) => e.enemyId === "gemini_twin").length;
  state.telegraphs = state.telegraphs.filter((t) =>
    alive.has(t.ownerId) && (t.kind !== "gemini_swap" || twins === 2));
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

function startTwinSwap(battle: Battle, a: EnemyState, b: EnemyState, events: GameEvent[]) {
  for (const [e, other] of [[a, b], [b, a]] as const) {
    const dir = direction(e, other);
    setAction(e, "aim", SWAP.aim);
    e.dirX = dir.x;
    e.dirY = dir.y;
    e.dashSpeed = dist(a, b) / SWAP.dash / DT;
    e.swapCooldownTicks = SWAP.interval;
  }
  warn(battle, a, "gemini_swap", b, SWAP.aim, events);
}

function stepTwinPhase(battle: Battle, twins: EnemyState[], events: GameEvent[]): { phase: BossPhase; ticksLeft: number } {
  const first = twins[0]!;
  if (!battle.geminiCycle || battle.mode === "stress") {
    return { phase: first.bossPhase ?? "normal", ticksLeft: first.bossPhaseTicks ?? 0 };
  }
  const prevPhase: BossPhase = first.bossPhase ?? "normal";
  let nextPhase: BossPhase = prevPhase;
  let ticksLeft = (first.bossPhaseTicks ?? GEMINI_PHASE.firstNormal) - 1;
  let nextTotal = first.bossPhaseTotal ?? GEMINI_PHASE.firstNormal;
  let switched = false;

  if (ticksLeft <= 0) {
    if (prevPhase === "normal") {
      nextPhase = "god";
      ticksLeft = GEMINI_PHASE.god;
      nextTotal = GEMINI_PHASE.god;
      switched = true;
    } else if (prevPhase === "god") {
      if (twins.some((e) => e.action === "dash" && e.actionTicks > 1)) {
        // 换位冲刺尚未走完，等冲完再切 burnout
        ticksLeft = 0;
      } else {
        nextPhase = "burnout";
        ticksLeft = GEMINI_PHASE.burnout;
        nextTotal = GEMINI_PHASE.burnout;
        switched = true;
      }
    } else {
      nextPhase = "normal";
      ticksLeft = GEMINI_PHASE.normal;
      nextTotal = GEMINI_PHASE.normal;
      switched = true;
    }
  }

  const invulnerable = nextPhase === "god";
  const damageTakenMul = nextPhase === "god" ? 0 : nextPhase === "burnout" ? GEMINI_PHASE.burnoutDamageMul : 1;
  const phaseCharging = nextPhase === "normal" && ticksLeft <= GEMINI_PHASE.chargeWarn;

  for (const e of twins) {
    e.bossPhase = nextPhase;
    e.bossPhaseTicks = ticksLeft;
    e.bossPhaseTotal = nextTotal;
    e.invulnerable = invulnerable;
    e.damageTakenMul = damageTakenMul;
    e.phaseCharging = phaseCharging;
  }

  if (switched) {
    if (nextPhase !== "burnout") {
      const interval = nextPhase === "god" ? GEMINI_PHASE.godStarTicks : STAR_TICKS;
      const [next, other] = [...twins].sort((a, b) => a.shotCooldownTicks - b.shotCooldownTicks);
      next!.shotCooldownTicks = Math.min(next!.shotCooldownTicks, other ? interval / 2 : interval);
      if (other) other.shotCooldownTicks = next!.shotCooldownTicks + interval / 2;
    } else {
      for (const e of twins) {
        if (e.action === "aim") setAction(e, "move", 0);
      }
      battle.state.telegraphs = battle.state.telegraphs.filter((t) => t.kind !== "gemini_swap");
    }
    events.push({
      type: "boss_phase_changed",
      enemyId: "gemini_twin",
      from: prevPhase,
      to: nextPhase,
      durationSec: nextTotal / TICKS_PER_SECOND,
      damageTakenMul,
    });
  }

  return { phase: nextPhase, ticksLeft };
}

function stepTwins(battle: Battle, twins: EnemyState[], events: GameEvent[], firstNewId: number) {
  if (twins.length === 0) return;
  const { player } = battle.state;
  const [a, b] = twins;
  if (!a || a.id >= firstNewId) return;
  const { phase, ticksLeft } = stepTwinPhase(battle, twins, events);
  if (b) {
    const forcedGodSwap =
      phase === "god" &&
      ticksLeft === GEMINI_PHASE.god - GEMINI_PHASE.godForcedSwapAt;
    const ready = phase !== "burnout" &&
      a.action === "move" &&
      b.action === "move" &&
      inSight(player, a) &&
      inSight(player, b);
    // 歇菜期间换位冷却照走，不能发动时保留最后一帧。
    const left = b.id >= firstNewId ? SWAP.interval : a.swapCooldownTicks - 1;
    a.swapCooldownTicks = b.swapCooldownTicks = Math.max(1, left);
    if (ready && (forcedGodSwap || left <= 0)) {
      startTwinSwap(battle, a, b, events);
      return;
    }
  }
  for (const e of twins) {
    if (e.action === "aim" && !b) setAction(e, "move", 0);
    if (e.action === "aim") {
      if (--e.actionTicks > 0) continue;
      setAction(e, "dash", SWAP.dash);
      events.push({ type: "boss_dashed", id: e.id, enemyId: "gemini_twin" });
    } else if (e.action === "dash" && --e.actionTicks === 0) {
      setAction(e, "move", 0);
    }
    if (e.action === "dash") {
      dash(e);
      continue;
    }
    const d = dist(e, player);
    const dir = direction(e, player);
    const moveSpeed = phase === "burnout"
      ? ENEMIES.gemini_twin.speed * GEMINI_PHASE.burnoutSpeedMul
      : bossSpeed(e, player);
    walk(e, d < 240 ? { x: -dir.x, y: -dir.y } : d > 320 ? dir : { x: dir.y, y: -dir.x }, moveSpeed);
    clampToArena(e);
    if (battle.mode === "stress" || phase === "burnout" || e.id >= firstNewId || !readyToFire(e, player)) continue;
    const isGod = phase === "god";
    e.shotCooldownTicks = isGod ? GEMINI_PHASE.godStarTicks : STAR_TICKS;
    const aim = Math.atan2(player.y - e.y, player.x - e.x);
    const count = isGod && twins.length === 2 ? 7 : 5;
    const half = (count - 1) / 2;
    const spread = isGod ? GEMINI_PHASE.godStarSpreadRad : Math.PI / 12;
    const speedOverride = isGod ? GEMINI_PHASE.godStarSpeed : undefined;
    for (let i = -half; i <= half; i++) {
      addShot(battle, "enemy_star", e, aim + i * spread, 1, speedOverride);
    }
    events.push({ type: "enemy_fired", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y });
  }
}

export function stepEnemies(battle: Battle, events: GameEvent[], firstNewId: number) {
  const { state } = battle;
  const { player } = state;
  state.telegraphs = state.telegraphs.filter((t) => --t.ticksLeft > 0 || t.kind === "gpt_wall");
  for (const e of state.enemies) {
    e.prevX = e.x;
    e.prevY = e.y;
    if ((e.immuneNotifyCooldownTicks ?? 0) > 0) e.immuneNotifyCooldownTicks = e.immuneNotifyCooldownTicks! - 1;
    if (e.enemyId === "gpt_boss" && e.id < firstNewId) stepGpt(battle, e, events);
    if (e.enemyId === "grok_elite") stepGrok(battle, e, events);
    if (isBoss(e.enemyId)) continue;
    const speed = ENEMIES[e.enemyId].speed;
    if (dist(e, player) > 1) walk(e, chaseDirection(e, player, state.obstacles, speed * DT), speed);
    if (e.enemyId !== "ad_turret" || battle.mode === "stress" || !readyToFire(e, player)) continue;
    e.shotCooldownTicks = ORB_TICKS;
    addShot(battle, "enemy_orb", e, Math.atan2(player.y - e.y, player.x - e.x));
    events.push({ type: "enemy_fired", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y });
  }
  stepTwins(battle, state.enemies.filter((e) => e.enemyId === "gemini_twin"), events, firstNewId);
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
