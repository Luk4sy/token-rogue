import { Container, type Sprite } from "pixi.js";
import type { MobAtlas, MobId } from "./mobAtlas";

export const MAX_PIECES = 256;
/** 脚底到中心的距离，也是出水时水面的位置。 */
export const WATERLINE: Record<MobId, number> = { popup_bug: 14, fat_slime: 22, ad_turret: 17 };
const WIDTH: Record<MobId, number> = { popup_bug: 0.8, fat_slime: 1.12, ad_turret: 0.92 };

interface Shape {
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
  delay?: number;
  life: number;
  alpha?: number;
  /** 活到这个比例才开始变淡。 */
  fade?: number;
  mirrored?: boolean;
}
interface Piece extends Required<Shape> {
  sprite: Sprite;
  age: number;
}

/** 碎片和水花。位置只由年龄算出，任何刷新率轨迹相同；数量固定，满了就顶掉最早的。 */
export class MobFx {
  readonly view = new Container();
  private readonly pieces: Piece[] = [];
  private cursor = 0;

  constructor(private atlas: MobAtlas) {
    for (let i = 0; i < MAX_PIECES; i++) {
      const sprite = atlas.sprite("drop");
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
    this.cursor = (this.cursor + 1) % MAX_PIECES;
    Object.assign(p, {
      vx: 0, vy: 0, drag: 7, gravity: 0, angle: 0, spin: 0, from: 1, to: 1, delay: 0, alpha: 1, fade: 0.5, mirrored: false,
    }, shape);
    p.age = -p.delay;
    p.sprite.texture = this.atlas.textures[part]!;
    p.sprite.anchor.copyFrom(this.atlas.anchor(part));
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
    s.rotation = p.angle + p.spin * t;
    const scale = 0.25 * (p.from + (p.to - p.from) * (1 - (1 - q) ** 2));
    s.scale.set(p.mirrored ? -scale : scale, scale);
    s.alpha = p.alpha * Math.min(1, (1 - q) / (1 - p.fade));
  }

  /** 从水里冒出时的白沫、飞沫和水滴。 */
  emerge(id: MobId, x: number, y: number) {
    const w = WIDTH[id],
      base = y + WATERLINE[id];
    this.add("foam", { x, y: base, from: 0.45 * w, to: 1.15 * w, life: 340, fade: 0.45 });
    for (const side of [-1, 1]) {
      this.add("spray", { x: x + side * 11 * w, y: base - 4, vx: side * 90, vy: -70, from: 0.5, to: w, life: 280, mirrored: side < 0 });
      this.add("drop", { x: x + side * 7 * w, y: base - 6, vx: side * 55, vy: -190, drag: 3, gravity: 620, life: 330, fade: 0.7 });
    }
  }
}
