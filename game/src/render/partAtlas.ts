import { Rectangle, Sprite, Texture } from "pixi.js";
import { tryLoad } from "./assets";

type Region = {
  x: number; y: number; w: number; h: number; left: number; top: number;
  pivot: [number, number]; joints?: Record<string, [number, number]>;
  /** 和另一个零件共用一块图，左右翻过来用。 */
  mirrorOf?: string;
};
/** 零件、锚点、顺时针角度、是否左右镜像、横向和纵向倍率，按从后往前排。 */
export type Placement = [part: string, x: number, y: number, degrees?: number, mirrored?: boolean, wide?: number, tall?: number];
/** 四阶外观：描边颜色、水尾长度、气泡和金星的个数。 */
export interface TierLook {
  tint: string;
  wakeLength: number;
  bubbles: number;
  stars: number;
}
export type AtlasData = {
  parts: Record<string, Region>;
  poses: Record<string, Placement[]>;
  center?: [number, number];
  tiers?: TierLook[];
};

/** 一张图集和它的坐标。画布 8 单位、贴图 4 像素各等于 1 逻辑像素。 */
export class PartAtlas {
  readonly textures: Record<string, Texture> = {};
  constructor(
    readonly data: AtlasData,
    source: Texture["source"],
  ) {
    for (const [name, { left, top, w, h }] of Object.entries(data.parts))
      this.textures[name] = new Texture({ source, frame: new Rectangle(left, top, w, h) });
  }

  /** 锚点在贴图里的比例。 */
  anchor(name: string) {
    const own = this.data.parts[name]!;
    const { pivot, x, y, w, h } = own.mirrorOf ? this.data.parts[own.mirrorOf]! : own;
    return { x: (pivot[0] - x) / (2 * w), y: (pivot[1] - y) / (2 * h) };
  }

  sprite(name: string) {
    const s = new Sprite(this.textures[name]!);
    s.anchor.copyFrom(this.anchor(name));
    s.scale.set(this.data.parts[name]!.mirrorOf ? -0.25 : 0.25, 0.25);
    return s;
  }

  /** 关节相对锚点的位置，逻辑像素。 */
  joint(name: string, joint: string) {
    const { pivot, joints } = this.data.parts[name]!;
    const [x, y] = joints![joint]!;
    return { x: (x - pivot[0]) / 8, y: (y - pivot[1]) / 8 };
  }

  pose(name: string) {
    const [cx, cy] = this.data.center ?? [384, 384];
    return this.data.poses[name]!.map(([part, x, y, degrees = 0, mirrored = false]) => ({
      part,
      x: (x - cx) / 8,
      y: (y - cy) / 8,
      angle: (degrees * Math.PI) / 180,
      side: mirrored ? -1 : 1,
    }));
  }

  destroy() {
    for (const texture of Object.values(this.textures)) texture.destroy(false);
  }
}

/** 读 assets/<folder>/<name>.json 和同名 png，缺任何一个都返回 null。 */
export async function loadAtlas(root: string, name: string, label: string, folder = name) {
  const [data, sheet] = await Promise.all([
    tryLoad<AtlasData>(`${root}${folder}/${name}.json`, label),
    tryLoad<Texture>(`${root}${folder}/${name}.png`, label),
  ]);
  if (!data || !sheet) return null;
  sheet.source.autoGenerateMipmaps = true;
  sheet.source.updateMipmaps();
  return { data, source: sheet.source };
}
