import { Container, Rectangle, Sprite, Texture } from "pixi.js";
import { CHEER, FACE_FRONT, type HeroMotion } from "./heroMotion";
import { SoftPart, type SoftName } from "./softPart";

export const FRONT_POSES = ["celebrate", "death", "victory"] as const;
export type FrontPose = (typeof FRONT_POSES)[number];
type Region = { x: number; y: number; w: number; h: number; left: number; top: number; pivot: [number, number] };
/** 零件、目标锚点、顺时针角度、是否左右镜像。 */
type Placement = [name: string, x: number, y: number, degrees?: number, mirrored?: boolean];
export type ReactionAtlas = { parts: Record<string, Region>; poses: Record<FrontPose, Placement[]> };

const SOFT: Record<string, SoftName> = {
  hair_back: "hair_back",
  tail: "tail",
  skirt: "skirt",
  ahoge: "ahoge",
  ahoge_drop: "ahoge",
};
const clamp = (t: number) => Math.max(0, Math.min(1, t));
const smooth = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t));
/** 从 1 衰减到 0 的回弹。 */
const ring = (ms: number, period: number, decay: number) =>
  ms < 0 ? 0 : Math.exp(-ms / decay) * Math.cos((2 * Math.PI * ms) / period);

type Item = { name: string; node: Sprite | SoftPart; x: number; y: number; angle: number; side: number };

/** 一套正面姿势。只在动作最低点整套替换侧身，不与侧身同屏。 */
class Front extends Container {
  private readonly items: Item[] = [];
  constructor(placements: Placement[], regions: ReactionAtlas["parts"], textures: Record<string, Texture>) {
    super();
    this.pivot.set(580, 831);
    for (const [name, x, y, degrees = 0, mirrored = false] of placements) {
      const r = regions[name]!;
      const soft = SOFT[name];
      const node = soft ? new SoftPart(textures[name]!, soft) : new Sprite(textures[name]!);
      node.pivot.set((r.pivot[0] - r.x) / 2, (r.pivot[1] - r.y) / 2);
      this.items.push({ name, node, x, y, angle: (degrees * Math.PI) / 180, side: mirrored ? -1 : 1 });
      this.addChild(node);
    }
  }

  /** turn 对左右肢体同号时表示同向张合，由镜像自动取反。 */
  place(name: string, dx = 0, dy = 0, turn = 0, grow = 1) {
    for (const p of this.items) {
      if (p.name !== name) continue;
      p.node.position.set(p.x + dx * p.side, p.y + dy);
      p.node.rotation = p.angle + turn * p.side;
      p.node.scale.set(2 * grow * p.side, 2 * grow);
    }
  }

  sway(name: string, dx: number, dy: number, wave: number, phase: number) {
    for (const p of this.items) if (p.name === name && p.node instanceof SoftPart) p.node.bend(dx, dy, wave, phase);
  }

  find(name: string) {
    return this.items.find((p) => p.name === name)!;
  }
}

const CHEER_AIR = 330;
/** 庆祝跳跃在 t 毫秒时的高度和各处姿势。 */
function cheerAt(t: number) {
  const land = t - CHEER_AIR;
  const q = clamp(t / CHEER_AIR);
  const hop = 4 * q * (1 - q);
  const up = smooth(t / 120);
  return {
    hop,
    tilt: 0.05 * Math.sin(q * Math.PI * 2),
    // 换图那一帧正压到最低，随后拉长起跳，落地再压一次。
    squash: land < 0 ? 0.13 * ring(t, 250, 70) - 0.05 * hop : 0.13 * Math.sin(clamp(land / (CHEER - FACE_FRONT - CHEER_AIR)) * Math.PI * 0.75),
    up,
    pump: 0.2 * Math.sin((t / 1000) * 34) * up,
    late: 1 - 2 * clamp((t - 40) / CHEER_AIR),
    head: 0.07 * Math.sin(t * 0.02) - 0.03,
    tail: 0.35 * Math.sin(t * 0.022),
  };
}
const CHEER_KEYS = Object.keys(cheerAt(0)) as (keyof ReturnType<typeof cheerAt>)[];

