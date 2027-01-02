import { distance } from "./obstacle";
import { inside, zoneAt } from "./arena";
import {
  WALKABLE,
  type ArenaMapDef,
  type DataNodeRulesDef,
} from "../contract/types";
import { scatter } from "./scatter";
import { goldAmount } from "./combat";
import { dist } from "./movement";
import { random, ticks, type Frame } from "./state";

function position(
  s: Frame["s"],
  r: DataNodeRulesDef,
  clearance: number,
  map?: ArenaMapDef,
) {
  const z = map
    ? {
        minX: WALKABLE.minX + map.nodeInset,
        maxX: WALKABLE.maxX - map.nodeInset,
        minY: WALKABLE.minY + map.nodeInset,
        maxY: WALKABLE.maxY - map.nodeInset,
      }
    : r.safeZone;
  if (map) {
    const zone = zoneAt(s.player, map);
    const candidates = map.pois.filter((q) => {
      const d = dist(s.player, q);
      return (
        inside(q, z) &&
        zoneAt(q, map) !== zone &&
        d >= map.poiMinDist &&
        d <= map.poiMaxDist &&
        !s.obstacles?.some((w) => distance(w, q) < clearance)
      );
    });
    if (candidates.length) {
      const { x, y } =
        candidates[Math.floor(random(s.rng, "spawn") * candidates.length)]!;
      return { x, y };
    }
  }
  let best: { x: number; y: number } | undefined,
    score = Infinity;
  // 即使首点合格也消费全部采样，后续刷怪不依赖玩家走位。
  for (let i = 0; i < r.spawnCandidates; i++) {
    const point = {
      x: z.minX + random(s.rng, "spawn") * (z.maxX - z.minX),
      y: z.minY + random(s.rng, "spawn") * (z.maxY - z.minY),
    };
    if (s.obstacles?.some((w) => distance(w, point) < clearance)) continue;
    const d = dist(point, s.player);
    const cost =
      d >= r.spawnDistMin && d <= r.spawnDistMax
        ? -1
        : Math.abs(d - r.spawnDistIdeal);
    if (cost < score) {
      best = point;
      score = cost;
    }
  }
  return best;
}

export function advanceNode({ s, c, events }: Frame, retry = false) {
  const w = s.wave,
    wave = c.waves[w.wave - 1]?.dataNode,
    r = c.rules.dataNode,
    p = s.player;
  if (!r || !wave) return;
  const n = s.dataNode;
  if (!n) {
    if (!retry && w.ticksTotal - w.ticksLeft !== ticks(wave.warnAtSec)) return;
    const pos = position(
      s,
      r,
      c.enemies.gpt_boss.wall.nodeClearance,
      c.arenaMap,
    );
    if (!pos) return w;
    const id = s.nextEntityId++,
      ttl = ticks(r.warningSec);
    s.dataNode = {
      id,
      ...pos,
      radius: r.radius,
      state: "warning",
      progress: 0,
      progressTicks: 0,
      progressTotal: ticks(r.captureSec),
      playerInside: dist(pos, p) <= r.radius,
      graceTotal: ticks(r.graceSec),
      graceTicks: 0,
      decaying: false,
      ttlTicks: ttl,
      ttlTotal: ttl,
    };
    events.push({
      type: "node_warned",
      nodeId: id,
      ...pos,
      radius: r.radius,
      warningSec: r.warningSec,
    });
    return;
  }
  const at = { nodeId: n.id, x: n.x, y: n.y },
    wasInside = n.playerInside;
  n.playerInside = dist(p, n) <= n.radius;
  n.ttlTicks--;
  if (n.state === "warning") {
    if (n.ttlTicks === 0) {
      n.state = "active";
      n.ttlTicks = n.ttlTotal = ticks(r.activeSec);
      if (n.playerInside) n.graceTicks = n.graceTotal;
      events.push({
        type: "node_spawned",
        ...at,
        radius: n.radius,
        activeSec: r.activeSec,
      });
    }
    return;
  }
  const before = n.progress;
  if (n.playerInside) {
    n.graceTicks = n.graceTotal;
    n.progressTicks = Math.min(n.progressTotal, n.progressTicks + 1);
  } else {
    if (wasInside && before > 0)
      events.push({ type: "node_left", ...at, progress: before });
    if (n.graceTicks > 0) n.graceTicks--;
    else n.progressTicks = Math.max(0, n.progressTicks - r.decayRate);
  }
  n.decaying = !n.playerInside && !n.graceTicks && n.progressTicks > 0;
  n.progress = n.progressTicks / n.progressTotal;
  for (const milestone of [25, 50, 75] as const)
    if (before < milestone / 100 && n.progress >= milestone / 100)
      events.push({
        type: "node_progress",
        ...at,
        progress: n.progress,
        milestone,
      });
  if (n.progress === 1) {
    const gold = goldAmount(s, wave.baseGold, 1),
      xp = Math.round(s.xpNeed * r.xpRatioOfNeed),
      heal = Math.min(
        p.stats.maxHp - p.hp,
        Math.floor(p.stats.maxHp * r.healRatioOfMaxHp),
      );
    scatter(s, n, "gold", gold, r.goldPieces);
    scatter(s, n, "xp", xp, r.xpPieces);
    p.hp += heal;
    p.overclockTicks = p.overclockTotal = ticks(r.overclockSec);
    s.stats.nodesCaptured = (s.stats.nodesCaptured ?? 0) + 1;
    events.push({
      type: "node_captured",
      ...at,
      radius: n.radius,
      gold,
      xp,
      heal,
      overclockSec: r.overclockSec,
    });
    s.dataNode = null;
  } else if (!n.ttlTicks) {
    events.push({ type: "node_expired", ...at });
    s.dataNode = null;
  }
}
