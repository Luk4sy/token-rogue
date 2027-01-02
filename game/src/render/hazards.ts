import { Container, Graphics } from "pixi.js";
import type { DeepReadonly, RenderFrame, TelegraphState } from "../contract/types";
import type { PartAtlas } from "./partAtlas";
import { Blade } from "./ray";

const TAU = Math.PI * 2,
  red = 0xff3456,
  hot = 0xff602b;

function line(g: Graphics, x: number, y: number, ex: number, ey: number, width: number, color: number, alpha: number) {
  g.moveTo(x, y).lineTo(ex, ey).stroke({ width, color, alpha, cap: "round" });
}

/** 圆、扇面贴地，危险边界与实体光束压在角色上、判定点和敌弹下。 */
export class Hazards {
  readonly floor = new Graphics();
  readonly edge = new Graphics();
  readonly cores = new Container();
  private blades: Blade[] = [];
  constructor(private art: PartAtlas | null) {}

  private target(t: DeepReadonly<TelegraphState>, progress: number) {
    const { x1: x, y1: y, width } = t,
      r = width / 2;
    const meteor = t.kind === "twin_meteor";
    this.floor.circle(x, y, r).fill({ color: red, alpha: 0.1 + 0.14 * progress });
    this.floor.circle(x, y, r * (1 - progress)).stroke({ width: 2, color: 0xffaa73, alpha: 0.9 });
    this.edge
      .circle(x, y, r)
      .stroke({ color: 0x2a081d, width: 5, alpha: 0.75 })
      .circle(x, y, r)
      .stroke({ color: red, width: 3 });
    for (let i = 0; i < (meteor ? 4 : 8); i++) {
      const a = (i * TAU) / (meteor ? 4 : 8) + (meteor ? Math.PI / 4 : 0);
      const dx = Math.cos(a),
        dy = Math.sin(a);
      line(this.edge, x + r * dx, y + r * dy, x + (r - 9) * dx, y + (r - 9) * dy, 3, 0xffbf94, 0.95);
    }
    if (meteor) {
      // 下落的星芒只作落点提示，避免画成有白芯的实弹。
      const sy = y - 44 * (1 - progress);
      this.edge
        .poly([x, sy - 12, x + 3, sy - 3, x + 10, sy, x + 3, sy + 3, x, sy + 12, x - 3, sy + 3, x - 10, sy, x - 3, sy - 3])
        .stroke({ color: 0xff8baf, width: 2 });
    }
  }

  private sector(t: DeepReadonly<TelegraphState>, progress: number) {
    const { x1: x, y1: y, x2, y2, width, sweepAngleRad: sweep = 0 } = t;
    const a = Math.atan2(y2 - y, x2 - x),
      r = Math.hypot(x2 - x, y2 - y);
    if (sweep && r) {
      this.floor
        .moveTo(x, y)
        .lineTo(x2, y2)
        .arc(x, y, r, a, a + sweep, sweep < 0)
        .closePath()
        .fill({ color: hot, alpha: 0.09 });
      this.edge
        .moveTo(x2, y2)
        .arc(x, y, r, a, a + sweep, sweep < 0)
        .lineTo(x, y)
        .stroke({ color: hot, width: 1.5, alpha: 0.65 });
      // 箭头沿带符号弧线移动，起始线始终固定。
      for (let i = 0; i < 4; i++) {
        const theta = a + sweep * ((i + progress) / 4),
          c = Math.cos(theta),
          s = Math.sin(theta);
        const ax = x + (r - 13) * c,
          ay = y + (r - 13) * s,
          step = 9 * Math.sign(sweep);
        this.edge
          .moveTo(ax - 5 * c, ay - 5 * s)
          .lineTo(ax - s * step, ay + c * step)
          .lineTo(ax + 5 * c, ay + 5 * s)
          .stroke({ color: 0xff9b69, width: 2.5 });
      }
    }
    line(this.floor, x, y, x2, y2, width, red, 0.2 + 0.18 * progress);
    line(this.edge, x, y, x2, y2, 2.5, hot, 1);
    this.edge.circle(x2, y2, width / 2).stroke({ color: hot, width: 2 });
  }

  update(state: RenderFrame["state"]) {
    this.floor.clear();
    const g = this.edge.clear();
    for (const t of state.telegraphs) {
      const p = 1 - t.ticksLeft / Math.max(1, t.ticksTotal);
      if (t.shape === "circle" || t.kind === "grok_slam" || t.kind === "twin_meteor") this.target(t, p);
      else if (t.kind === "gpt_audit_beam") this.sector(t, p);
    }
    for (const m of state.starMines ?? []) {
      const { x, y, radius: r, normalX: nx, normalY: ny } = m;
      const p = 1 - m.ticksLeft / Math.max(1, m.ticksTotal);
      g.circle(x, y, r).fill(0x300e31).stroke({ color: red, width: 2 });
      if (p > 0)
        g.moveTo(x, y - r)
          .arc(x, y, r, -TAU / 4, TAU * (p - 0.25))
          .stroke({ color: 0xffdb9a, width: 3 });
      const k = r * (0.52 + 0.23 * Math.cos(m.ticksLeft * 0.62));
      g.poly([x, y - k, x + 2, y - 2, x + k, y, x + 2, y + 2, x, y + k, x - 2, y + 2, x - k, y, x - 2, y - 2]).fill(
        0xff76bd,
      );
      for (const sign of [-1, 1]) {
        const d = sign * (r + 5 + p * 6),
          ax = x + nx * d,
          ay = y + ny * d;
        g.moveTo(ax - ny * 5, ay + nx * 5)
          .lineTo(ax + nx * sign * 7, ay + ny * sign * 7)
          .lineTo(ax + ny * 5, ay - nx * 5)
          .stroke({ color: red, width: 3 });
      }
    }
    let used = 0;
    for (const b of state.beams ?? []) {
      const { x, y, width, length, angle } = b,
        ex = x + Math.cos(angle) * length,
        ey = y + Math.sin(angle) * length;
      line(g, x, y, ex, ey, width, 0x3b0b21, 0.96);
      line(g, x, y, ex, ey, width * 0.88, 0xff351b, 0.94);
      line(g, x, y, ex, ey, width * 0.56, 0xff941f, 1);
      if (!this.art) {
        line(g, x, y, ex, ey, width * 0.23, 0xfff3cb, 1);
        continue;
      }
      let blade = this.blades[used++];
      if (!blade) {
        blade = new Blade(this.art);
        this.blades.push(blade);
        this.cores.addChild(...blade.parts);
      }
      blade.lay(0, length, (width * 0.38) / (this.art.textures.blade!.height / 4));
      for (const part of blade.parts) {
        const d = part.x;
        part.position.set(x + d * Math.cos(angle), y + d * Math.sin(angle));
        part.rotation = angle;
        part.tint = 0xffebbc;
        part.visible = true;
      }
    }
    for (; used < this.blades.length; used++) for (const s of this.blades[used]!.parts) s.visible = false;
  }
}