/** 庆祝、阵亡、通关。全部由动作年龄算出，不积分，任何刷新率结果相同。 */
export class Reactions {
  readonly view = new Container();
  readonly poses: Record<FrontPose, Front>;
  /** 身体的压缩拉伸与离地高度，由外层套到整个人上。 */
  scaleX = 1;
  scaleY = 1;
  lift = 0;
  tilt = 0;
  private encore = 0;
  private readonly shown = cheerAt(0);
  private readonly carry = cheerAt(0);

  constructor(atlas: ReactionAtlas, textures: Record<string, Texture>) {
    this.poses = {} as Record<FrontPose, Front>;
    for (const name of FRONT_POSES) {
      this.poses[name] = new Front(atlas.poses[name], atlas.parts, textures);
      this.view.addChild(this.poses[name]);
    }
  }

  update(m: HeroMotion) {
    for (const name of FRONT_POSES) this.poses[name].visible = name === m.pose;
    const t = m.age - FACE_FRONT;
    if (m.pose === "celebrate") this.cheer(t, m.encore);
    else if (m.pose === "death") this.fall(t);
    else this.win(t, m.clock);
  }

  private squash(amount: number) {
    this.scaleX = 1 + amount * 0.62;
    this.scaleY = 1 - amount;
  }

  private cheer(t: number, encore: number) {
    const f = this.poses.celebrate;
    const now = cheerAt(t);
    // 半空又升一级：留住此刻的高度和姿势，边起跳边化掉这段差。
    if (encore > this.encore) {
      const from = cheerAt(0);
      for (const key of CHEER_KEYS) this.carry[key] = this.shown[key] - from[key];
    }
    this.encore = encore;
    if (encore) for (const key of CHEER_KEYS) now[key] += this.carry[key] * (1 - smooth(t / 140));
    Object.assign(this.shown, now);
    const { hop, squash, up, pump, late, head, tail } = now;
    this.lift = -180 * hop;
    this.tilt = now.tilt;
    this.squash(squash);
    f.place("arm_l_fist", 0, 14 * (1 - up), -1.45 * (1 - up) + pump);
    f.place("leg_l", 0, 0, 0.12 * hop - 0.36 * (1 - Math.min(1, hop * 1.6)));
    f.place("torso");
    f.place("skirt", 0, 0, 0, 1 + 0.03 * hop);
    f.sway("skirt", 0, 26 * late, 6, t * 0.025);
    f.place("head_happy", 0, 16 * late * (1 - hop), head);
    f.place("ahoge", 0, 16 * late * (1 - hop), 0.18 * late);
    f.sway("ahoge", 0, 34 * late, 6, t * 0.03);
    f.place("hair_back", 0, 0, 0.13 * late);
    f.sway("hair_back", 10, 46 * late, 14, t * 0.026);
    f.place("tail", 0, 0, tail);
    f.sway("tail", 0, 30 * late, 14, t * 0.025);
  }

  private fall(t: number) {
    const f = this.poses.death;
    const drop = 150;
    const q = clamp(t / drop);
    const down = q * q;
    const land = t - drop;
    const bounce = land < 0 ? 0 : ring(land, 210, 62);
    this.lift = -128 * (1 - down) - (land > 0 ? 26 * Math.abs(Math.sin(land / 44)) * Math.exp(-land / 55) : 0);
    this.tilt = 0.14 * (1 - down);
    this.squash(land < 0 ? 0.13 * ring(t, 420, 90) - 0.06 * down : 0.14 * bounce);
    const splay = 1 - smooth(t / (drop + 40));
    const loll = ring(land, 520, 150);
    const dizzy = Math.sin(t * 0.0042) * smooth((land - 120) / 300);
    f.place("torso", 0, 0);
    f.place("skirt", 0, 0, 0, 1);
    f.sway("skirt", 0, land < 0 ? -26 * q : -26 * bounce, 0, 0);
    // 坐下途中腿从身下甩到身前。
    f.place("leg_sit", 26 * splay, -10 * splay, -0.85 * splay + 0.1 * bounce);
    f.place("arm_l", 0, 0, 0.75 * splay + (land < 0 ? 0.3 * q : 0.3 * bounce));
    f.place("head_dizzy", 4 * dizzy, 22 * bounce, -0.1 * loll * smooth(t / 60) + 0.022 * dizzy);
    f.place("ahoge_drop", 4 * dizzy, 22 * bounce, 0.5 * splay - 0.3 * loll * smooth(t / 60) + 0.05 * dizzy);
    f.sway("ahoge_drop", 0, land < 0 ? -40 * q : -40 * bounce, 0, 0);
    f.place("hair_back", 0, 14 * bounce, -0.2 * q * (land < 0 ? 1 : ring(land, 480, 110)));
    f.sway("hair_back", 0, land < 0 ? -80 * q : -80 * ring(land, 430, 120), 4, t * 0.0042);
    f.place("tail", 0, 0, -0.5 * q * (land < 0 ? 1 : ring(land, 400, 100)));
    f.sway("tail", 0, land < 0 ? -40 * q : -40 * ring(land, 380, 110), 4, t * 0.0036);
  }

