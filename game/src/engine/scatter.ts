import type { GameState, PickupState } from "../contract/types";
import { random } from "./state";
type Point = { x: number; y: number };
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export function scatter(
  s: GameState,
  e: Point & { radius: number },
  kind: PickupState["kind"],
  total: number,
  pieces: number,
) {
  function add(kind: PickupState["kind"], value: number) {
    if (!value) return;
    if (s.pickups.length >= 200) {
      const nearest = s.pickups
        .filter((q) => q.kind === kind)
        .sort((a, b) => dist(a, e) - dist(b, e))[0];
      if (nearest) {
        nearest.value += value;
        return;
      }
    }
    const angle = random(s.rng, "combat") * 2 * Math.PI;
    const x = e.x + Math.cos(angle) * e.radius,
      y = e.y + Math.sin(angle) * e.radius;
    s.pickups.push({
      id: s.nextEntityId++,
      x,
      y,
      prevX: x,
      prevY: y,
      radius: 0,
      kind,
      value,
      attracted: false,
    });
  }
  for (let i = 0; i < pieces; i++)
    add(kind, Math.floor(total / pieces) + (i < total % pieces ? 1 : 0));
}
