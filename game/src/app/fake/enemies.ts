/** 杂兵与 Boss 的行为。节奏照 Spec 5.5，字段的用法照契约第 4 节。 */
import type { BossPhase, EnemyId, EnemyState, GameEvent, GameState, TelegraphState } from "../../contract/types";
import { TICKS_PER_SECOND } from "../../contract/types";
import type { Battle } from "./battle";
import { pursuitSpeed } from "./arena";
import { ENEMIES } from "./catalog";
import { body, clampToArena, direction, dist, DT, inSight, type Point, reach } from "./geometry";
import { chaseDirection } from "./walls";
import { stepGpt } from "./gpt";
import { addShot } from "./projectiles";

const ORB_TICKS = 156;
const STAR_TICKS = 264;
const GROK = {
  chase: 132, aim: 51, chainAim: 39, dash: 25, rest: 42, enrageRest: 54,
  speed: 600, enrageRatio: 0.55, enrageSpeedMul: 1.1,
  slamAim: 48, slamRadius: 135, slamDamage: 18,
  waveInterval: 96, waveSpeed: 240, waveDamage: 15,
};
const SWAP = { interval: 390, aim: 54, godAim: 57, dash: 21, mineFuse: 30 };
const METEOR = { atGodTicks: 240, warnTicks: 57, radius: 68, damage: 16 };
const PURPLE_RING = { interval: 96, count: 6, stepRad: (30 * Math.PI) / 180, speed: 210 };
/** 视野框外开火倒计时停在 0.3 秒 */
const HOLD_TICKS = 18;
/** Boss 掉队时加速靠近 */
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
    enemy.wallCycleCount = 0;
  }
  if (enemyId === "grok_elite") {
    enemy.grokEnraged = false;
    enemy.dashChainLeft = 0;
    enemy.dashCount = 0;
    enemy.waveShotTicks = 0;
  }
  if (enemyId === "gemini_twin") {
    enemy.ringRotationStep = 0;
    enemy.meteorTriggered = false;
  }
  state.enemies.push(enemy);
  state.stats.spawnedByEnemy[enemyId]++;
  return enemy;
}

