import { Rectangle, Texture } from "pixi.js";
import { tryLoad } from "./assets";
import { loadAtlas, PartAtlas } from "./partAtlas";
import { Pieces, type Shape } from "./pieces";

/** 击杀特效从出现到全部消失的上限。 */
export const BOSS_KILL_MS = 1000;
/** 冲锋水墙每隔这么远铺一段。 */
export const WALL_STEP = 72;
/** 双子换位的水痕每隔这么远铺一段。 */
export const WAKE_STEP = 59;

/** 读 Boss 公用特效，大水花和水环是另外两张现成的图，并进同一份图集里用。 */
export async function loadBossFx(root: string): Promise<PartAtlas | null> {
  const [art, ...water] = await Promise.all([
    loadAtlas(root, "boss-fx", "Boss 特效"),
    ...(["splash", "ring"] as const).map((name) => tryLoad<Texture>(`${root}water/${name}.png`, "Boss 水花")),
  ]);
  if (!art) return null;
  const atlas = new PartAtlas({ ...art.data, parts: { ...art.data.parts } }, art.source);
  (["splash", "ring"] as const).forEach((name, i) => {
    const source = water[i]?.source;
    if (!source) return;
    // 主角脚下的小水环把它缩得很小，没有逐级缩图会闪。
    source.autoGenerateMipmaps = true;
    source.updateMipmaps();
    const { width: w, height: h } = source;
    atlas.data.parts[name] = { x: 0, y: 0, w, h, left: 0, top: 0, pivot: [w, h] };
    atlas.textures[name] = new Texture({ source, frame: new Rectangle(0, 0, w, h) });
  });
  return atlas;
}

type Put = Omit<Shape, "from" | "to" | "stretch"> & { from?: number; to?: number; flip?: boolean };

/** Boss 出场、冲锋、砸地和击杀。只画，不产生碰撞。 */
export class BossFx {
  /** 贴地的裂纹、水洼和身后的白沫，画在 Boss 下面。 */
  readonly low: Pieces;
  /** 身前的白沫和水墙，画在 Boss 上面、杂兵下面。 */
  readonly near: Pieces;
  /** 击杀的碎框，盖在白沫上，仍在杂兵下面。 */
  readonly top: Pieces;

  /** ground 是贴地零件的上限，双子换位的两条水痕要多留一些。 */
  constructor(private readonly atlas: PartAtlas, ground = 24) {
    this.low = new Pieces(atlas, ground);
    this.near = new Pieces(atlas, 40);
    this.top = new Pieces(atlas, 40);
  }

  reset() {
    for (const p of [this.low, this.near, this.top]) p.reset();
  }

  update(dt: number) {
    for (const p of [this.low, this.near, this.top]) p.update(dt);
  }

  /** 按逻辑像素给宽高。from、to 是相对这个大小的倍数。 */
  private add(pool: Pieces, part: string, w: number, h: number, { from = 1, to = 1, flip = false, ...shape }: Put) {
    const size = this.atlas.data.parts[part];
    if (!size) return;
    const wide = (4 * w) / size.w;
    pool.add(part, { drag: 5, ...shape, from: from * wide, to: to * wide, stretch: ((flip ? -1 : 1) * h * size.w) / (w * size.h) });
  }

  /** 出水落地：白沫从脚下炸开，前面一片只到小腿。 */
  land(x: number, y: number, size = 1) {
    const feet = y + 40;
    this.add(this.low, "puddle", 245 * size, 45 * size, { x, y: feet, from: 0.35, to: 1.05, life: 480, alpha: 0.75, fade: 0.35 });
    this.add(this.low, "rear", 253 * size, 98 * size, { x, y: feet + 6, from: 0.4, to: 1.1, life: 440, alpha: 0.9, fade: 0.35 });
    this.add(this.near, "front", 221 * size, 37 * size, { x, y: feet + 7, from: 0.75, to: 1.12, life: 420, alpha: 0.92, fade: 0.35 });
  }

  /** 瞄准时斧刃贴着水面刮出的白沫。 */
  scrape(x: number, y: number, dirX: number) {
    this.add(this.low, "scrape", 54, 22, { x, y, vx: -dirX * 46, from: 0.55, to: 1, life: 210, alpha: 0.7, mirrored: dirX < 0 });
  }

