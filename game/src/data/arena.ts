import { WALKABLE, type ArenaMapDef } from "../contract/types";

export const arenaMap: ArenaMapDef = {
  hub: { minX: 1100, maxX: 1900, minY: 650, maxY: 1250 },
  nodeInset: 180,
  poiMinDist: 420,
  poiMaxDist: 850,
  spawnLead: 100,
  recycleDistance: 1100,
  recycleTicks: 180,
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

export const safeZone = {
  minX: WALKABLE.minX + arenaMap.nodeInset,
  maxX: WALKABLE.maxX - arenaMap.nodeInset,
  minY: WALKABLE.minY + arenaMap.nodeInset,
  maxY: WALKABLE.maxY - arenaMap.nodeInset,
};
