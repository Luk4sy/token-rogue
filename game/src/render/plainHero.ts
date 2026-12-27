import { Container, Graphics } from "pixi.js";
import type { RenderFrame } from "../contract/types";
import { HeroMotion } from "./heroMotion";
import type { HeroRig } from "./heroRig";
import { hurtFlash } from "./hurtFlash";

/** 画面需要主角提供的部分，正式骨骼和简单图形都满足。 */
export type Hero = Pick<HeroRig, "view" | "motion" | "brow" | "bodyActive" | "update" | "destroy"> & {
  running: { palmX: number; palmY: number };
};

function draw(white: boolean) {
  const ink = (color: number) => (white ? 0xffffff : color);
  const g = new Graphics();
  g.poly([14, 6, 34, -8, 30, 8, 38, 16, 16, 18]).fill(ink(0x4a4f9c));
  g.roundRect(-9, 18, 7, 16, 3).fill(ink(0xf4f5ff));
  g.roundRect(3, 18, 7, 16, 3).fill(ink(0xf4f5ff));
  g.poly([-9, -4, 9, -4, 20, 22, -20, 22]).fill(ink(0x2b2f63)).stroke({ color: 0xf0faff, width: 1.5 });
  g.poly([-7, 2, 5, 2, 10, 20, -13, 20]).fill(ink(0xf4f5ff));
  g.circle(0, -24, 23).fill(ink(0x5a5fc0)).stroke({ color: 0xf0faff, width: 1.5 });
  g.ellipse(-5, -18, 15, 13).fill(ink(0xffe9e1));
  g.roundRect(-16, -47, 32, 8, 4).fill(ink(0xf4f5ff));
  g.circle(-12, -18, 3).fill(0x1d2a6b);
  g.circle(1, -18, 3).fill(0x1d2a6b);
  return g;
}

/** 主角图集缺失时的替身。动作判断沿用同一套 HeroMotion，只有外形从简。 */
export class PlainHero implements Hero {
  readonly view = new Container();
  readonly motion = new HeroMotion();
  readonly running = { palmX: 0, palmY: 0 };
  private readonly body = new Container();
  private readonly white = draw(true);

  constructor() {
    this.body.addChild(draw(false), this.white);
    this.view.addChild(this.body);
  }

  get bodyActive() {
    return this.motion.pose === "run" || this.motion.pose === "idle";
  }

  get brow() {
    return { x: this.view.x - 8 * this.motion.look, y: this.view.y - 38 };
  }

  update(frame: RenderFrame, x: number, y: number) {
    const m = this.motion;
    m.update(frame, x, y);
    this.view.position.set(x, y);
    this.white.alpha = hurtFlash(frame);
    const step = Math.abs(Math.sin(m.stride * Math.PI * 2)) * m.run;
    const cheer = m.pose === "celebrate" || m.pose === "victory" ? Math.abs(Math.sin(m.age * 0.008)) : 0;
    this.body.position.set(0, -4 * step - 12 * cheer + (m.pose === "death" ? 14 : 0));
    this.body.scale.set(m.flip, 1 + 0.02 * Math.sin(m.clock * 0.0028));
    this.body.rotation =
      m.pose === "death" ? 1.35 * m.flip : m.pose === "dash" ? -1.1 * m.flip : -0.12 * m.ahead(m.lean) * m.flip + 0.25 * m.hurt.value * m.knock;
    this.running.palmX = -20 * m.flip;
    this.running.palmY = 4;
  }

  destroy() {}
}
