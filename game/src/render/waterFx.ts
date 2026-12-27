import type { RenderFrame } from "../contract/types";
import { bodyEdge } from "./launch";
import type { PartAtlas } from "./partAtlas";
import { Pieces } from "./pieces";
import { bossImpact } from "./visualModel";
import type { Shots } from "./shots";

export const MAX_WATER = 256;
/** 一帧里最多画几簇暴击水刺。 */
const MAX_CRITS = 8;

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
    let crits = 0;
    for (const e of events.slice(start + 1)) {
      if (e.type === "weapon_fired" && (e.weaponId === "whale_gun" || e.weaponId === "boom_whale"))
        this.jet(Math.atan2(e.targetY - e.y, e.targetX - e.x), e.tier);
      if (e.type !== "enemy_hit") continue;
      const radius = state.enemies.find((m) => m.id === e.id)?.radius ?? 15;
      const front = bossImpact(e, radius, bodyX, bodyY);
      if (e.crit && crits++ < MAX_CRITS) this.spikes(front?.x ?? e.x, front?.y ?? e.y, Math.atan2(e.y - bodyY, e.x - bodyX), e.id);
      if (e.weaponId !== "whale_gun" && e.weaponId !== "boom_whale") continue;
      const boom = e.weaponId === "boom_whale";
      const shot = this.shots.striker(boom ? "boomerang" : "whale", e.x, e.y);
      const angle = shot ? shot.heading : Math.atan2(e.y - bodyY, e.x - bodyX);
      const depth = 0.55 * radius;
      const x = front?.x ?? e.x - Math.cos(angle) * depth,
        y = front?.y ?? e.y - Math.sin(angle) * depth;
      if (boom) this.ring(x, y, angle, 0.72 + 0.07 * e.tier, e.id);
      else this.slap(x, y, angle, 0.95 + 0.12 * e.tier);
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

  /** 大肥鱼拍中：一圈水环荡开。去程、回程各命中一次，就各有一圈。 */
  ring(x: number, y: number, angle: number, size: number, seed: number) {
    this.add("ring", { x, y, angle: seed * 2.4, spin: 1.6, from: 0.4 * size, to: 1.1 * size, life: 250, fade: 0.35 });
    for (const side of [-1, 1]) {
      const a = angle + side * 1.5;
      this.add("bubble", {
        x, y, vx: Math.cos(a) * 210, vy: Math.sin(a) * 210, gravity: 200, from: 0.8 * size, to: 0.2, life: 260, fade: 0.6,
      });
    }
  }

  /** 暴击：三根水刺从击中处向外扎开，中间一颗金星。 */
  spikes(x: number, y: number, angle: number, seed: number) {
    const turn = ((seed * 0.61803399) % 1) * 0.5 - 0.25;
    for (let i = 0; i < 3; i++) {
      const a = angle + turn + (i - 1) * 0.62;
      const cos = Math.cos(a),
        sin = Math.sin(a);
      this.add(`spike_${i + 1}`, {
        x: x + cos * 9, y: y + sin * 9, vx: cos * 190, vy: sin * 190, drag: 9, angle: a, from: 0.6, to: 1.5, life: 230, fade: 0.55,
      });
    }
    this.add("star", { x, y: y - 6, angle: turn, spin: 3, from: 0.6, to: 1.7, life: 200, fade: 0.5 });
  }
}
