import type { EnemyState, GameEvent, GameState, ObstacleState, WallFormation } from "../../contract/types";
import type { Battle } from "./battle";
import { pursuitSpeed } from "./arena";
import { ENEMIES } from "./catalog";
import { clamp, clampToArena, direction, dist, DT, inSight, walkableSight, type Point } from "./geometry";
import { addShot } from "./projectiles";
import { canPlace, landWalls, removeWall, wallDistance, type Segment } from "./walls";

const WALL_CHARGE_TICKS = 54;
const AUDIT_WARN_TICKS = 57;
const AUDIT_SWEEP_TICKS = 66;
const AUDIT_SWEEP_RAD = (70 * Math.PI) / 180;
const AUDIT_LENGTH = 520;
const AUDIT_WIDTH = 24;
const AUDIT_DAMAGE = 16;
const SUMMON_INTERVAL_TICKS = 840;

export function detonateWall(battle: Battle, wall: ObstacleState, events: GameEvent[]) {
  const { state } = battle;
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const midX = (wall.x1 + wall.x2) / 2;
  const midY = (wall.y1 + wall.y2) / 2;
  const nAngle = Math.atan2(ux, -uy);
  for (const side of [0, Math.PI]) {
    for (const offset of [-len / 4, 0, len / 4]) {
      const origin = { x: midX + ux * offset, y: midY + uy * offset };
      const shot = addShot(battle, "enemy_orb", origin, nAngle + side, 1, 195);
      Object.assign(shot, { sourceEnemy: "gpt_boss", radius: 8, damage: 14 });
    }
  }
  events.push({ type: "boss_skill_triggered", ownerId: wall.ownerId, enemyId: "gpt_boss", skill: "gpt_wall_pulse",
    x: midX, y: midY, count: 6 });
  removeWall(state, wall, "detonated", events);
}

function chargeOldestWalls(state: GameState, e: EnemyState, events: GameEvent[]) {
  const walls = state.obstacles ?? [];
  if (walls.length < 2) return;
  const want = e.gptPhase === 2 ? 2 : 1;
  let charged = 0;
  for (const w of walls) {
    if (charged >= want) break;
    if ((w.detonateTicks ?? 0) > 0) continue;
    w.detonateTicks = WALL_CHARGE_TICKS;
    w.detonateTotal = WALL_CHARGE_TICKS;
    charged++;
    events.push({
      type: "obstacle_charge_started",
      id: w.id,
      ownerId: e.id,
      x: (w.x1 + w.x2) / 2,
      y: (w.y1 + w.y2) / 2,
      ticksTotal: WALL_CHARGE_TICKS,
    });
  }
}

function summonEscorts(battle: Battle, e: EnemyState, events: GameEvent[]) {
  const { state } = battle;
  if (!inSight(state.player, e)) return;
  e.summonCooldownTicks = SUMMON_INTERVAL_TICKS;
  const life = 48;
  if (state.wave.ticksLeft <= life && battle.mode === "normal") return;
  const angle = Math.atan2(state.player.y - e.y, state.player.x - e.x);
  const { minX, maxX, minY, maxY } = walkableSight(state.player);
  const reach = 180;
  function pick(side: number, radius: number) {
    const legal = (p: Point) =>
      dist(p, state.player) >= reach &&
      state.enemies.every(m => dist(p, m) >= radius + m.radius) &&
      state.spawnMarkers.every(m => dist(p, m) >= radius + ENEMIES[m.enemyId].radius) &&
      !state.obstacles?.some(w => wallDistance(p, w) < radius + w.radius);
    const flank = (turn: number) => {
      const a = angle + side * turn * Math.PI / 4;
      return {
        x: clamp(e.x - Math.sin(a) * side * reach, minX, maxX),
        y: clamp(e.y + Math.cos(a) * side * reach, minY, maxY),
      };
    };
    for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
      const p = flank(turn);
      if (legal(p)) return p;
    }
    // 稳定排序保留同距时左上、左下、右上、右下的优先级。
    const target = flank(0);
    const corners = [minX, maxX].flatMap(x => [minY, maxY].map(y => ({ x, y })));
    return corners.sort((a, b) => dist(a, target) - dist(b, target)).find(legal);
  }
  let count = 0;
  for (const mobId of ["ad_turret", "fat_slime"] as const) {
    if (state.enemies.length + state.spawnMarkers.length >= 60) break;
    const pos = pick(mobId === "ad_turret" ? -1 : 1, ENEMIES[mobId].radius);
    if (!pos) continue;
    const id = state.nextEntityId++;
    state.spawnMarkers.push({ id, enemyId: mobId, ...pos, ticksLeft: life, ticksTotal: life, summonerId: e.id });
    events.push({ type: "spawn_warned", markerId: id, enemyId: mobId, ...pos });
    count++;
  }
  if (count > 0) {
    events.push({
      type: "boss_skill_triggered",
      enemyId: "gpt_boss",
      ownerId: e.id,
      skill: "gpt_summon",
      x: e.x,
      y: e.y,
      count,
    });
  }
}

