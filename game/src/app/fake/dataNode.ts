/** 假引擎的数据节点占点（KOTH）与算力超频 Buff 模拟，按 v0.2.0 设计案第 3.1 节与契约 v3。 */
import type { GameEvent, Rect } from "../../contract/types";
import { previewMap, zoneAt } from "./arena";
import { TICKS_PER_SECOND, WALKABLE } from "../../contract/types";
import type { Battle } from "./battle";
import { wallDistance } from "./walls";
import { addPickup, clampToArena, dist, type Point } from "./geometry";

export const NODE_WARNING_TICKS = Math.round(1.5 * TICKS_PER_SECOND);
export const NODE_ACTIVE_TICKS = Math.round(22.0 * TICKS_PER_SECOND);
export const NODE_RADIUS = 115;
export const NODE_CAPTURE_TICKS = Math.round(5.0 * TICKS_PER_SECOND);
export const NODE_GRACE_TICKS = Math.round(1.0 * TICKS_PER_SECOND);
export const NODE_DECAY_PER_TICK = 0.25;
export const NODE_OVERCLOCK_TICKS = Math.round(6.0 * TICKS_PER_SECOND);
export const NODE_OVERCLOCK_DMG_PCT = 25;
export const NODE_OVERCLOCK_SPD_PCT = 25;
export const NODE_RESPAWN_TICKS = Math.round(3.0 * TICKS_PER_SECOND);

const inset = previewMap.nodeInset;
const NODE_SAFE_ZONE: Readonly<Rect> = {
  minX: WALKABLE.minX + inset, maxX: WALKABLE.maxX - inset,
  minY: WALKABLE.minY + inset, maxY: WALKABLE.maxY - inset,
};
const NODE_CANDIDATES = 12;
const NODE_DIST_MIN = 320;
const NODE_DIST_MAX = 620;
const NODE_DIST_IDEAL = 450;
const NODE_GOLD_PIECES = 8;
const NODE_XP_PIECES = 3;
const NODE_XP_RATIO = 0.25;
const NODE_HEAL_RATIO = 0.2;
const NODE_BASE_GOLD: readonly number[] = [0, 0, 25, 35, 45, 50, 55, 65, 70];
const MILESTONES = [25, 50, 75] as const;

/** 异区 POI 不可用时在安全区采样 12 个候选点：优先选距玩家 320..620px 的首个点，否则取离 450px 最近者 */
export function pickNodePoint(battle: Battle): Point | null {
  const { player } = battle.state;
  const { minX, minY, maxX, maxY } = NODE_SAFE_ZONE;
  const zone = zoneAt(player);
  const candidates = previewMap.pois.filter(p => {
    const d = dist(p, player);
    return zoneAt(p) !== zone && d >= previewMap.poiMinDist && d <= previewMap.poiMaxDist &&
      p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY &&
      !battle.state.obstacles?.some(w => wallDistance(p, w) < 160);
  });
  if (candidates.length) {
    const { x, y } = candidates[Math.floor(battle.random() * candidates.length)]!;
    return { x, y };
  }
  let fallback: Point | null = null;
  let bestDelta = Infinity;
  for (let i = 0; i < NODE_CANDIDATES; i++) {
    const candidate = {
      x: minX + battle.random() * (maxX - minX),
      y: minY + battle.random() * (maxY - minY),
    };
    if (battle.state.obstacles?.some(w => wallDistance(candidate, w) < 160)) continue;
    const d = dist(candidate, player);
    if (d >= NODE_DIST_MIN && d <= NODE_DIST_MAX) return candidate;
    const delta = Math.abs(d - NODE_DIST_IDEAL);
    if (delta < bestDelta) {
      bestDelta = delta;
      fallback = candidate;
    }
  }
  return fallback;
}

export function spawnNodeWarning(battle: Battle, events: GameEvent[], fixedPoint?: Point) {
  const { state } = battle;
  const p = fixedPoint ?? pickNodePoint(battle);
  if (!p || state.obstacles?.some(w => wallDistance(p, w) < 160)) return;
  const id = state.nextEntityId++;
  state.dataNode = {
    id,
    x: p.x,
    y: p.y,
    radius: NODE_RADIUS,
    state: "warning",
    progress: 0,
    progressTicks: 0,
    progressTotal: NODE_CAPTURE_TICKS,
    playerInside: dist(state.player, p) <= NODE_RADIUS,
    graceTicks: 0,
    graceTotal: NODE_GRACE_TICKS,
    decaying: false,
    ttlTicks: NODE_WARNING_TICKS,
    ttlTotal: NODE_WARNING_TICKS,
  };
  events.push({
    type: "node_warned",
    nodeId: id,
    x: p.x,
    y: p.y,
    radius: NODE_RADIUS,
    warningSec: NODE_WARNING_TICKS / TICKS_PER_SECOND,
  });
}

function splitDrops(total: number, pieces: number): number[] {
  if (total <= 0 || pieces <= 0) return [];
  const base = Math.floor(total / pieces);
  const rem = total % pieces;
  const out: number[] = [];
  for (let i = 0; i < pieces; i++) {
    const val = base + (i < rem ? 1 : 0);
    if (val > 0) out.push(val);
  }
  return out;
}

