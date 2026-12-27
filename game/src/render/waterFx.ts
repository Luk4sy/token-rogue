import type { RenderFrame } from "../contract/types";
import { bodyEdge } from "./launch";
import type { PartAtlas } from "./partAtlas";
import { Pieces } from "./pieces";
import type { Shots } from "./shots";

export const MAX_WATER = 256;

/** 主角武器的一次性水花：出手水柱、命中拍水。 */
export class WaterFx extends Pieces {
  private runId = -1;

  constructor(
    atlas: PartAtlas,
    private readonly shots: Shots,
  ) {
    super(atlas, MAX_WATER);
  }

  play({ state, events, deltaMs }: RenderFrame, bodyX: number, bodyY: number) {
    let start = events.length - 1;
    while (start >= 0 && events[start]!.type !== "run_started") start--;
    if (state.runId !== this.runId || start >= 0) {
      this.reset();
      this.runId = state.runId;
    }
    this.base.x = bodyX;
    this.base.y = bodyY;
    this.update(state.phase === "paused" ? 0 : Math.min(50, Math.max(0, deltaMs)));
    for (const e of events.slice(start + 1)) {
      if (e.type === "weapon_fired" && e.weaponId === "whale_gun") this.jet(Math.atan2(e.targetY - e.y, e.targetX - e.x), e.tier);
      if (e.type !== "enemy_hit") continue;
      if (e.weaponId === "whale_gun") {
        const shot = this.shots.striker("whale", e.x, e.y);
        const angle = shot ? shot.heading : Math.atan2(e.y - bodyY, e.x - bodyX);
        const depth = 0.55 * (state.enemies.find((m) => m.id === e.id)?.radius ?? 15);
        this.slap(e.x - Math.cos(angle) * depth, e.y - Math.sin(angle) * depth, angle, 0.95 + 0.12 * e.tier);
      }
    }
  }

  /** 掌心喷出的一小股水，贴着身体边缘，跟着人走。 */
  jet(angle: number, tier: number) {
    const cos = Math.cos(angle),
      sin = Math.sin(angle),
      at = bodyEdge(angle) - 6;
    const size = 0.8 + 0.08 * tier;
    this.add("jet", {
      x: cos * at, y: sin * at, angle, from: 0.35 * size, to: size, stretch: cos < 0 ? -1 : 1, life: 170, fade: 0.5, pinned: true,
    });
    for (const side of [-1, 1]) {
      const a = angle + side * 0.75;
      this.add("bubble", {
        x: cos * (at + 8), y: sin * (at + 8), vx: Math.cos(a) * 130, vy: Math.sin(a) * 130, from: 0.5, to: 0.2, life: 190, pinned: true,
      });
    }
  }

  /** 迎面拍出的一片水：两股向后翻开，几滴飞出去。 */
  slap(x: number, y: number, angle: number, size: number) {
    const back = angle + Math.PI;
    for (const side of [-1, 1]) {
      this.add("impact", {
        x, y, angle: back + side * 0.55, stretch: -side, from: 0.45 * size, to: 1.05 * size, life: 210, fade: 0.45,
      });
      const a = back + side * 1.1;
      this.add("bubble", {
        x, y, vx: Math.cos(a) * 170, vy: Math.sin(a) * 170, gravity: 240, from: 0.55 * size, to: 0.2, life: 240, fade: 0.6,
      });
    }
  }
}