function startAuditBeamWarn(state: GameState, e: EnemyState, events: GameEvent[]) {
  const p = state.player;
  const aim = Math.atan2(p.y - e.y, p.x - e.x);
  const sweep = (e.wallCycleCount ?? 0) % 2 ? AUDIT_SWEEP_RAD : -AUDIT_SWEEP_RAD;
  const startAngle = aim - sweep / 2;
  const id = state.nextEntityId++;
  state.telegraphs.push({
    id,
    ownerId: e.id,
    kind: "gpt_audit_beam",
    x1: e.x,
    y1: e.y,
    x2: e.x + Math.cos(startAngle) * AUDIT_LENGTH,
    y2: e.y + Math.sin(startAngle) * AUDIT_LENGTH,
    width: AUDIT_WIDTH,
    sweepAngleRad: sweep,
    ticksLeft: AUDIT_WARN_TICKS,
    ticksTotal: AUDIT_WARN_TICKS,
  });
  e.action = "aim";
  e.actionTicks = AUDIT_WARN_TICKS;
  e.bossSkill = "gpt_audit_beam";
  events.push({
    type: "boss_skill_warned",
    enemyId: "gpt_boss",
    ownerId: e.id,
    skill: "gpt_audit_beam",
    x: e.x,
    y: e.y,
    ticksTotal: AUDIT_WARN_TICKS,
    telegraphIds: [id],
  });
}

function warn(state: GameState, e: EnemyState, events: GameEvent[]) {
  const p = state.player;
  const formation: WallFormation = e.wallFormation ?? "shield";
  const shield = formation === "shield";
  const vClamp = formation === "v_clamp";
  const center = shield ? e : p;
  const dir = shield ? direction(e, p) : vClamp ? direction(p, e) : { x: p.facingX, y: p.facingY };
  const count = e.gptPhase === 2 ? 3 : 2;
  const ticksTotal = e.gptPhase === 2 ? 51 : 60;
  const occupied: Segment[] = [...(state.obstacles ?? [])];
  const telegraphIds: number[] = [];
  for (let i = 0; i < count; i++) {
    const offset = i === 2 ? -1 : i;
    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = Math.atan2(dir.y, dir.x) + (attempt % 2 ? 1 : -1) * Math.ceil(attempt / 2) * Math.PI / 4;
      const dx = Math.cos(angle), dy = Math.sin(angle);
      const forward = shield ? 90 - Math.abs(offset) * 30 : vClamp ? 150 - Math.abs(offset) * 95 : 150 + (i % 2) * 48;
      const lateral = vClamp ? offset * 269 : offset * 272;
      const x = center.x + dx * forward - dy * lateral;
      const y = center.y + dy * forward + dx * lateral;
      const tilt = angle + (vClamp ? offset * Math.PI / 4 : shield ? offset * 0.24 : 0);
      const u = -80 * Math.sin(tilt), v = 80 * Math.cos(tilt);
      const segment = { x1: x - u, y1: y - v, x2: x + u, y2: y + v };
      if (!canPlace(segment, occupied)) continue;
      const id = state.nextEntityId++;
      occupied.push(segment);
      telegraphIds.push(id);
      state.telegraphs.push({ ...segment, kind: "gpt_wall", width: 28, ownerId: e.id, id, ticksTotal, ticksLeft: ticksTotal });
      break;
    }
  }
  chargeOldestWalls(state, e, events);
  e.action = "aim";
  e.actionTicks = ticksTotal;
  e.wallFormation = formation;
  e.bossSkill = "gpt_wall";
  if (telegraphIds.length) events.push({ type: "gpt_wall_warned", ownerId: e.id, formation, telegraphIds, ticksTotal });
}

export function updateGptPhase(battle: Battle, e: EnemyState, events: GameEvent[]) {
  if (e.gptPhase !== 1 || e.hp <= 0 || e.hp * 2 > e.maxHp) return;
  e.gptPhase = 2;
  e.summonCooldownTicks = 0;
  events.push({ type: "gpt_phase_changed", id: e.id, from: 1, to: 2, x: e.x, y: e.y });
  summonEscorts(battle, e, events);
}

