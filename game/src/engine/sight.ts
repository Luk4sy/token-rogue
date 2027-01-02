import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  SIGHT_HEIGHT,
  SIGHT_WIDTH,
  WALKABLE,
  type Rect,
  type PlayerState,
} from "../contract/types";

type Point = { x: number; y: number };

export function sightBox(p: Point): Rect {
  const minX = Math.max(
    0,
    Math.min(p.x - SIGHT_WIDTH / 2, ARENA_WIDTH - SIGHT_WIDTH),
  );
  const minY = Math.max(
    0,
    Math.min(p.y - SIGHT_HEIGHT / 2, ARENA_HEIGHT - SIGHT_HEIGHT),
  );
  return { minX, minY, maxX: minX + SIGHT_WIDTH, maxY: minY + SIGHT_HEIGHT };
}
export function inSight(player: Point, e: Point) {
  const box = sightBox(player);
  return (
    e.x >= box.minX && e.x <= box.maxX && e.y >= box.minY && e.y <= box.maxY
  );
}

export function spawnBox(player: Point): Rect {
  const box = sightBox(player);
  return {
    minX: Math.max(WALKABLE.minX, box.minX),
    minY: Math.max(WALKABLE.minY, box.minY),
    maxX: Math.min(WALKABLE.maxX, box.maxX),
    maxY: Math.min(WALKABLE.maxY, box.maxY),
  };
}

// 仅随机刷怪裁掉后沿，护卫阵型与开火视野不跟随朝向。
export function randomSpawnBox(p: PlayerState, lead = 0): Rect {
  const box = spawnBox(p);
  if (p.moving && lead) {
    const dx = 2 * lead * (p.dashTicks ? p.dashDirX : p.facingX);
    const dy = 2 * lead * (p.dashTicks ? p.dashDirY : p.facingY);
    box.minX += Math.max(0, dx);
    box.maxX += Math.min(0, dx);
    box.minY += Math.max(0, dy);
    box.maxY += Math.min(0, dy);
  }
  return box;
}
