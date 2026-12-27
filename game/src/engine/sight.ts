import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  SIGHT_HEIGHT,
  SIGHT_WIDTH,
  WALKABLE,
  type Rect,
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