  private win(t: number, clock: number) {
    const f = this.poses.victory;
    const air = 300;
    const q = clamp(t / air);
    const hop = 4 * q * (1 - q);
    const land = t - air;
    const settle = land < 0 ? 0 : ring(land, 260, 80);
    const hold = smooth((land - 60) / 400);
    const beat = Math.sin(clock * 0.0075) * hold;
    this.lift = -170 * hop;
    this.tilt = 0;
    this.squash((land < 0 ? 0.13 * ring(t, 250, 70) - 0.05 * hop : 0.12 * Math.sin(clamp(land / 90) * Math.PI) * 0.9 + 0.03 * (settle - 1) * Math.exp(-land / 80)) + 0.012 * beat);
    const late = 1 - 2 * clamp((t - 40) / air);
    // 奖杯随手一起从身侧甩到头顶，过冲再稳住。
    const raise = t < 0 ? 1 : Math.exp(-t / 75) * Math.cos(t / 92);
    const arm = -1.7 * raise + 0.05 * beat;
    f.place("arm_l", 0, 0, arm);
    const cup = f.find("cup"),
      hand = f.find("arm_l");
    const rx = cup.x - hand.x,
      ry = cup.y - hand.y;
    f.place(
      "cup",
      rx * Math.cos(arm) - ry * Math.sin(arm) - rx,
      rx * Math.sin(arm) + ry * Math.cos(arm) - ry,
      arm * 0.55 + 0.05 * beat,
      0.45 + 0.55 * smooth(t / 130) + 0.12 * Math.sin(clamp((t - 60) / 200) * Math.PI),
    );
    f.place("arm_r", 0, 0, 0.5 * raise + 0.03 * beat);
    f.place("leg_l", 0, 0, 0.3 * hop);
    f.place("torso");
    f.place("skirt");
    f.sway("skirt", 0, 26 * late * (1 - smooth(land / 200)), 3 + 3 * hop, clock * 0.007);
    f.place("head_win", 0, 14 * settle + 5 * beat, 0.05 * Math.sin(clock * 0.0052) * hold - 0.06 * hop);
    f.place("ahoge", 0, 14 * settle + 5 * beat, 0.22 * settle + 0.04 * beat);
    f.sway("ahoge", 0, -30 * settle, 8, clock * 0.0075 - 0.8);
    f.place("hair_back", 0, 0, 0.12 * settle);
    f.sway("hair_back", 6, land < 0 ? 46 * late : -46 * settle, 16, clock * 0.0062);
    f.place("tail", 0, 0, 0.3 * settle + 0.16 * Math.sin(clock * 0.0066) * hold);
    f.sway("tail", 0, -26 * settle, 14, clock * 0.0066 - 0.9);
  }
}

export function cutReactions(atlas: ReactionAtlas, source: Texture["source"]) {
  const textures: Record<string, Texture> = {};
  for (const [name, { left, top, w, h }] of Object.entries(atlas.parts))
    textures[name] = new Texture({ source, frame: new Rectangle(left, top, w, h) });
  return textures;
}