  /** 冲锋路径两侧的一段水墙：立起来，翻开，剩下水雾。向外最多超出红条 9px。 */
  wall(x: number, y: number, dirX: number, dirY: number) {
    const angle = Math.atan2(dirY, dirX);
    for (const side of [-1, 1]) {
      const nx = -dirY * side,
        ny = dirX * side;
      const at = { x: x + nx * 28, y: y + ny * 28, vx: nx * 8, vy: ny * 8, angle, flip: side > 0 };
      this.add(this.near, "wall", 86, 18, { ...at, from: 0.8, life: 95, alpha: 0.98, fade: 0.75 });
      this.add(this.near, "break", 86, 14, { ...at, delay: 70, life: 85, alpha: 0.7, fade: 0.6 });
      this.add(this.near, "mist", 86, 8, { ...at, delay: 135, life: 80, alpha: 0.4, fade: 0.2 });
    }
  }

  /** 斧头砸进地里：先裂开，白沫再顺着冲劲往前涌。 */
  slam(x: number, y: number, dirX: number) {
    this.add(this.low, "crack", 114, 47, { x, y, from: 0.7, to: 1, life: 420, alpha: 0.95, fade: 0.55 });
    this.add(this.near, "slam", 114, 50, {
      x: x + Math.sign(dirX) * 14, y: y - 12, vx: dirX * 130, from: 0.55, to: 1.05, delay: 20, life: 220, alpha: 0.95, fade: 0.5, mirrored: dirX < 0,
    });
  }

  /** 双子换位的一段水痕，尖头朝前。先亮后淡，0.3 秒内消失。 */
  wake(x: number, y: number, dirX: number, dirY: number, index: number) {
    const part = index === 1 ? "magenta" : "gold";
    // 朝左时水平翻面再转，不会上下颠倒。
    const mirrored = dirX < 0;
    const at = { x, y, angle: Math.atan2(dirY, dirX) + (mirrored ? Math.PI : 0), mirrored };
    this.add(this.low, part, 83, 20, { ...at, life: 90, alpha: 0.95, fade: 0.85 });
    this.add(this.low, part + "_fade", 83, 20, { ...at, delay: 80, to: 0.7, life: 215, alpha: 0.85, fade: 0.4 });
  }

  /** 沉进水里时水面的一圈白沫，盖住身体和水面的交界。 */
  sink(x: number, y: number, delay: number, life: number) {
    this.add(this.near, "front", 150, 30, { x, y: y + 48, delay, from: 0.85, to: 1.1, life, alpha: 0.9, fade: 0.7 });
  }

  /** 双子出手那一下的闪光。 */
  flare(x: number, y: number, angle: number) {
    this.add(this.near, "flare", 38, 18, { x, y, angle, life: 65, alpha: 0.95, fade: 0.4 });
  }

  /** 击杀：水环荡开，大水花在身后冲起，弹窗从中间裂成两半，碎片落下。1 秒内收完。 */
  burst(x: number, y: number, size = 1) {
    const feet = y + 36;
    this.add(this.low, "ring", 315 * size, 101 * size, { x, y: feet, from: 0.3, to: 1.1, life: 620, alpha: 0.7, fade: 0.35 });
    this.add(this.low, "splash", 265 * size, 148 * size, { x, y: feet - 42 * size, from: 0.6, to: 1.15, life: 480, alpha: 0.9, fade: 0.35 });
    for (const side of [-1, 1])
      this.add(this.top, side < 0 ? "frame_l" : "frame_r", 90 * size, 90 * size, {
        x: x + side * 26, y: y - 62, vx: side * 620 * size, vy: -290 * size, drag: 6.5, gravity: 420, angle: side * 0.05, spin: side * 1.5,
        from: 0.75, to: 1, life: 620, alpha: 0.95, fade: 0.6,
      });
    for (let i = 0; i < Math.round(12 * size); i++) {
      const a = i * 2.4,
        v = (420 + 45 * (i % 4)) * size;
      const wide = 24 + i;
      this.add(this.top, i % 3 ? "rain" : "glass", wide, wide, {
        x: x + Math.cos(a) * 62, y: y - 34 + Math.sin(a) * 50, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8 - 110, drag: 4, gravity: 560,
        angle: a, spin: (i % 2 ? 1 : -1) * (3 + (i % 3)), delay: 40, life: 760 + (i % 4) * 45, alpha: 0.85, fade: 0.55,
      });
    }
  }
}