export function updateGrokEnrage(e: EnemyState, events: GameEvent[]) {
  if (e.enemyId !== "grok_elite" || e.grokEnraged || e.hp <= 0 || e.hp > e.maxHp * GROK.enrageRatio) return;
  e.grokEnraged = true;
  e.waveShotTicks = 0;
  if (e.bossSkill === "grok_dash") e.dashChainLeft = 1;
  events.push({ type: "grok_enraged", id: e.id, x: e.x, y: e.y });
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

const bossSpeed = (e: EnemyState, player: GameState["player"], mul = 1) =>
  pursuitSpeed(dist(e, player), player, ENEMIES[e.enemyId].speed * mul);
/** 走一格开火倒计时，返回 true 表示这一 tick 开火；视野框外最低停在 0.3 秒，已低于它也退回来 */
function readyToFire(e: EnemyState, player: Point): boolean {
  if (e.shotCooldownTicks <= HOLD_TICKS && !inSight(player, e)) {
    e.shotCooldownTicks = HOLD_TICKS;
    return false;
  }
  return --e.shotCooldownTicks <= 0;
}

function startGrokDashAim(battle: Battle, e: EnemyState, ticks: number, skill: "grok_dash" | "grok_dash2", events: GameEvent[]) {
  const { player } = battle.state;
  const dir = direction(e, player);
  const length = reach(e, dir, GROK.dash * GROK.speed * DT);
  setAction(e, "aim", ticks);
  e.bossSkill = skill;
  e.dirX = dir.x;
  e.dirY = dir.y;
  e.dashSpeed = GROK.speed;
  warn(battle, e, "grok_dash", { x: e.x + dir.x * length, y: e.y + dir.y * length }, ticks, events);
  if (skill === "grok_dash2") events.push({ type: "boss_skill_warned", enemyId: "grok_elite",
    ownerId: e.id, skill, x: e.x, y: e.y, ticksTotal: ticks, telegraphIds: [battle.state.telegraphs.at(-1)!.id] });
}

function stepGrok(battle: Battle, e: EnemyState, events: GameEvent[]) {
  const { state } = battle;
  const { player } = state;
  updateGrokEnrage(e, events);
  if (e.action === "move" && dist(e, player) > 1) {
    const speed = bossSpeed(e, player, e.grokEnraged ? GROK.enrageSpeedMul : 1);
    walk(e, direction(e, player), speed);
  }
  if (e.action === "move" && e.grokEnraged && inSight(player, e)) {
    e.waveShotTicks = (e.waveShotTicks ?? 0) + 1;
    if (e.waveShotTicks === GROK.waveInterval - GROK.slamAim) {
      e.bossSkill = "grok_wave";
      events.push({ type: "boss_skill_warned", enemyId: "grok_elite", ownerId: e.id, skill: "grok_wave",
        x: e.x, y: e.y, ticksTotal: GROK.slamAim });
    }
    if (e.waveShotTicks === GROK.waveInterval) {
      e.bossSkill = null;
      const aim = Math.atan2(player.y - e.y, player.x - e.x);
      const step = (25 * Math.PI) / 180;
      for (let i = -1; i <= 1; i++) {
        const shot = addShot(battle, "enemy_orb", e, aim + i * step, 1, GROK.waveSpeed);
        Object.assign(shot, { sourceEnemy: "grok_elite", radius: 12, damage: GROK.waveDamage });
      }
      events.push({ type: "boss_skill_triggered", enemyId: "grok_elite", ownerId: e.id, skill: "grok_wave", x: e.x, y: e.y, count: 3 });
    }
  }
  if (e.action === "dash") dash(e);
  // 视野框外不开始瞄准，停在最后 1 tick 继续追
  if (e.action === "move" && e.actionTicks <= 1 && !inSight(player, e)) return;
  if (--e.actionTicks > 0) return;
  switch (e.action) {
    case "move":
      e.dashChainLeft = e.grokEnraged ? 1 : 0;
      startGrokDashAim(battle, e, GROK.aim, "grok_dash", events);
      break;
    case "aim":
      if ((e.bossSkill === "grok_slam" || e.bossSkill === "grok_dash2") && !inSight(player, e)) {
        setAction(e, "rest", e.grokEnraged ? GROK.enrageRest : GROK.rest);
        e.bossSkill = null;
        break;
      }
      if (e.bossSkill === "grok_slam") {
        const count = e.grokEnraged ? 8 : 6;
        for (let i = 0; i < count; i++) {
          const angle = (Math.PI * 2 * i) / count;
          const shot = addShot(battle, "enemy_orb", e, angle, 1, 195);
          Object.assign(shot, { sourceEnemy: "grok_elite", radius: 8, damage: 12 });
        }
        if (dist(player, e) <= GROK.slamRadius + player.radius) {
          battle.pendingHazardHits.push({ id: state.nextEntityId++, from: { x: e.x, y: e.y }, enemyId: "grok_elite", damage: GROK.slamDamage });
        }
        events.push({
          type: "boss_skill_triggered", enemyId: "grok_elite", ownerId: e.id, skill: "grok_slam",
          x: e.x, y: e.y, radius: GROK.slamRadius, count,
        });
        setAction(e, "rest", e.grokEnraged ? GROK.enrageRest : GROK.rest);
        e.bossSkill = null;
      } else {
        if (e.bossSkill === "grok_dash2") events.push({ type: "boss_skill_triggered", enemyId: "grok_elite",
          ownerId: e.id, skill: "grok_dash2", x: e.x, y: e.y });
        setAction(e, "dash", GROK.dash);
        events.push({ type: "boss_dashed", id: e.id, enemyId: "grok_elite" });
      }
      break;
    case "dash":
      e.dashCount = (e.dashCount ?? 0) + 1;
      if (!inSight(player, e)) {
        e.dashChainLeft = 0;
        e.bossSkill = null;
        setAction(e, "rest", e.grokEnraged ? GROK.enrageRest : GROK.rest);
      } else if ((e.dashChainLeft ?? 0) > 0) {
        e.dashChainLeft = e.dashChainLeft! - 1;
        startGrokDashAim(battle, e, GROK.chainAim, "grok_dash2", events);
      } else if (e.grokEnraged || e.dashCount % 2 === 0) {
        const id = state.nextEntityId++;
        setAction(e, "aim", GROK.slamAim);
        e.bossSkill = "grok_slam";
        state.telegraphs.push({
          id, ownerId: e.id, kind: "grok_slam", shape: "circle",
          x1: e.x, y1: e.y, x2: e.x, y2: e.y, width: GROK.slamRadius * 2,
          ticksLeft: GROK.slamAim, ticksTotal: GROK.slamAim,
        });
        events.push({
          type: "boss_skill_warned", enemyId: "grok_elite", ownerId: e.id, skill: "grok_slam",
          x: e.x, y: e.y, ticksTotal: GROK.slamAim, radius: GROK.slamRadius, telegraphIds: [id],
        });
      } else {
        setAction(e, "rest", GROK.rest);
        e.bossSkill = null;
      }
      break;
    case "rest":
      e.waveShotTicks = 0;
      setAction(e, "move", GROK.chase);
      e.bossSkill = null;
  }
}

function startTwinSwap(battle: Battle, a: EnemyState, b: EnemyState, events: GameEvent[], godTether = false) {
  const aimTicks = godTether ? SWAP.godAim : SWAP.aim;
  for (const [e, other] of [[a, b], [b, a]] as const) {
    const dir = direction(e, other);
    setAction(e, "aim", aimTicks);
    e.bossSkill = "twin_swap";
    e.dirX = dir.x;
    e.dirY = dir.y;
    e.dashSpeed = dist(a, b) / SWAP.dash / DT;
    e.swapCooldownTicks = SWAP.interval;
  }
  warn(battle, a, "gemini_swap", b, aimTicks, events);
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
    for (const e of twins) e.meteorTriggered = false;
    if (nextPhase !== "burnout") {
      const interval = nextPhase === "god" ? GEMINI_PHASE.godStarTicks : STAR_TICKS;
      const [next, other] = [...twins].sort((a, b) => a.shotCooldownTicks - b.shotCooldownTicks);
      next!.shotCooldownTicks = Math.min(next!.shotCooldownTicks, other ? interval / 2 : interval);
      if (other) other.shotCooldownTicks = next!.shotCooldownTicks + interval / 2;
    } else {
      for (const e of twins) {
        if (e.action === "aim") setAction(e, "move", 0);
        e.bossSkill = null;
      }
      battle.state.telegraphs = battle.state.telegraphs.filter((t) => t.kind !== "gemini_swap" && t.kind !== "twin_meteor");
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

function spawnStarMines(battle: Battle, a: EnemyState, b: EnemyState) {
  const { state } = battle;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const normalX = -dy / len;
  const normalY = dx / len;
  for (const frac of [0.2, 0.4, 0.6, 0.8]) {
    const pos = { x: a.x + dx * frac, y: a.y + dy * frac };
    clampToArena(pos);
    (state.starMines ??= []).push({
      id: state.nextEntityId++,
      ownerId: a.id,
      x: pos.x,
      y: pos.y,
      normalX,
      normalY,
      radius: 12,
      ticksLeft: SWAP.mineFuse,
      ticksTotal: SWAP.mineFuse,
    });
  }
}

function stepTwins(battle: Battle, twins: EnemyState[], events: GameEvent[], firstNewId: number) {
  if (twins.length === 0) return;
  const { state } = battle;
  const { player } = state;
  const [a, b] = twins;
  if (!a || a.id >= firstNewId) return;
  const { phase, ticksLeft } = stepTwinPhase(battle, twins, events);
  if (phase === "god" && !a.meteorTriggered && ticksLeft <= GEMINI_PHASE.god - METEOR.atGodTicks && inSight(player, a)) {
    for (const e of twins) {
      e.meteorTriggered = true;
      e.bossSkill = "twin_meteor";
    }
    const pts = [
      { x: player.x, y: player.y },
      { x: player.x + player.facingX * 95, y: player.y + player.facingY * 95 },
      { x: player.x - player.facingY * 85, y: player.y + player.facingX * 85 },
    ];
    const telegraphIds: number[] = [];
    for (const pt of pts) {
      clampToArena(pt);
      const id = state.nextEntityId++;
      telegraphIds.push(id);
      state.telegraphs.push({
        id, ownerId: a.id, kind: "twin_meteor", shape: "circle",
        x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, width: METEOR.radius * 2,
        ticksLeft: METEOR.warnTicks, ticksTotal: METEOR.warnTicks,
      });
    }
    events.push({
      type: "boss_skill_warned", enemyId: "gemini_twin", ownerId: a.id, skill: "twin_meteor",
      x: player.x, y: player.y, ticksTotal: METEOR.warnTicks, radius: METEOR.radius, telegraphIds,
    });
  }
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
      startTwinSwap(battle, a, b, events, phase === "god");
      return;
    }
  }
  let spawnedMinesThisTick = false;
  for (const e of twins) {
    if (e.action === "aim" && !b) {
      setAction(e, "move", 0);
      e.bossSkill = null;
    }
    if (e.action === "aim") {
      if (--e.actionTicks > 0) continue;
      if (phase === "god" && b && !spawnedMinesThisTick) {
        spawnedMinesThisTick = true;
        spawnStarMines(battle, a, b);
      }
      setAction(e, "dash", SWAP.dash);
      events.push({ type: "boss_dashed", id: e.id, enemyId: "gemini_twin" });
    } else if (e.action === "dash" && --e.actionTicks === 0) {
      setAction(e, "move", 0);
      e.bossSkill = null;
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
    if (isGod && twins.length === 2 && e.bossIndex === 1) {
      e.shotCooldownTicks = PURPLE_RING.interval;
      const step = e.ringRotationStep ?? 0;
      e.ringRotationStep = step + 1;
      const base = step * PURPLE_RING.stepRad;
      for (let i = 0; i < PURPLE_RING.count; i++) {
        addShot(battle, "enemy_star", e, base + (Math.PI * 2 * i) / PURPLE_RING.count, 1, PURPLE_RING.speed);
      }
      events.push({ type: "enemy_fired", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y });
      continue;
    }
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
  let landed = 0;
  state.telegraphs = state.telegraphs.filter((t) => {
    if (t.kind === "gpt_wall" || t.kind === "gpt_audit_beam") {
      t.ticksLeft--;
      return true;
    }
    if (--t.ticksLeft > 0) return true;
    if (t.kind === "twin_meteor") {
      const radius = t.width / 2;
      if (++landed === 3) {
        for (const twin of state.enemies) if (twin.bossSkill === "twin_meteor") twin.bossSkill = null;
        events.push({
          type: "boss_skill_triggered", enemyId: "gemini_twin", ownerId: t.ownerId,
          skill: "twin_meteor", x: t.x1, y: t.y1, radius, count: landed,
        });
      }
      if (dist(player, { x: t.x1, y: t.y1 }) <= radius + player.radius) {
        battle.pendingHazardHits.push({ id: state.nextEntityId++, from: { x: t.x1, y: t.y1 }, enemyId: "gemini_twin", damage: METEOR.damage });
      }
    }
    return false;
  });
  for (const e of state.enemies) {
    e.prevX = e.x;
    e.prevY = e.y;
    if ((e.immuneNotifyCooldownTicks ?? 0) > 0) e.immuneNotifyCooldownTicks = e.immuneNotifyCooldownTicks! - 1;
    if (e.enemyId === "gpt_boss" && e.id < firstNewId) stepGpt(battle, e, events);
    if (e.enemyId === "grok_elite") stepGrok(battle, e, events);
    if (isBoss(e.enemyId)) continue;
    const speed = ENEMIES[e.enemyId].speed;
    if (dist(e, player) > 1) walk(e, chaseDirection(e, player, state.obstacles, speed * DT), speed);
  }
  stepTwins(battle, state.enemies.filter((e) => e.enemyId === "gemini_twin"), events, firstNewId);
  pushApart(state);
}

/** 挤压、墙修正和拾取击退均已完成。只按最终位置推进一次冷却。 */
export function stepTurretFire(battle: Battle, events: GameEvent[]) {
  const { enemies, player } = battle.state;
  for (const e of enemies) {
    if (e.enemyId !== "ad_turret" || !readyToFire(e, player)) continue;
    e.shotCooldownTicks = ORB_TICKS;
    addShot(battle, "enemy_orb", e, Math.atan2(player.y - e.y, player.x - e.x));
    events.push({ type: "enemy_fired", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y });
  }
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
