import { Container, Mesh, MeshGeometry, MeshPlane, Sprite, Texture } from "pixi.js";
import type { RenderFrame } from "../contract/types";
import type { AquariumArt } from "./aquarium";
import type { Camera } from "./camera";
import { type AtlasData, loadAtlas, PartAtlas } from "./partAtlas";

/** 零件、中心或锚点、宽高、左右镜像，全部是地图坐标和逻辑像素。 */
type Back = [part: string, x: number, y: number, w: number, h: number, mirrored: boolean];
/** 后三项是不透明度、横向和纵向最多能偏多远。 */
type Actor = [...Back, alpha: number, dx: number, dy: number];
/** 按下标和 layout.json 的 walls 对应，wall 只用来核对。 */
export interface AmbientGroup {
  wall: string;
  back: Back;
  actors: Actor[];
}
export interface AmbientArt {
  atlas: PartAtlas;
  groups: AmbientGroup[];
}

export async function loadAmbient(root: string): Promise<AmbientArt | null> {
  const art = await loadAtlas(root, "ambient", "水族馆微动", "aquarium/big");
  if (!art) return null;
  const { groups } = art.data as AtlasData & { groups: AmbientGroup[] };
  return { atlas: new PartAtlas(art.data, art.source), groups };
}

const TAU = Math.PI * 2;
/** 水流循环一次的秒数。 */
export const STREAM_SEC = 0.9;
/** 水流中段左右最多摆这么远。 */
export const STREAM_SWAY = 0.6;
/** 指示灯最暗时盖上去的深色有多浓。 */
export const LAMP_SHADE = 0.12;
const SHADE = 0x020a14;
/** 和墙一样多留一圈，震屏时边上不缺块。 */
const BLEED = 12;

/** 按序号散开的 0..1，相邻的差得远。 */
const scatter = (i: number) => (i * 0.6180339887 + 0.17) % 1;

interface Mover {
  /** time 是秒；boss 0 是平时，1 是 Boss 灯全亮。 */
  move(time: number, boss: number): void;
}

/** 小鱼来回游，头朝游的方向，到头收窄转身。Boss 出场时隐去。 */
class Fish extends Sprite implements Mover {
  private readonly wide: number;
  private readonly period: number;
  private readonly start: number;

  constructor(
    texture: Texture,
    private readonly spot: Actor,
    seed: number,
  ) {
    super(texture);
    this.anchor.set(0.5);
    this.setSize(spot[3], spot[4]);
    this.wide = this.scale.x;
    this.period = 5 + 4 * scatter(seed);
    // 原图朝左。镜像的先往右游。
    this.start = scatter(seed * 3 + 1) * 0.3 + (spot[5] ? 0.5 : 0);
  }

  move(time: number, boss: number) {
    const [, x, y, , , , alpha, dx, dy] = this.spot;
    const turn = TAU * (time / this.period + this.start);
    this.position.set(x - dx * Math.sin(turn), y + dy * Math.sin(turn * 0.73 + this.start * 9));
    this.scale.x = this.wide * Math.max(-1, Math.min(1, 5 * Math.cos(turn)));
    this.alpha = alpha * (1 - boss);
  }
}

const COLUMNS = 3;
const ROWS = 10;
/** 伞占整只水母上面这么多，往下是触须。 */
const BELL = 0.42;

/** 水母升沉时伞先动，触须越往下越晚跟上。 */
class Jelly extends MeshPlane implements Mover {
  private readonly period: number;
  private readonly start: number;

  constructor(
    texture: Texture,
    private readonly spot: Actor,
    seed: number,
  ) {
    super({ texture, verticesX: COLUMNS, verticesY: ROWS });
    this.period = 7 + 3 * scatter(seed);
    this.start = scatter(seed * 5 + 2);
  }

  move(time: number, boss: number) {
    const [, x, y, w, h, mirrored, alpha, dx, dy] = this.spot;
    const v = this.geometry.positions;
    const turn = TAU * (time / this.period + this.start);
    for (let i = 0; i < v.length; i += 2) {
      const k = i / 2,
        across = (k % COLUMNS) / (COLUMNS - 1) - 0.5,
        down = Math.floor(k / COLUMNS) / (ROWS - 1);
      const tail = Math.max(0, down - BELL) / (1 - BELL);
      const late = turn - 0.9 * tail;
      // 往上走时伞收紧，往下沉时张开。
      const tight = 1 - 0.1 * (0.5 + 0.5 * Math.cos(2 * late)) * (1 - 0.6 * tail);
      v[i] = x + (mirrored ? -1 : 1) * across * w * tight + dx * (0.55 * Math.sin(late * 0.6) + 0.45 * tail * Math.sin(3 * late));
      v[i + 1] = y + (down - 0.5) * h + dy * Math.sin(late);
    }
    this.geometry.getBuffer("aPosition").update();
    this.alpha = alpha * (1 - 0.45 * boss);
  }
}

const SLICES = 10;

/** 一股水切成上下相接的薄片，明暗和水纹一起往下传，管口和接水的地方不动。 */
class Stream extends Container implements Mover {
  private readonly slices: Mesh<MeshGeometry>[];
  private readonly left: number;

