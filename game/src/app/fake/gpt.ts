import type { EnemyState, GameEvent, GameState } from "../../contract/types";
import type { Battle } from "./battle";
import { clampToArena, direction, dist, DT, inSight } from "./geometry";
import { addShot } from "./projectiles";
import { canPlace, landWalls, type Segment } from "./walls";

function warn(state: GameState, e: EnemyState, events: GameEvent[]) {
  const p = state.player, formation = e.wallFormation ?? "shield";
  const shield = formation === "shield";
  const center = shield ? e : p;
  const dir = shield ? direction(e, p) : { x: p.facingX, y: p.facingY };
  const count = e.gptPhase === 2 ? 3 : 2;
  const ticksTotal = e.gptPhase === 2 ? 51 : 60;
  const occupied: Segment[] = [...state.obstacles ?? []];
  const telegraphIds: number[] = [];
  for (let i = 0; i < count; i++) {
    const offset = i === 2 ? -1 : i;
    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = Math.atan2(dir.y, dir.x) + attempt * Math.PI / 4;
      const dx = Math.cos(angle), dy = Math.sin(angle);
      const forward = shield ? 90 - Math.abs(offset) * 30 : 150 + (i % 2) * 48;
      const x = center.x + dx * forward - dy * offset * 272;
      const y = center.y + dy * forward + dx * offset * 272;
      const tilt = angle + (shield ? offset * 0.24 : 0);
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
  e.action = "aim";
  e.actionTicks = ticksTotal;
  e.wallFormation = formation;
  if (telegraphIds.length) events.push({ type: "gpt_wall_warned", ownerId: e.id, formation, telegraphIds, ticksTotal });
}

export function updateGptPhase(e: EnemyState, events: GameEvent[]) {
  if (e.gptPhase !== 1 || e.hp <= 0 || e.hp * 2 > e.maxHp) return;
  e.gptPhase = 2;
  events.push({ type: "gpt_phase_changed", id: e.id, from: 1, to: 2, x: e.x, y: e.y });
}

export function stepGpt(battle: Battle, e: EnemyState, events: GameEvent[]) {
  const { state } = battle;
  const p = state.player, dir = direction(e, p), d = dist(e, p);
  updateGptPhase(e, events);
  const rage = e.gptPhase === 2;
  if (e.action === "aim") {
    if (--e.actionTicks === 0) {
      landWalls(state, e.id, rage ? 6 : 5, events);
      e.wallFormation = e.wallFormation === "shield" ? "intercept" : "shield";
      e.action = "rest";
      e.actionTicks = 72;
    }
    return;
  }
  const speed = e.action === "rest" ? -100 / 1.2 : d > 420 ? 200 : d > 380 ? 76 : d < 280 ? -76 : 0;
  e.x += dir.x * speed * DT;
  e.y += dir.y * speed * DT;
  clampToArena(e);
  if (e.action === "rest") {
    if (--e.actionTicks === 0) { e.action = "move"; e.actionTicks = 192; }
    return;
  }
  if (inSight(p, e) && --e.shotCooldownTicks <= 0) {
    const aim = Math.atan2(dir.y, dir.x);
    const n = rage ? 2 : 1;
    for (let i = -n; i <= n; i++) {
      const origin = rage ? e : { x: e.x - dir.y * 20 * i, y: e.y + dir.x * 20 * i };
      const shot = addShot(battle, "enemy_orb", origin, aim + (rage ? i * 14 * Math.PI / 180 : 0), 1, rage ? 220 : 205);
      Object.assign(shot, { sourceEnemy: "gpt_boss", radius: 8, damage: rage ? 15 : 14 });
    }
    events.push({ type: "enemy_fired", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y });
    e.shotCooldownTicks = 108;
  }
  if (--e.actionTicks === 0) warn(state, e, events);
}