function captureNode(battle: Battle, events: GameEvent[]) {
  const { state, random } = battle;
  const node = state.dataNode!;
  const { player, wave } = state;

  const baseGold = NODE_BASE_GOLD[wave.wave] ?? 55;
  state.goldCarry += baseGold * 100 * (100 + player.stats.goldDropPct);
  const totalGold = Math.floor(state.goldCarry / 10000);
  state.goldCarry %= 10000;
  const totalXp = Math.round(state.xpNeed * NODE_XP_RATIO);
  const rawHeal = Math.floor(player.stats.maxHp * NODE_HEAL_RATIO);
  const actualHeal = Math.min(player.stats.maxHp - player.hp, rawHeal);
  player.hp += actualHeal;
  player.overclockTicks = NODE_OVERCLOCK_TICKS;
  player.overclockTotal = NODE_OVERCLOCK_TICKS;
  state.stats.nodesCaptured = (state.stats.nodesCaptured ?? 0) + 1;

  const scatter = (kind: "gold" | "xp", values: number[]) => {
    for (const val of values) {
      const angle = random() * Math.PI * 2;
      const r = 18 + random() * 54;
      const p = { x: node.x + Math.cos(angle) * r, y: node.y + Math.sin(angle) * r };
      clampToArena(p);
      addPickup(battle, p, kind, val);
    }
  };
  scatter("gold", splitDrops(totalGold, NODE_GOLD_PIECES));
  scatter("xp", splitDrops(totalXp, NODE_XP_PIECES));

  events.push({
    type: "node_captured",
    nodeId: node.id,
    x: node.x,
    y: node.y,
    radius: node.radius,
    gold: totalGold,
    xp: totalXp,
    heal: actualHeal,
    overclockSec: NODE_OVERCLOCK_TICKS / TICKS_PER_SECOND,
  });
  state.dataNode = null;
  if (battle.nodeLoop) battle.nodeRespawnTicks = NODE_RESPAWN_TICKS;
}

export function stepDataNode(battle: Battle, events: GameEvent[]) {
  const { state } = battle;
  const { wave, player } = state;

  // 普通模式：Wave 2 起每波刷 1 个节点（假引擎每波 15s，在第 3s 触发以便完整体验占点）
  if (battle.mode === "normal" && wave.wave >= 2 && !battle.nodeSpawnedThisWave && !state.dataNode) {
    const elapsed = wave.ticksTotal - wave.ticksLeft;
    if (elapsed >= 180) {
      spawnNodeWarning(battle, events);
      battle.nodeSpawnedThisWave = !!state.dataNode;
      return;
    }
  }

  // 预览场景（scene=koth）：占满或超时后 3 秒自动刷新下一个节点
  if (battle.nodeLoop && !state.dataNode && battle.nodeRespawnTicks > 0) {
    if (--battle.nodeRespawnTicks === 0) {
      spawnNodeWarning(battle, events);
      if (!state.dataNode) battle.nodeRespawnTicks = 1;
    }
    return;
  }

  const node = state.dataNode;
  if (!node) return;

  const inside = dist(player, node) <= node.radius;
  const wasInside = node.playerInside;
  node.playerInside = inside;
  if (node.state === "warning") {
    if (--node.ttlTicks <= 0) {
      node.state = "active";
      if (inside) node.graceTicks = node.graceTotal;
      node.ttlTicks = NODE_ACTIVE_TICKS;
      node.ttlTotal = NODE_ACTIVE_TICKS;
      events.push({
        type: "node_spawned",
        nodeId: node.id,
        x: node.x,
        y: node.y,
        radius: node.radius,
        activeSec: NODE_ACTIVE_TICKS / TICKS_PER_SECOND,
      });
    }
    return;
  }

  const prevPct = (node.progressTicks / node.progressTotal) * 100;

  if (inside) {
    node.graceTicks = node.graceTotal;
    node.decaying = false;
    node.progressTicks = Math.min(node.progressTotal, node.progressTicks + 1);
    node.progress = node.progressTicks / node.progressTotal;
    const nextPct = node.progress * 100;
    for (const milestone of MILESTONES) {
      if (prevPct < milestone && nextPct >= milestone) {
        events.push({
          type: "node_progress",
          nodeId: node.id,
          x: node.x,
          y: node.y,
          progress: node.progress,
          milestone,
        });
      }
    }
    if (node.progressTicks >= node.progressTotal) {
      captureNode(battle, events);
      return;
    }
  } else {
    if (wasInside && node.progressTicks > 0) {
      events.push({
        type: "node_left",
        nodeId: node.id,
        x: node.x,
        y: node.y,
        progress: node.progress,
      });
    }
    if (node.graceTicks > 0) {
      node.graceTicks--;
    } else if (node.progressTicks > 0) {
      node.progressTicks = Math.max(0, node.progressTicks - NODE_DECAY_PER_TICK);
      node.progress = node.progressTicks / node.progressTotal;
    }
    node.decaying = node.graceTicks === 0 && node.progressTicks > 0;
  }

  if (--node.ttlTicks <= 0) {
    events.push({ type: "node_expired", nodeId: node.id, x: node.x, y: node.y });
    state.dataNode = null;
    if (battle.nodeLoop) battle.nodeRespawnTicks = NODE_RESPAWN_TICKS;
  }
}