function nextFormation(current: WallFormation | undefined, rage: boolean): WallFormation {
  if (!rage) return current === "shield" ? "intercept" : "shield";
  if (current === "shield") return "intercept";
  if (current === "intercept") return "v_clamp";
  return "shield";
}

export function stepGpt(battle: Battle, e: EnemyState, events: GameEvent[]) {
  const { state } = battle;
  const p = state.player, dir = direction(e, p), d = dist(e, p);
  if (e.gptPhase === 2) {
    e.summonCooldownTicks = Math.max(0, (e.summonCooldownTicks ?? 0) - 1);
    if (!e.summonCooldownTicks) summonEscorts(battle, e, events);
  }
  updateGptPhase(battle, e, events);
  const rage = e.gptPhase === 2;
  if (e.action === "aim") {
    if (--e.actionTicks === 0) {
      if (e.bossSkill === "gpt_audit_beam") {
        const tele = state.telegraphs.find((t) => t.kind === "gpt_audit_beam" && t.ownerId === e.id);
        state.telegraphs = state.telegraphs.filter((t) => t !== tele);
        if (!inSight(p, e)) {
          e.action = "move";
          e.actionTicks = 192;
          e.bossSkill = null;
          return;
        }
        const startAngle = tele ? Math.atan2(tele.y2 - tele.y1, tele.x2 - tele.x1) : Math.atan2(p.y - e.y, p.x - e.x) - AUDIT_SWEEP_RAD / 2;
        const sweep = tele?.sweepAngleRad ?? AUDIT_SWEEP_RAD;
        (state.beams ??= []).push({
          id: state.nextEntityId++,
          ownerId: e.id,
          enemyId: "gpt_boss",
          kind: "gpt_audit_beam",
          x: e.x,
          y: e.y,
          angle: startAngle,
          startAngle,
          endAngle: startAngle + sweep,
          length: AUDIT_LENGTH,
          width: AUDIT_WIDTH,
          damage: AUDIT_DAMAGE,
          ticksLeft: AUDIT_SWEEP_TICKS,
          ticksTotal: AUDIT_SWEEP_TICKS,
        });
        events.push({
          type: "boss_skill_triggered",
          enemyId: "gpt_boss",
          ownerId: e.id,
          skill: "gpt_audit_beam",
          x: e.x,
          y: e.y,
        });
        e.action = "rest";
        e.actionTicks = AUDIT_SWEEP_TICKS;
        e.bossSkill = "gpt_audit_beam";
      } else {
        landWalls(state, e.id, rage ? 6 : 5, events);
        e.wallFormation = nextFormation(e.wallFormation, rage);
        e.wallCycleCount = (e.wallCycleCount ?? 0) + 1;
        e.action = "rest";
        e.actionTicks = 72;
        e.bossSkill = "gpt_wall";
      }
    }
    return;
  }
  const speed = e.action === "rest" ? (e.bossSkill === "gpt_audit_beam" ? 0 : -100 / 1.2)
    : pursuitSpeed(d, p, d > 380 ? 76 : d < 280 ? -76 : 0);
  e.x += dir.x * speed * DT;
  e.y += dir.y * speed * DT;
  clampToArena(e);
  if (e.action === "rest") {
    if (--e.actionTicks === 0) {
      const cycles = e.wallCycleCount ?? 0;
      const beamDue = e.bossSkill === "gpt_wall" && inSight(p, e) &&
        cycles > 0 && (rage || cycles % 2 === 0);
      if (beamDue) {
        startAuditBeamWarn(state, e, events);
      } else {
        e.action = "move";
        e.actionTicks = 192;
        e.bossSkill = null;
      }
    }
    return;
  }
  if (inSight(p, e) && --e.shotCooldownTicks <= 0) {
    const aim = Math.atan2(dir.y, dir.x);
    const n = rage ? 2 : 1;
    for (let i = -n; i <= n; i++) {
      const origin = rage ? e : { x: e.x - dir.y * 20 * i, y: e.y + dir.x * 20 * i };
      const shot = addShot(battle, "enemy_orb", origin, aim + (rage ? (i * 14 * Math.PI) / 180 : 0), 1, rage ? 220 : 205);
      Object.assign(shot, { sourceEnemy: "gpt_boss", radius: 8, damage: rage ? 15 : 14 });
    }
    events.push({ type: "enemy_fired", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y });
    e.shotCooldownTicks = 108;
  }
  if (e.actionTicks > 1) e.actionTicks--;
  else if (inSight(p, e)) warn(state, e, events);
}
