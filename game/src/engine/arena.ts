import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type ArenaMapDef,
  type GameState,
  type MapPoint,
  type MapZoneId,
  type MinimapView,
  type Rect,
} from "../contract/types";
import { isBoss } from "./boss";

export function inside({ x, y }: MapPoint, b: Rect) {
  return x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
}

export function zoneAt(p: MapPoint, map: ArenaMapDef): MapZoneId {
  if (inside(p, map.hub)) return "hub";
  const west = p.x < ARENA_WIDTH / 2;
  return p.y < ARENA_HEIGHT / 2 ? (west ? "nw" : "ne") : west ? "sw" : "se";
}

export function minimap(s: GameState, map: ArenaMapDef): MinimapView {
  const { player: p, dataNode: n } = s;
  const bosses: MinimapView["bosses"] = [];
  for (const { id, enemyId, bossIndex, hp, x, y } of s.enemies)
    if (hp > 0 && isBoss(enemyId))
      bosses.push({ id, enemyId, bossIndex, x, y });
  return {
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    hub: { ...map.hub },
    player: { x: p.x, y: p.y },
    zone: zoneAt(p, map),
    bosses,
    node: n ? { id: n.id, state: n.state, x: n.x, y: n.y } : null,
    drops: (s.combatDrops ?? []).map(({ id, kind, x, y }) => ({
      id,
      kind,
      x,
      y,
    })),
  };
}

// 回收仅释放容量，不经过击杀、掉落和刷怪计时路径。
export function recycle(s: GameState, map: ArenaMapDef) {
  let kept = 0;
  for (const e of s.enemies) {
    if (!isBoss(e.enemyId)) {
      const dx = e.x - s.player.x,
        dy = e.y - s.player.y;
      e.farTicks =
        dx * dx + dy * dy > map.recycleDistance ** 2
          ? (e.farTicks ?? 0) + 1
          : 0;
      if (e.farTicks >= map.recycleTicks) continue;
    }
    s.enemies[kept++] = e;
  }
  s.enemies.length = kept;
}
