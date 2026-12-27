import { Rectangle, Sprite, Texture } from "pixi.js";
import type { EnemyId } from "../contract/types";
import { tryLoad } from "./assets";

type Region = {
  x: number; y: number; w: number; h: number; left: number; top: number;
  pivot: [number, number]; joints?: Record<string, [number, number]>;
};
/** 零件、锚点、顺时针角度、是否左右镜像，按从后往前排。 */
export type Placement = [part: string, x: number, y: number, degrees?: number, mirrored?: boolean];
export type MobId = Exclude<EnemyId, "grok_elite" | "gemini_twin">;
type Data = { parts: Record<string, Region>; poses: Record<string, Placement[]> };

export const isMob = (id: EnemyId): id is MobId => id === "popup_bug" || id === "fat_slime" || id === "ad_turret";

/** 杂兵图集。画布 8 单位、贴图 4 像素各等于 1 逻辑像素，原点是怪的中心。 */
export class MobAtlas {
  readonly textures: Record<string, Texture> = {};
  constructor(
    private data: Data,
    source: Texture["source"],
  ) {
    for (const [name, { left, top, w, h }] of Object.entries(data.parts))
      this.textures[name] = new Texture({ source, frame: new Rectangle(left, top, w, h) });
  }

  /** 锚点在贴图里的比例。 */
  anchor(name: string) {
    const { pivot, x, y, w, h } = this.data.parts[name]!;
    return { x: (pivot[0] - x) / (2 * w), y: (pivot[1] - y) / (2 * h) };
  }

  sprite(name: string) {
    const s = new Sprite(this.textures[name]!);
    s.anchor.copyFrom(this.anchor(name));
    s.scale.set(0.25);
    return s;
  }

  /** 关节相对锚点的位置，逻辑像素。 */
  joint(name: string, joint: string) {
    const { pivot, joints } = this.data.parts[name]!;
    const [x, y] = joints![joint]!;
    return { x: (x - pivot[0]) / 8, y: (y - pivot[1]) / 8 };
  }

  pose(name: string) {
    return this.data.poses[name]!.map(([part, x, y, degrees = 0, mirrored = false]) => ({
      part,
      x: (x - 384) / 8,
      y: (y - 384) / 8,
      angle: (degrees * Math.PI) / 180,
      side: mirrored ? -1 : 1,
    }));
  }

  destroy() {
    for (const texture of Object.values(this.textures)) texture.destroy(false);
  }
}

export async function loadMobs(root: string): Promise<MobAtlas | null> {
  const [data, sheet] = await Promise.all([
    tryLoad<Data>(root + "mobs/mobs.json", "杂兵"),
    tryLoad<Texture>(root + "mobs/mobs.png", "杂兵"),
  ]);
  if (!data || !sheet) return null;
  sheet.source.autoGenerateMipmaps = true;
  sheet.source.updateMipmaps();
  return new MobAtlas(data, sheet.source);
}
