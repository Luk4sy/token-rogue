import { Container, Sprite, Texture, TilingSprite } from "pixi.js";
import { ARENA_HEIGHT, ARENA_WIDTH, WALKABLE, type RenderFrame } from "../contract/types";
import { Districts } from "./districts";
import { previewAnchors, type MapArt } from "./mapLayout";
import { tryLoad } from "./assets";
import type { Camera } from "./camera";

/** 美术给的摆放表，全部是地图坐标。 */
export interface Layout {
  world: [number, number];
  /** 名字、中心、宽高、不透明度。 */
  marks: [string, number, number, number, number, number][];
  /** 名字、左上角、宽高。 */
  walls: [string, number, number, number, number][];
  /** 种类、中心、宽高、顺时针角度，只在 Boss 战亮。 */
  lights: [string, number, number, number, number, number][];
  edge: { depth: number; alpha: number };
}
export interface AquariumArt {
  layout: Layout | null;
  textures: Record<string, Texture | null>;
}

/** 缺图时用纯色块，地面和墙的明暗仍分得开。 */
const PLAIN_FLOOR = 0x062338;
const PLAIN_WALL = 0x0d3350;
/** 墙往地图外多铺一圈，震屏时边上不露黑。 */
const BLEED = 12;

export async function loadAquarium(root: string): Promise<AquariumArt> {
  const base = root + "aquarium/big/";
  const layout = await tryLoad<Layout>(base + "layout.json", "场地");
  const names = new Set(["floor", "edge", "arrow", ...[...(layout?.marks ?? []), ...(layout?.walls ?? [])].map(([name]) => name)]);
  const textures: AquariumArt["textures"] = {};
  await Promise.all([
    ...[...names].map(async (name) => {
      textures[name] = await tryLoad<Texture>(base + name + ".webp", "场地");
    }),
    tryLoad<Texture>(root + "aquarium/ripple.webp", "水纹").then((t) => (textures.ripple = t)),
  ]);
  return { layout, textures };
}

export const ORB_RADIUS = 7;
export const orbScale = (radius: number) => radius / ORB_RADIUS;

/** 水纹：在可走区里的横向、纵向位置和宽度。任何一屏里都有五六片。 */
const patches = Array.from({ length: 32 }, (_, i) => [
  (i % 8 + 0.5 + 0.25 * Math.sin(1.7 * i)) / 8,
  (Math.floor(i / 8) + 0.5 + 0.26 * Math.cos(2.3 * i)) / 4,
  240 + (i * 37) % 110,
] as const);

export class Aquarium extends Container {
  private time = 0;
  private runId = -1;
  private readonly ripples: Sprite[];
  /** 只画屏幕附近的地标和墙。 */
  private readonly pieces: { sprite: Sprite; x: number; y: number; reach: number; vertical: number }[] = [];

  private readonly districts?: Districts;

  constructor({ layout, textures }: AquariumArt, map: MapArt = previewAnchors) {
    super();
    const { minX, minY, maxX, maxY } = WALKABLE;
    const plain = (tint: number, x: number, y: number, w: number, h: number) => {
      const sprite = this.addChild(new Sprite(Texture.WHITE));
      sprite.tint = tint;
      sprite.position.set(x, y);
      sprite.setSize(w, h);
    };
    plain(PLAIN_WALL, -BLEED, -BLEED, ARENA_WIDTH + 2 * BLEED, ARENA_HEIGHT + 2 * BLEED);
    if (textures.floor) {
      const floor = this.addChild(new TilingSprite({ texture: textures.floor, width: maxX - minX, height: maxY - minY }));
      floor.position.set(minX, minY);
    } else plain(PLAIN_FLOOR, minX, minY, maxX - minX, maxY - minY);

    if (textures.siteLight) this.districts = this.addChild(new Districts(map, textures.siteLight));
    const place = (name: string, x: number, y: number, w: number, h: number, alpha = 1) => {
      const texture = textures[name];
      if (!texture) return;
      const sprite = this.addChild(new Sprite(texture));
      sprite.anchor.set(0.5);
      sprite.position.set(x, y);
      sprite.setSize(w, h);
      sprite.alpha = alpha;
      this.pieces.push({ sprite, x, y, reach: w / 2 + BLEED, vertical: h / 2 + BLEED });
    };
    for (const mark of layout?.marks ?? []) place(...mark);

    this.ripples = patches.map(([, , w], i) => {
      const sprite = this.addChild(new Sprite(textures.ripple ?? Texture.EMPTY));
      sprite.anchor.set(0.5);
      sprite.setSize(w, w * 0.38);
      if (i % 2) sprite.scale.x *= -1;
      return sprite;
    });
    // 墙盖在水纹上面，水纹不会爬上机柜。
    for (const [name, x, y, w, h] of layout?.walls ?? []) place(name, x + w / 2, y + h / 2, w, h);
    this.sample();
  }

  update(
    { state, events, deltaMs }: Pick<RenderFrame, "events" | "deltaMs"> & { state: Pick<RenderFrame["state"], "phase" | "runId"> },
    camera: Camera,
  ) {
    this.districts?.cullSites(camera);
    for (const { sprite, x, y, reach, vertical } of this.pieces) sprite.visible = camera.sees(x, y, reach, vertical);
    if (state.runId !== this.runId || events.some((e) => e.type === "run_started")) {
      this.runId = state.runId;
      this.time = 0;
    } else if (state.phase === "playing" || state.phase === "wave_sweep") {
      this.time += Math.min(50, Math.max(0, deltaMs)) * 0.001;
    }
    this.sample(camera);
  }

  private sample(camera?: Camera) {
    const { minX, minY, maxX, maxY } = WALKABLE;
    patches.forEach(([u, v, w], i) => {
      const s = this.ripples[i]!,
        phase = this.time * 0.63 + i * 2.35;
      s.position.set(minX + u * (maxX - minX) + 15 * Math.sin(phase), minY + v * (maxY - minY) + 7 * Math.cos(phase * 0.76));
      s.rotation = 0.11 * Math.sin(phase * 0.51);
      s.alpha = 0.049 + 0.023 * Math.cos(phase);
      s.visible = !camera || camera.sees(s.x, s.y, w * 0.54 + BLEED, w * 0.26 + BLEED);
    });
  }
}