  constructor(
    atlas: PartAtlas,
    private readonly spot: Actor,
  ) {
    super();
    const [part, x, y, w, h, mirrored, alpha] = spot;
    const anchor = atlas.anchor(part);
    const left = (this.left = -anchor.x * w);
    const top = -anchor.y * h;
    this.position.set(x, y);
    this.scale.x = mirrored ? -1 : 1;
    this.alpha = alpha;
    this.slices = Array.from({ length: SLICES }, (_, i) => {
      const a = i / SLICES,
        b = (i + 1) / SLICES;
      const y0 = top + a * h,
        y1 = top + b * h;
      return new Mesh({
        geometry: new MeshGeometry({
          positions: new Float32Array([left, y0, left + w, y0, left + w, y1, left, y1]),
          uvs: new Float32Array([0, a, 1, a, 1, b, 0, b]),
          indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
        }),
        texture: atlas.textures[part]!,
      });
    });
    this.addChild(...this.slices);
  }

  move(time: number) {
    const w = this.spot[3];
    const beat = time / STREAM_SEC;
    const sway = (t: number) => STREAM_SWAY * Math.sin(Math.PI * t) * Math.sin(TAU * (t - beat));
    const pull = (t: number) => t + 0.022 * Math.sin(Math.PI * t) * Math.sin(TAU * (1.5 * t - beat));
    this.slices.forEach((slice, i) => {
      const { geometry } = slice;
      const a = i / SLICES,
        b = (i + 1) / SLICES;
      const p = geometry.positions,
        uv = geometry.uvs;
      p[0] = this.left + sway(a);
      p[2] = p[0] + w;
      p[6] = this.left + sway(b);
      p[4] = p[6] + w;
      uv[1] = uv[3] = pull(a);
      uv[5] = uv[7] = pull(b);
      geometry.getBuffer("aPosition").update();
      geometry.getBuffer("aUV").update();
      const light = Math.round(255 * (0.89 + 0.11 * Math.sin(TAU * (1.5 * (a + b) * 0.5 - beat))));
      slice.tint = (light << 16) | (light << 8) | light;
    });
  }
}

/** 墙里的鱼、水母、水流和指示灯。都在可走区外面，盖在原墙上、Boss 灯下。 */
export class Ambient {
  readonly view = new Container();
  private time = 0;
  private runId = -1;
  private readonly groups: { view: Container; movers: Mover[]; vertical: number; x: number; y: number; reach: number }[] = [];
  private readonly lamps: { shade: Sprite; reach: number; period: number; start: number }[] = [];

  constructor({ atlas, groups }: AmbientArt, { layout, textures }: AquariumArt) {
    let seed = 0;
    layout?.walls.forEach(([name, x, y, w, h], i) => {
      const group = groups?.[i];
      // 原墙没画出来时，空缸不能单独浮在底色上。
      if (group?.wall !== name || !textures[name]) return;
      const view = new Container();
      const [part, bx, by, bw, bh, mirrored] = group.back;
      const back = new Sprite(atlas.textures[part]!);
      back.anchor.set(0.5);
      back.position.set(bx, by);
      back.setSize(bw, bh);
      if (mirrored) back.scale.x *= -1;
      const movers = group.actors.map((spot) => {
        const texture = atlas.textures[spot[0]]!;
        if (spot[0] === "stream") return new Stream(atlas, spot);
        return spot[0] === "jelly" ? new Jelly(texture, spot, ++seed) : new Fish(texture, spot, ++seed);
      });
      view.addChild(back, ...movers);
      this.view.addChild(view);
      this.groups.push({ view, movers, x: x + w / 2, y: y + h / 2, reach: w / 2 + BLEED, vertical: h / 2 + BLEED });
    });
    for (const [type, x, y, w, h, degrees] of layout?.lights ?? []) {
      if (type === "tank") continue;
      const shade = new Sprite(Texture.WHITE);
      shade.tint = SHADE;
      shade.anchor.set(0.5);
      shade.position.set(x, y);
      shade.angle = degrees;
      shade.setSize(w, h);
      this.view.addChild(shade);
      const i = this.lamps.length;
      this.lamps.push({ shade, reach: Math.max(w, h) / 2 + BLEED, period: 3 + 3 * scatter(i), start: scatter(i * 7 + 3) });
    }
  }

  /** boss 是 Boss 灯亮起的程度，鱼和灯的遮片跟着它让位。 */
  update(
    { state, events, deltaMs }: Pick<RenderFrame, "events" | "deltaMs"> & { state: Pick<RenderFrame["state"], "phase" | "runId"> },
    camera: Camera,
    boss: number,
  ) {
    if (state.runId !== this.runId || events.some((e) => e.type === "run_started")) {
      this.runId = state.runId;
      this.time = 0;
    } else if (state.phase === "playing" || state.phase === "wave_sweep") {
      this.time += Math.min(50, Math.max(0, deltaMs)) * 0.001;
    }
    for (const { view, movers, x, y, reach, vertical } of this.groups) {
      view.visible = camera.sees(x, y, reach, vertical);
      if (view.visible) for (const mover of movers) mover.move(this.time, boss);
    }
    for (const { shade, reach, period, start } of this.lamps) {
      shade.visible = boss < 1 && camera.sees(shade.x, shade.y, reach);
      shade.alpha = LAMP_SHADE * (1 - boss) * (0.5 + 0.5 * Math.sin(TAU * (this.time / period + start)));
    }
  }
}
