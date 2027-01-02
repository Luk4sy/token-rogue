import { AlphaFilter, Container, type Sprite } from "pixi.js";
import type { RenderFrame } from "../contract/types";
import type { PartAtlas } from "./partAtlas";

export const SPIRIT_MS = 600;
export const SPIRIT_GAP_MS = 4000;
const PEAK = 0.3;

/** 大鲸影：红阶水炮开火时从身后游出。整条鲸先合成再一起变淡，加色画在怪和预警下面。 */
export class Spirit {
  readonly view = new Container();
  private readonly whale = new Container();
  private readonly fade: AlphaFilter;
  private readonly fluke: Sprite;
  private readonly stock: Sprite;
  private readonly pectoral: Sprite;
  private readonly bend: { x: number; y: number };
  private age = SPIRIT_MS;
  private wait = 0;
  private angle = 0;
  private x = 0;
  private y = 0;
  /** Boss 预警亮起时提前收掉。 */
  private dim = 1;
  private runId = -1;

  constructor(atlas: PartAtlas) {
    const [fluke, stock, body, pectoral] = atlas.pose("spirit").map(({ part, x, y }) => {
      const s = atlas.sprite(part);
      s.position.set(x, y);
      return s;
    }) as [Sprite, Sprite, Sprite, Sprite];
    this.fluke = fluke;
    this.stock = stock;
    this.pectoral = pectoral;
    this.bend = atlas.joint("stock", "fluke");
    this.whale.addChild(fluke, stock, body, pectoral);
    this.view.addChild(this.whale);
    this.fade = new AlphaFilter({ alpha: 0, resolution: "inherit", antialias: "inherit" });
    this.fade.blendMode = "add";
    this.view.filters = [this.fade];
    this.view.visible = false;
  }

  get opacity() {
    return this.view.visible ? this.fade.alpha : 0;
  }

  /** 间隔没到、上一条还在，或 Boss 预警亮着，都不出。 */
  call(x: number, y: number, angle: number, warned: boolean) {
    if (warned || this.wait > 0) return false;
    [this.x, this.y, this.angle] = [x, y, angle];
    this.age = 0;
    this.dim = 1;
    this.wait = SPIRIT_GAP_MS;
    return true;
  }

  update({ state, events, deltaMs }: RenderFrame, x: number, y: number) {
    let start = events.length - 1;
    while (start >= 0 && events[start]!.type !== "run_started") start--;
    if (state.runId !== this.runId || start >= 0) {
      this.age = SPIRIT_MS;
      this.wait = 0;
      this.runId = state.runId;
    }
    const dt = state.phase === "paused" ? 0 : Math.min(50, Math.max(0, deltaMs));
    this.wait = Math.max(0, this.wait - dt);
    this.age = Math.min(SPIRIT_MS, this.age + dt);
    const warned = state.telegraphs.length > 0;
    if (warned) this.dim = Math.max(0, this.dim - dt / 80);
    for (let i = start + 1; i < events.length; i++) {
      const e = events[i]!;
      if (e.type === "weapon_fired" && !e.volley && e.weaponId === "whale_gun" && e.tier === 4)
        this.call(x, y, Math.atan2(e.targetY - e.y, e.targetX - e.x), warned);
    }
    this.draw();
  }

  private draw() {
    this.view.visible = this.age < SPIRIT_MS && this.dim > 0;
    if (!this.view.visible) return;
    const q = this.age / SPIRIT_MS,
      cos = Math.cos(this.angle),
      sin = Math.sin(this.angle);
    // 从身后起步，先快后慢，往前游出一个身位多。
    const swim = -70 + 235 * (1 - (1 - q) ** 1.7);
    this.whale.position.set(this.x + cos * swim, this.y + sin * swim);
    this.whale.rotation = this.angle;
    this.whale.scale.set(0.92 + 0.08 * q, (cos < 0 ? -1 : 1) * (0.92 + 0.08 * q));
    const beat = this.age * 0.0125;
    this.stock.rotation = 0.13 * Math.sin(beat);
    const c = Math.cos(this.stock.rotation),
      s = Math.sin(this.stock.rotation);
    this.fluke.position.set(
      this.stock.x + this.bend.x * c - this.bend.y * s,
      this.stock.y + this.bend.x * s + this.bend.y * c,
    );
    this.fluke.rotation = this.stock.rotation + 0.32 * Math.sin(beat - 0.9);
    this.pectoral.rotation = 0.3 * Math.sin(beat - 1.6);
    this.fade.alpha = PEAK * this.dim * Math.min(1, q / 0.18) * Math.min(1, (1 - q) / 0.45);
  }

  destroy() {
    this.fade.destroy();
  }
}
