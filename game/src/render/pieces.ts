import { Container, type Sprite } from "pixi.js";
import type { PartAtlas } from "./partAtlas";

export interface Shape {
  x: number;
  y: number;
  /** 初速，逻辑像素每秒，按 drag 衰减。 */
  vx?: number;
  vy?: number;
  drag?: number;
  gravity?: number;
  angle?: number;
  /** 弧度每秒。 */
  spin?: number;
  from?: number;
  to?: number;
  /** 纵向相对横向的倍数，负数为上下翻转。 */
  stretch?: number;
  delay?: number;
  life: number;
  alpha?: number;
  /** 活到这个比例才开始变淡。 */
  fade?: number;
  mirrored?: boolean;
  tint?: number | string;
  /** 跟着主角走，x、y 是相对主角的位置。 */
  pinned?: boolean;
}
interface Piece extends Required<Shape> {
  sprite: Sprite;
  age: number;
}

/** 一次性的小零件。位置只由年龄算出，任何刷新率轨迹相同；数量固定，满了就顶掉最早的。 */
export class Pieces {
  readonly view = new Container();
  /** pinned 的零件以这里为原点。 */
  readonly base = { x: 0, y: 0 };
  private readonly pieces: Piece[] = [];
  private cursor = 0;

  constructor(
    protected atlas: PartAtlas,
    private readonly max: number,
  ) {
    const blank = Object.keys(atlas.textures)[0]!;
    for (let i = 0; i < max; i++) {
      const sprite = atlas.sprite(blank);
      sprite.visible = false;
      this.view.addChild(sprite);
      this.pieces.push({ sprite, age: 0, life: 0 } as Piece);
    }
  }

  get active() {
    return this.pieces.filter((p) => p.age < p.life);
  }

  add(part: string, shape: Shape) {
    const p = this.pieces[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.max;
    Object.assign(p, {
      vx: 0, vy: 0, drag: 7, gravity: 0, angle: 0, spin: 0, from: 1, to: 1, stretch: 1, delay: 0, alpha: 1, fade: 0.5,
      mirrored: false, tint: 0xffffff, pinned: false,
    }, shape);
    p.age = -p.delay;
    p.sprite.texture = this.atlas.textures[part]!;
    p.sprite.anchor.copyFrom(this.atlas.anchor(part));
    p.sprite.tint = p.tint;
    this.draw(p);
  }

  reset() {
    for (const p of this.pieces) {
      p.age = p.life;
      p.sprite.visible = false;
    }
  }

  update(dt: number) {
    for (const p of this.pieces) {
      if (p.age >= p.life) continue;
      p.age += dt;
      this.draw(p);
    }
  }

  private draw(p: Piece) {
    const s = p.sprite;
    s.visible = p.age >= 0 && p.age < p.life;
    if (!s.visible) return;
    const t = p.age / 1000,
      q = p.age / p.life;
    const slide = (1 - Math.exp(-p.drag * t)) / p.drag;
    s.position.set(p.x + p.vx * slide, p.y + p.vy * slide + 0.5 * p.gravity * t * t);
    if (p.pinned) s.position.set(s.x + this.base.x, s.y + this.base.y);
    s.rotation = p.angle + p.spin * t;
    const scale = 0.25 * (p.from + (p.to - p.from) * (1 - (1 - q) ** 2));
    s.scale.set(p.mirrored ? -scale : scale, scale * p.stretch);
    s.alpha = p.alpha * Math.min(1, (1 - q) / (1 - p.fade));
  }
}
