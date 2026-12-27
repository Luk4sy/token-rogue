import { Assets, Container, Sprite, type Texture } from "pixi.js";
import { ARENA_HEIGHT, ARENA_WIDTH, WALKABLE, type RenderFrame } from "../contract/types";

const { minX, minY, maxX, maxY } = WALKABLE;
const width = maxX - minX,
  height = maxY - minY;
// 以场地坐标拼接，各段独立缩放。管道和水花全在上下边条内。
export const panels = {
  floor: [minX, minY, width, height],
  top: [0, 0, ARENA_WIDTH, minY],
  bottom: [0, maxY, ARENA_WIDTH, ARENA_HEIGHT - maxY],
  left: [0, minY, minX, height],
  right: [maxX, minY, ARENA_WIDTH - maxX, height],
} as const;
type Panel = keyof typeof panels;
const walls = Object.keys(panels) as Panel[];
type Art = Record<Panel | "ripple", Texture>;
export async function loadAquarium(root: string): Promise<Art> {
  const art = {} as Art;
  await Promise.all(
    [...walls, "ripple" as const].map(async (key) => {
      art[key] = await Assets.load<Texture>(root + "aquarium/" + key + ".webp");
    }),
  );
  return art;
}

export const ORB_RADIUS = 7;
export const orbScale = (radius: number) => radius / ORB_RADIUS;

const patches = [
  [0.16, 0.18, 272],
  [0.45, 0.29, 330],
  [0.83, 0.16, 260],
  [0.23, 0.64, 345],
  [0.63, 0.73, 295],
  [0.86, 0.51, 224],
] as const;

export class Aquarium extends Container {
  private time = 0;
  private runId = -1;
  private readonly ripples: Sprite[];
  constructor(art: Art) {
    super();
    for (const key of walls) {
      const [x, y, w, h] = panels[key];
      const sprite = this.addChild(new Sprite(art[key]));
      sprite.position.set(x, y);
      sprite.setSize(w, h);
    }
    this.ripples = patches.map(([, , w], i) => {
      const sprite = this.addChild(new Sprite(art.ripple));
      sprite.anchor.set(0.5);
      sprite.setSize(w, w * 0.38);
      if (i % 2) sprite.scale.x *= -1;
      return sprite;
    });
    this.sample();
  }
  update({
    state,
    events,
    deltaMs,
  }: Pick<RenderFrame, "events" | "deltaMs"> & { state: Pick<RenderFrame["state"], "phase" | "runId"> }) {
    if (state.runId !== this.runId || events.some((e) => e.type === "run_started")) {
      this.runId = state.runId;
      this.time = 0;
    } else if (state.phase === "playing" || state.phase === "wave_sweep") {
      this.time += Math.min(50, Math.max(0, deltaMs)) * 0.001;
    } else return;
    this.sample();
  }
  private sample() {
    for (let i = 0; i < patches.length; i++) {
      const [u, v] = patches[i]!,
        s = this.ripples[i]!,
        phase = this.time * 0.63 + i * 2.35;
      s.position.set(minX + u * width + 15 * Math.sin(phase), minY + v * height + 7 * Math.cos(phase * 0.76));
      s.rotation = 0.11 * Math.sin(phase * 0.51);
      s.alpha = 0.049 + 0.023 * Math.cos(phase);
    }
  }
}
