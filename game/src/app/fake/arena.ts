import type { ArenaMapDef, GameState, MapPoint, MapZoneId, MinimapView } from "../../contract/types";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../contract/types";

// 仅供开发场景。正式地图由玩法表提供，避免 app 反向依赖 engine。
export const previewMap: ArenaMapDef = {
  hub: { minX: 1100, maxX: 1900, minY: 650, maxY: 1250 },
  nodeInset: 180, poiMinDist: 420, poiMaxDist: 850,
  spawnLead: 100, recycleDistance: 1100, recycleTicks: 180,
  pois: [
    { id: "hub", name: "中央主算力池", x: 1500, y: 950 },
    { id: "nw", name: "西北冷却水池", x: 850, y: 500 },
    { id: "ne", name: "东北机柜长廊", x: 2150, y: 500 },
    { id: "sw", name: "西南主控终端", x: 850, y: 1400 },
    { id: "se", name: "东南排水泵房", x: 2150, y: 1400 },
    { id: "north", name: "北中继", x: 1500, y: 350 },
    { id: "south", name: "南中继", x: 1500, y: 1550 },
    { id: "west", name: "西中继", x: 700, y: 950 },
    { id: "east", name: "东中继", x: 2300, y: 950 },
  ],
};

export function zoneAt({ x, y }: MapPoint): MapZoneId {
  const b = previewMap.hub;
  if (x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY) return "hub";
  const west = x < ARENA_WIDTH / 2;
  return y < ARENA_HEIGHT / 2 ? (west ? "nw" : "ne") : (west ? "sw" : "se");
}

export function minimap({ player, enemies, dataNode, combatDrops }: GameState): MinimapView {
  const bosses: MinimapView["bosses"] = [];
  for (const { id, enemyId, bossIndex, x, y, hp } of enemies) {
    if (hp > 0 && (enemyId === "gpt_boss" || enemyId === "grok_elite" || enemyId === "gemini_twin"))
      bosses.push({ id, enemyId, bossIndex, x, y });
  }
  return {
    width: ARENA_WIDTH, height: ARENA_HEIGHT, hub: { ...previewMap.hub },
    zone: zoneAt(player), player: { x: player.x, y: player.y }, bosses,
    node: dataNode ? { id: dataNode.id, x: dataNode.x, y: dataNode.y, state: dataNode.state } : null,
    drops: (combatDrops ?? []).map(({ id, kind, x, y }) => ({ id, kind, x, y })),
  };
}

export const moveSpeed = (p: GameState["player"]) => 220 * (1 + p.stats.moveSpeedPct / 100);
export const pursuitSpeed = (distance: number, p: GameState["player"], normal: number) =>
  distance > 480 ? Math.max(240, moveSpeed(p) * 1.15) : normal;
