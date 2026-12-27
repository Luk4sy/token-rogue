import { Container, type Sprite } from "pixi.js";
import type { MobAtlas, MobId } from "./mobAtlas";

/** 击杀碎片和水花从出现到消失的总时长上限。 */
export const KILL_MS = 350;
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

/** 碎片、水花和声波。位置只由年龄算出，任何刷新率轨迹相同；数量固定，满了就顶掉最早的。 */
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

  /** 喇叭口沿开火方向喷出两圈声波。 */
  shout(x: number, y: number, angle: number) {
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    for (const [delay, reach] of [[0, 230], [55, 170]] as const)
      this.add("sound", { x: x + cos * 3, y: y + sin * 3, vx: cos * reach, vy: sin * reach, angle, from: 0.55, to: 1.7, delay, life: 240, fade: 0.55 });
  }

  /** 死亡动作：身体先胀一下，随即碎开。aim 只有炮台用，让喇叭从当时的朝向飞走。 */
  kill(id: MobId, x: number, y: number, seed: number, aim = 0) {
    const w = WIDTH[id];
    const turn = seed * 0.9 - 0.45;
    const fling = (part: string, px: number, py: number, angle: number, delay = 0, power = 1) => {
      const a = Math.atan2(py, px) + turn * 0.5;
      const v = 215 * power;
      this.add(part, {
        x: x + Math.cos(a) * 7, y: y + Math.sin(a) * 7, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 35, gravity: 260,
        angle, spin: Math.cos(a) * 11, delay, life: KILL_MS - 10 - delay, alpha: 0.92, fade: 0.5,
      });
    };
    for (const side of [-1, 1])
      this.add("splash", { x: x + side * 3, y: y + 8 + (w - 0.8) * 14, from: 0.45, to: w * 1.05, life: 300, fade: 0.4, mirrored: side < 0 });
    const pose = this.atlas.pose({ popup_bug: "bug_death", fat_slime: "slime_death", ad_turret: "turret_death" }[id]);
    const body = { popup_bug: "bug_hit", fat_slime: "slime_hit", ad_turret: "" }[id];
    if (body) {
      const slime = id === "fat_slime";
      this.add(body, { x, y: y + (slime ? 2 : -1), from: 1, to: slime ? 1.24 : 1.16, life: slime ? 85 : 50, alpha: 0.85, fade: 0.6 });
    }
    for (const p of pose) {
      if (p.part === "splash" || p.part === "burst" || p.part === "spray") continue;
      if (p.part === "foam") this.add("foam", { x, y: y + p.y, from: 0.5, to: 1, life: 300, fade: 0.4 });
      else if (p.part === "bubble") fling(p.part, p.x, p.y, 0, 60, 0.85);
      else if (p.part === "horn") fling(p.part, p.x || 1, -18, aim, 0, 1.1);
      else if (p.part === "base") this.add("base", { x, y: y + 3, vy: 12, angle: p.angle, spin: -1.5, life: 300, alpha: 0.85, fade: 0.35 });
      else fling(p.part, p.x, p.y, p.angle + turn);
    }
    this.add("burst", { x, y, from: 0.45, to: 1.05, angle: turn, life: 120, fade: 0.6 });
  }
}
