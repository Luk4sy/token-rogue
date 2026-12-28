import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import type { GameEvent, RenderFrame } from "../contract/types";
import { markFor } from "./bossScene";
import type { Camera } from "./camera";

const CYAN = 0x22d3ee,
  LIGHT = 0x67e8f9,
  GOLD = 0xfbbf24;
const TAU = 2 * Math.PI,
  TOP = -TAU / 4;
type Pulse = Extract<GameEvent, { type: `node_${string}` }>;

function arc(g: Graphics, radius: number, fraction: number, color: number, width: number) {
  if (fraction > 0)
    g.moveTo(0, -radius)
      .arc(0, 0, radius, TOP, TOP + fraction * TAU)
      .stroke({ width, color, cap: "round" });
}

export class NodeFx {
  readonly ground = new Graphics();
  readonly aura = new Graphics();
  readonly edge = new Container();
  private readonly dial = new Graphics();
  private readonly arrow: Sprite | Graphics;
  private runId = -1;
  private pulse: Pulse | null = null;
  private age = 0;

  constructor(texture: Texture | null) {
    const arrow = texture ? new Sprite(texture) : new Graphics().poly([7, 0, -5, 5, -2, 0, -5, -5]).fill(0xffffff);
    if (arrow instanceof Sprite) {
      arrow.anchor.set(0.5);
      arrow.setSize(14, 10);
    }
    arrow.tint = LIGHT;
    this.arrow = arrow;
    this.edge.addChild(this.dial, arrow);
  }

  update({ state, events, deltaMs }: RenderFrame, camera: Camera, x: number, y: number) {
    const { dataNode: node, player } = state;
    if (state.runId !== this.runId) this.pulse = null;
    this.runId = state.runId;
    if (state.phase !== "paused") this.age += Math.min(50, Math.max(0, deltaMs));
    for (const ev of events) {
      switch (ev.type) {
        case "run_started":
        case "wave_started":
          this.pulse = null;
          break;
        case "node_warned":
        case "node_spawned":
        case "node_left":
        case "node_progress":
        case "node_captured":
        case "node_expired":
          this.pulse = ev;
          this.age = 0;
      }
    }

    const g = this.ground.clear();
    this.edge.visible = false;
    if (node) {
      const { x, y, radius: r, progress, ttlTicks, ttlTotal } = node;
      const warn = node.state === "warning";
      const inside = !warn && node.playerInside;
      const color = inside ? LIGHT : CYAN;
      const blink = 0.55 + 0.35 * Math.cos(ttlTicks * 0.22);
      g.circle(x, y, r).fill({ color, alpha: inside ? 0.12 : 0.08 });
      const step = TAU / Math.max(12, Math.round((r * TAU) / 19));
      for (let i = 0; i < TAU - 0.001; i += step)
        g.moveTo(x + r * Math.cos(i), y + r * Math.sin(i)).arc(x, y, r, i, i + step * 0.58);
      g.stroke({ width: 3, color, alpha: warn || node.decaying ? blink : 0.7 });
      if (!warn && progress > 0)
        g.moveTo(x, y - r)
          .arc(x, y, r, TOP, TOP + TAU * progress)
          .stroke({ width: 3, color: LIGHT });
      const size = warn ? 9 + (14 * ttlTicks) / Math.max(1, ttlTotal) : 9;
      g.poly([x, y - size, x + size, y, x, y + size, x - size, y]).stroke({ width: 2, color, alpha: warn ? blink : 0.8 });
      const mark = markFor(camera, x, y, [0, 0, 0, 0]);
      if (mark) {
        this.edge.visible = true;
        this.edge.position.set(mark.x, mark.y);
        this.arrow.rotation = mark.angle;
        this.dial
          .clear()
          .circle(0, 0, 18)
          .fill({ color: 0x082139, alpha: 0.84 })
          .stroke({ width: 2, color: CYAN, alpha: 0.4 })
          .poly([0, -12, 12, 0, 0, 12, -12, 0])
          .stroke({ width: 2, color: CYAN });
        arc(this.dial, 18, progress, LIGHT, 3);
      }
    }
    const p = this.pulse;
    if (p) {
      const capture = p.type === "node_captured";
      const t = this.age / (capture ? 650 : 350);
      if (t >= 1) this.pulse = null;
      else {
        const r = "radius" in p ? p.radius : node?.id === p.nodeId ? node.radius : 48;
        const inward = p.type === "node_expired" || p.type === "node_left";
        const start = p.type === "node_progress" ? p.milestone / 100 : 0.2;
        const scale = capture ? 1 + 0.45 * t : inward ? 1 - t : start + (1 - start) * t;
        g.circle(p.x, p.y, r * scale).stroke({
          width: capture ? 6 : 2,
          color: capture && t > 0.2 ? GOLD : LIGHT,
          alpha: 1 - t,
        });
        if (capture) g.circle(p.x, p.y, r * (0.6 + t * 0.65)).stroke({ width: 3, color: GOLD, alpha: 1 - t });
      }
    }
    const ticks = player.overclockTicks ?? 0;
    this.aura.clear().position.set(x, y - 15);
    this.aura.visible = ticks > 0;
    if (ticks > 0) {
      this.aura.circle(0, 0, 50).stroke({ color: LIGHT, width: 5, alpha: 0.23 });
      arc(this.aura, 50, ticks / Math.max(ticks, player.overclockTotal ?? ticks), GOLD, 2);
      for (let i = 0; i < 4; i++) {
        const a = ticks * 0.035 + (i * TAU) / 4;
        this.aura.circle(50 * Math.cos(a), 50 * Math.sin(a), 3).fill(LIGHT);
      }
    }
  }
}
