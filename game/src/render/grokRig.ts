import { Container, Graphics, MeshPlane, type Sprite } from "pixi.js";
import type { DeepReadonly, EnemyState } from "../contract/types";
import { paddle } from "./mobs";
import { outline } from "./outline";
import type { PartAtlas } from "./partAtlas";
import { Spring } from "./spring";

const RAD = Math.PI / 180;
/** 出水站稳用时。 */
export const RISE_MS = 250;
/** 站稳后拄着斧头停一下才迈步。 */
const POSE_MS = 400;
/** 连续挨打时最快隔这么久抖一次。 */
export const JOLT_GAP_MS = 150;
const HURT_FACE_MS = 190;
const FLASH_MS = 95;
/** 走完两步经过的距离，和脚贴地向后划的长度对得上。 */
const STRIDE = 88;
/** 跪坐以后停多久开始化成水泡，以及化完要多久。 */
export const MELT_AT = 500;
const MELT_MS = 330;
export const DEATH_MS = MELT_AT + MELT_MS;
export const LEAVE_MS = 440;

/** 身体（不含斧头和翅膀）的外框，相对判定圆心，逻辑像素。脸朝左朝右都包得住。 */
export type Box = readonly [left: number, top: number, right: number, bottom: number];
const BOXES = {
  stand: [-60, -108, 60, 41],
  aim: [-60, -75, 60, 41],
  rest: [-60, -73, 60, 41],
} satisfies Record<string, Box>;
const RUSH_BOX: Box = [-46, -42, 80, 38];

/** 以下姿势数字的单位都是四分之一逻辑像素，原点是判定圆心，脸朝左。 */
type Spot = { x: number; y: number };
export const turn = (x: number, y: number, degrees: number, dx: number, dy: number): Spot => {
  const c = Math.cos(degrees * RAD),
    s = Math.sin(degrees * RAD);
  return { x: x + dx * c - dy * s, y: y + dy * c + dx * s };
};
export const approach = (from: number, to: number, ms: number, tau: number) => to + (from - to) * Math.exp(-ms / tau);
const ease = (q: number) => q * q * (3 - 2 * q);

/** 一个零件，摆放时用姿势倍率乘上图集倍率和镜像。 */
export class Bone {
  readonly node: Sprite;
  private readonly side: number;
  constructor(
    private readonly atlas: PartAtlas,
    name: string,
  ) {
    this.node = atlas.sprite(name);
    this.side = Math.sign(this.node.scale.x);
  }
  wear(name: string) {
    this.node.texture = this.atlas.textures[name]!;
    this.node.anchor.copyFrom(this.atlas.anchor(name));
  }
  put(x: number, y: number, degrees = 0, wide = 1, tall = 1) {
    this.node.position.set(x / 4, y / 4);
    this.node.rotation = degrees * RAD;
    this.node.scale.set(0.25 * this.side * wide, 0.25 * tall);
  }
}

export interface Grip {
  /** 近斧刃的握点。 */
  x: number;
  y: number;
  /** 0 为斧刃朝上，顺时针。 */
  angle: number;
  /** 只缩斧柄，斧刃不变形。 */
  length: number;
}

/** 战斧。柄和刃分开放，两件的接口始终对齐。 */
class Axe {
  readonly view = new Container();
  readonly shaft: Bone;
  readonly blade: Bone;
  readonly at: Grip = { x: 0, y: 0, angle: 0, length: 1 };
  constructor(atlas: PartAtlas) {
    this.shaft = new Bone(atlas, "shaft");
    this.blade = new Bone(atlas, "blade");
    this.view.addChild(this.shaft.node, this.blade.node);
  }
  put(x: number, y: number, angle: number, length = 1) {
    Object.assign(this.at, { x, y, angle, length });
    this.shaft.put(x, y, angle, 1, length);
    const socket = turn(x, y, angle, 0, -55 * length);
    this.blade.put(socket.x, socket.y, angle);
  }
  /** 柄上离近握点 down 处，越大越靠柄尾。 */
  along(down: number) {
    return turn(this.at.x, this.at.y, this.at.angle, 0, down);
  }
  /** 斧刃中心。 */
  get edge() {
    return this.along(-55 * this.at.length - 103);
  }
  wear(broken: boolean) {
    this.shaft.wear(broken ? "shaft_broken" : "shaft");
    this.blade.wear(broken ? "blade_broken" : "blade");
  }
}

const SHAPES = {
  /** 腰的位置、脖子比腰高多少、上身和裙甲的纵向倍率、翅膀张角、脚抬高多少。 */
  stand: { x: 0, y: -61, neck: -137, torso: 1.23, skirt: 1.03, armor: 1.21, wing: 14, foot: 3 },
  walk: { x: -7, y: -61, neck: -137, torso: 1.23, skirt: 0.96, armor: 1.04, wing: 14, foot: 3 },
  aim: { x: -14, y: -3, neck: -74, torso: 0.84, skirt: 0.76, armor: 0.74, wing: 18, foot: -14 },
};
type Shape = (typeof SHAPES)["stand"];
/** 握斧的样子：位置、角度，以及左右手各有几分握在柄上。 */
type Hold = Grip & { left: number; right: number; down: number };
const HOLDS = {
  stand: { x: -190, y: -195, angle: 0, length: 1, left: 1, right: 0, down: 0 },
  walk: { x: 176, y: -63, angle: 145, length: 1, left: 0, right: 1, down: 0 },
} satisfies Record<string, Hold>;

/** 斧柄正好压在过圆心的预警中线上。朝下时手够不着那么远，往回收一点。 */
export function aimHold(dirX: number, dirY: number): Hold {
  const reach = 193 - 75 * Math.max(0, dirY) - 25 * Math.max(0, -dirY);
  return {
    x: dirX * reach, y: dirY * reach, angle: (Math.atan2(dirX, -dirY) / RAD + 360) % 360 || 360,
    length: 1, left: 1, right: 1, down: 122,
  };
}

/** 站、走、瞄准共用的一副骨架，三种姿势之间连续过渡。 */
class Standing {
  readonly view = new Container();
  readonly axe: Axe;
  readonly bones: Record<
    | "wing_l" | "wing_r" | "pony_l" | "pony_r" | "lining" | "boot_l" | "boot_r" | "skirt" | "armor" | "torso"
    | "arm_l" | "arm_r" | "face" | "ahoge" | "crown" | "mess" | "hand_l" | "hand_r",
    Bone
  >;
  shape: Shape = { ...SHAPES.stand };
  hold: Hold = { ...HOLDS.stand };
  private readonly hands = new Container();

  constructor(atlas: PartAtlas) {
    const b = (name: string) => new Bone(atlas, name);
    this.axe = new Axe(atlas);
    const bones = (this.bones = {
      wing_l: b("wing_l"), wing_r: b("wing_r"), pony_l: b("pony_l"), pony_r: b("pony_r"), lining: b("skirt"),
      boot_l: b("boot_l"), boot_r: b("boot_r"), skirt: b("skirt"), armor: b("armor"), torso: b("torso"),
      arm_l: b("arm_l"), arm_r: b("arm_r"), face: b("head"), ahoge: b("ahoge"), crown: b("crown"), mess: b("mess"),
      hand_l: b("fingers_l"), hand_r: b("claw"),
    });
    const { hand_l, hand_r, ...rest } = bones;
    this.view.addChild(...Object.values(rest).map((v) => v.node), this.axe.view, this.hands);
    this.hands.addChild(hand_l.node, hand_r.node);
  }

  /** 斧头和手画在头后面还是前面。 */
  layer(behind: boolean, handsToo: boolean) {
    const head = this.view.getChildIndex(this.bones.face.node);
    const move = (node: Container, back: boolean) => {
      const at = this.view.getChildIndex(node);
      if (at < head === back) return;
      this.view.setChildIndex(node, back ? this.view.getChildIndex(this.bones.face.node) : this.view.children.length - 1);
    };
    move(this.axe.view, behind);
    move(this.hands, behind && handsToo);
  }

  /** 姿势和握法向目标靠拢。 */
  settle(shape: Shape, hold: Hold, ms: number, tau: number) {
    for (const k of Object.keys(shape) as (keyof Shape)[]) this.shape[k] = approach(this.shape[k], shape[k], ms, tau);
    for (const k of Object.keys(hold) as (keyof Hold)[]) this.hold[k] = approach(this.hold[k], hold[k], ms, tau);
  }

  pose(m: { gait: number; walk: number; clock: number; jolt: number; lag: number; lift: number; back: number }) {
    const { bones: b, hold } = this;
    const s = this.shape;
    const step = Math.sin(m.gait * 2 * Math.PI),
      // 两步各沉一次，抬脚过中线时最高。
      bob = -Math.cos(m.gait * 4 * Math.PI) * 5 * m.walk;
    const breath = Math.sin(m.clock * 0.0036) * (1 - m.walk);
    const x = s.x + m.back,
      y = s.y + bob - 1.5 * breath + 7 * m.jolt;
    const neck = y + s.neck - 1.5 * breath + 4 * m.jolt,
      hx = x - 4 - 6 * m.jolt;
    const tilt = -8 * m.jolt + 1.6 * step * m.walk + 0.8 * Math.sin(m.clock * 0.0036 - 0.8) * (1 - m.walk);
    const on = (dx: number, dy: number) => turn(hx, neck, tilt, dx, dy);
    const spot = (bone: Bone, p: Spot, degrees: number) => bone.put(p.x, p.y, degrees);

    const flap = 5 * Math.sin(m.clock * 0.0052) + 9 * Math.abs(m.jolt);
    b.wing_l.put(x - 40, y - 85, -s.wing + flap);
    b.wing_r.put(x + 40, y - 85, s.wing - flap);
    // 双马尾比头慢半拍，走路时向后飘。
    const sway = 3.5 * Math.sin(m.gait * 2 * Math.PI - 1.1) * m.walk + 2 * Math.sin(m.clock * 0.0036 - 1.4);
    spot(b.pony_l, on(-79, -133), -2 + sway - m.lag + 9 * m.jolt);
    spot(b.pony_r, on(83, -139), -2 + sway - m.lag * 1.3 + 9 * m.jolt);

    b.lining.put(0, -186, 0, 0.94, 1.92);
    for (const [boot, side, phase] of [[b.boot_l, -1, 0], [b.boot_r, 1, 0.5]] as const) {
      const { away, up } = paddle(m.gait + phase);
      const a = 24 * away * m.walk;
      // 腿斜着时把髋放低，鞋底仍贴地。
      boot.put(
        side * 48 + (-47 * away - side * 48) * m.walk,
        s.foot + 126 * (1 - Math.cos(a * RAD)) - 26 * up * m.walk,
        a,
      );
    }
    b.skirt.put(x, y + 5, 3 * step * m.walk, 1.08, s.skirt);
    b.armor.put(x, y, -3 * Math.sin(m.gait * 2 * Math.PI - 0.6) * m.walk, 1.15, s.armor);
    b.torso.put(x, y, 0, 1.22, s.torso);

    const drag = 2.5 * Math.sin(m.gait * 2 * Math.PI - 0.5) * m.walk;
    this.axe.put(hold.x + m.back, hold.y + bob * 0.6 - m.lift, hold.angle + drag, hold.length);
    const shoulder = y - 71 * s.torso;
    const left = this.axe.along(0),
      right = this.axe.along(hold.down);
    const loose = {
      l: { x: x - 140 + 14 * step * m.walk, y: shoulder + 92 },
      r: turn(x + 69, shoulder, -24 + 3 * breath, 0, 145),
    };
    this.reach(b.arm_l, b.hand_l, "fingers_l", x - 69, shoulder, loose.l, left, hold.left);
    this.reach(b.arm_r, b.hand_r, "fingers_r", x + 69, shoulder, loose.r, right, hold.right);

    b.face.put(hx, neck, tilt);
    spot(b.ahoge, on(33, -165), tilt + 24 + sway * 1.5 - 14 * m.jolt);
    spot(b.crown, on(-5, -167), tilt - 6 - 6 * m.jolt);
    spot(b.mess, on(22, -115), tilt + 21);
  }

  /** 手臂从肩拉到手，握住时换成指片。 */
  private reach(arm: Bone, hand: Bone, fingers: string, sx: number, sy: number, loose: Spot, grip: Spot, held: number) {
    const x = loose.x + (grip.x - loose.x) * held,
      y = loose.y + (grip.y - loose.y) * held;
    const dx = x - sx,
      dy = y - sy;
    const a = Math.atan2(-dx, dy) / RAD;
    arm.put(sx, sy, a, 1, Math.hypot(dx, dy) / 145);
    hand.wear(held > 0.5 ? fingers : "claw");
    if (held > 0.5) hand.put(x, y, this.axe.at.angle, 1.13, 1.15);
    else hand.put(x - 0.14 * dx, y - 0.14 * dy, a);
  }
}

/** 冲锋整图：头和手不动，越往后的头发裙摆甩得越大。 */
class Rush {
  readonly view = new Container();
  readonly axe: Axe;
  readonly crown: Bone;
  readonly mess: Bone;
  private readonly wings: [Bone, Bone];
  private readonly mesh: MeshPlane;
  private readonly rest: Float32Array;

  constructor(atlas: PartAtlas) {
    this.axe = new Axe(atlas);
    this.crown = new Bone(atlas, "crown");
    this.mess = new Bone(atlas, "mess");
    this.wings = [new Bone(atlas, "sweep_l"), new Bone(atlas, "sweep_r")];
    const texture = atlas.textures.rush!;
    this.mesh = new MeshPlane({ texture, verticesX: 13, verticesY: 4 });
    const anchor = atlas.anchor("rush");
    this.mesh.pivot.set(anchor.x * texture.width, anchor.y * texture.height);
    this.mesh.position.set(55 / 4, 49 / 4);
    this.mesh.scale.set(0.25);
    this.rest = this.mesh.geometry.positions.slice();
    this.view.addChild(this.wings[0].node, this.axe.view, this.mesh, this.wings[1].node, this.crown.node, this.mess.node);
  }

  pose(clock: number) {
    const beat = clock * 0.03;
    this.wings[0].put(116, -80, -7 + 5 * Math.sin(beat));
    this.wings[1].put(156, -26, 4 + 5 * Math.sin(beat - 0.7));
    this.axe.put(-19, 48, -84.4, 0.95);
    this.crown.put(72, -111, -18);
    this.mess.put(98, -72, -12);
    const v = this.mesh.geometry.positions,
      long = this.mesh.texture.width;
    for (let i = 0; i < v.length; i += 2) {
      const u = Math.max(0, this.rest[i]! / long - 0.45) / 0.55;
      v[i + 1] = this.rest[i + 1]! + 17 * u ** 1.6 * Math.sin(beat - 4.2 * u);
    }
    this.mesh.geometry.getBuffer("aPosition").update();
  }
}

/** 硬直：弯腰拄着斧柄喘气。手和斧头钉住不动，只有身体和头起伏。 */
class Resting {
  readonly view = new Container();
  readonly axe: Axe;
  readonly crown: Bone;
  readonly mess: Bone;
  private readonly b: Record<"lining" | "droop_l" | "droop_r" | "body" | "head" | "grip" | "hand", Bone>;
  private readonly stars: Bone[];

  constructor(atlas: PartAtlas) {
    const b = (name: string) => new Bone(atlas, name);
    this.axe = new Axe(atlas);
    this.crown = b("crown");
    this.mess = b("mess");
    const p = (this.b = {
      lining: b("skirt"), droop_l: b("droop_l"), droop_r: b("droop_r"), body: b("rest_body"),
      head: b("rest_head"), grip: b("rest_grip"), hand: b("fingers_l"),
    });
    this.stars = [b("dizzy"), b("dizzy"), b("dizzy")];
    this.view.addChild(
      p.lining.node, p.droop_l.node, p.droop_r.node, p.body.node, this.axe.view, p.head.node, p.grip.node, p.hand.node,
      this.crown.node, this.mess.node, ...this.stars.map((s) => s.node),
    );
  }

  pose(clock: number, jolt: number) {
    const pant = Math.sin(clock * 0.0125),
      nod = -6 + 4.5 * Math.sin(clock * 0.0125 - 0.6) - 5 * jolt;
    const droop = 3 * Math.sin(clock * 0.0125 - 1);
    this.b.lining.put(0, -166, 0, 0.89, 1.73);
    this.b.droop_l.put(-65, -81, 23 + droop);
    this.b.droop_r.put(64, -73, -30 - droop);
    // 以握点为准起伏，手不会从柄上滑开。
    const grow = 1 + 0.012 * pant;
    this.b.body.put(-99 + 80, -46 + 36 * grow, 0, 1, grow);
    this.axe.put(-139.5, -12, 230, 0.43);
    const neck = { x: -37, y: -84 - 2.5 * pant };
    this.b.head.put(neck.x, neck.y, nod);
    const on = (dx: number, dy: number) => turn(neck.x, neck.y, nod + 6, dx, dy);
    const crown = on(-14, -140);
    this.crown.put(crown.x, crown.y, nod - 18);
    const mess = on(14, -94);
    this.mess.put(mess.x, mess.y, nod + 20);
    this.b.grip.put(-99, -46, 230, 1, 0.43);
    this.b.hand.put(-99, -46, 50);
    const top = on(-22, -176);
    this.stars.forEach((star, i) => {
      const a = clock * 0.0052 + (i * 2 * Math.PI) / 3;
      const near = 0.72 + 0.14 * Math.sin(a);
      star.put(top.x + 92 * Math.cos(a), top.y + 22 * Math.sin(a), 20 * Math.sin(a * 2), near, near);
    });
  }
}

/** 战败跪坐，斧头脱手落在身前。 */
class Kneeling {
  readonly view = new Container();
  readonly axe: Axe;
  readonly crown: Bone;
  private readonly body: Bone;
  from: Grip = { x: 0, y: 0, angle: 0, length: 1 };

  constructor(atlas: PartAtlas) {
    this.axe = new Axe(atlas);
    this.body = new Bone(atlas, "kneel");
    this.crown = new Bone(atlas, "crown");
    this.view.addChild(this.body.node, this.crown.node, this.axe.view);
  }

  pose(age: number) {
    const drop = Math.min(1, age / 170);
    const sink = 1 + 0.16 * Math.exp(-age / 70) * Math.cos(age * 0.034);
    this.body.put(0, 75, 0, 2 - sink, sink);
    this.crown.put(-25, 75 - 210 * sink, -24);
    // 斧头先慢后快砸下去，落地弹一下。
    const q = drop * drop,
      hop = age > 170 ? 16 * Math.exp(-(age - 170) / 60) * Math.abs(Math.sin((age - 170) * 0.028)) : 0;
    const f = this.from,
      to = (a: number, b: number) => a + (b - a) * q;
    // 就近转到平放，不绕大圈。
    const end = -94 + 360 * Math.round((f.angle + 94) / 360);
    this.axe.put(to(f.x, -164), to(f.y, 132) - hop, to(f.angle, end), to(f.length, 0.77));
  }
}

type Mode = "stand" | "rush" | "rest" | "kneel";

/** 暴走女王 Grok：四套画面只显示一套，图朝左，朝右时整只翻面。只读快照，不影响判定。 */
export class GrokRig {
  readonly view = new Container();
  readonly standing: Standing;
  readonly rushing: Rush;
  readonly resting: Resting;
  readonly kneeling: Kneeling;
  private readonly body = new Container();
  private readonly figure = new Container();
  private readonly surface = new Graphics().rect(-160, -220, 320, 260).fill(0xffffff);
  private readonly rim = outline({ near: [0.86, 0.72, 0.5], far: [0.05, 0.03, 0.07], nearAt: 0.8, farAt: 1.6 });

  id = -1;
  x = 0;
  y = 0;
  mode: Mode = "stand";
  /** 出场后、进入当前动作后、战败后各过了多久。负数表示还没发生。 */
  clock = 0;
  since = 0;
  dying = -1;
  leaving = -1;
  half = false;
  /** 1 朝左，-1 朝右。 */
  face = 1;
  private turned = 1;
  private gait = 0;
  private walk = 0;
  private hurtMs = 0;
  private lag = 0;
  private angle = 0;
  private aiming = false;
  private waveMs = 0;
  private enraged = false;
  readonly jolt = new Spring(31, 0.32);
  private readonly squash = new Spring(24, 0.34);

  constructor(atlas: PartAtlas) {
    this.standing = new Standing(atlas);
    this.rushing = new Rush(atlas);
    this.resting = new Resting(atlas);
    this.kneeling = new Kneeling(atlas);
    this.body.addChild(this.standing.view, this.rushing.view, this.resting.view, this.kneeling.view);
    this.figure.addChild(this.body);
    this.figure.filters = [this.rim];
    this.view.addChild(this.surface, this.figure);
    this.surface.visible = false;
  }

  destroy() {
    this.rim.destroy();
  }

  begin(id: number, x: number, y: number, half: boolean, fresh: boolean) {
    this.id = id;
    this.x = x;
    this.y = y;
    // 半路才看见的（比如从场景预览进来）不再从水里升起。
    this.clock = fresh ? 0 : POSE_MS;
    this.since = this.gait = this.walk = this.hurtMs = this.lag = this.angle = 0;
    this.dying = this.leaving = -1;
    this.mode = "stand";
    this.aiming = this.enraged = false;
    this.waveMs = 0;
    this.jolt.value = this.jolt.speed = this.squash.value = this.squash.speed = 0;
    this.standing.shape = { ...SHAPES.stand };
    this.standing.hold = { ...HOLDS.stand };
    this.half = !half;
    this.crack(half);
    this.set(0, 1, 0);
  }

  private set(flash: number, fade: number, melt: number) {
    Object.assign(this.rim.resources.flashUniforms.uniforms, { uFlash: flash, uFade: fade, uMelt: melt });
  }

  /** 半血换上缺角王冠、缺口斧头和乱发。返回是不是刚刚换的。 */
  private crack(half: boolean) {
    if (half === this.half) return false;
    this.half = half;
    const { standing, rushing, resting, kneeling } = this;
    for (const { axe } of [standing, rushing, resting, kneeling]) axe.wear(half);
    for (const crown of [standing.bones.crown, rushing.crown, resting.crown, kneeling.crown]) crown.wear(half ? "crown_broken" : "crown");
    for (const mess of [standing.bones.mess, rushing.mess, resting.mess]) mess.node.visible = half;
    return true;
  }

  get rising() {
    return this.clock < RISE_MS && this.dying < 0;
  }

  get axe() {
    return { stand: this.standing, rush: this.rushing, rest: this.resting, kneel: this.kneeling }[this.mode].axe;
  }

  /** 斧刃中心在场地里的位置。 */
  get edge() {
    return this.place(this.axe.edge);
  }
  /** 斧刃上缺口的位置，半血时在这里冒火花。 */
  get notch() {
    const { angle } = this.axe.at,
      e = this.axe.edge;
    return this.place(turn(e.x, e.y, angle, 62, -12));
  }
  get crownAt() {
    const s = { stand: this.standing.bones, rush: this.rushing, rest: this.resting, kneel: this.kneeling }[this.mode];
    const { x, y } = s.crown.node.position;
    return this.place({ x: x * 4, y: y * 4 - 20 });
  }
  private place({ x, y }: Spot) {
    const a = this.mode === "rush" ? this.angle : 0;
    const p = turn(0, 0, a / RAD, (x / 4) * this.face, y / 4);
    return { x: this.x + p.x, y: this.y + p.y };
  }

  /** 身体现在的外框，相对圆心。冲锋时随方向转。 */
  get box(): Box {
    if (this.mode === "rush") {
      const [l, t, r, b] = RUSH_BOX;
      const corners = [[l, t], [r, t], [l, b], [r, b]].map(([x, y]) => turn(0, 0, this.angle / RAD, x! * this.face, y!));
      const xs = corners.map((p) => p.x),
        ys = corners.map((p) => p.y);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    if (this.mode === "rest") return BOXES.rest;
    return this.aiming ? BOXES.aim : BOXES.stand;
  }

  hit() {
    if (this.hurtMs > HURT_FACE_MS - JOLT_GAP_MS) return;
    this.hurtMs = HURT_FACE_MS;
    this.jolt.kick(1 - 0.6 * Math.min(1, Math.abs(this.jolt.value)));
  }

  /** 战败：不管正在做什么，立刻松手跪下。 */
  die() {
    const { at } = this.axe;
    const from = { ...at };
    if (this.mode === "rush") {
      // 冲锋的角度带在整只上，换算回没转的坐标，斧头才不会跳。
      const p = turn(0, 0, (this.angle / RAD) * this.face, at.x, at.y);
      Object.assign(from, p, { angle: at.angle + (this.angle / RAD) * this.face });
    }
    this.kneeling.from = from;
    this.mode = "kneel";
    this.dying = this.since = this.hurtMs = 0;
    this.jolt.value = this.jolt.speed = 0;
    this.pose(0);
  }

  throwAxe() {
    this.waveMs = 240;
  }

  /** 返回这一帧是否刚过半血。 */
  update(e: DeepReadonly<EnemyState>, x: number, y: number, dt: number, playerX: number) {
    const step = Math.hypot(x - this.x, y - this.y),
      dx = x - this.x;
    this.x = x;
    this.y = y;
    const mode = e.action === "dash" ? "rush" : e.action === "rest" ? "rest" : "stand";
    this.aiming = e.action === "aim";
    this.enraged = !!e.grokEnraged;
    this.waveMs = Math.max(0, this.waveMs - dt);
    const slam = this.aiming && e.bossSkill === "grok_slam";
    if (mode !== this.mode) {
      if (mode === "stand") {
        // 从拄斧的姿势站起来，斧头从地里拔出来接着拖。
        this.standing.shape = { ...SHAPES.aim };
        this.standing.hold = { ...this.axe.at, left: 1, right: 1, down: 60 };
      }
      this.mode = mode;
      this.since = 0;
      this.squash.value = 0;
      this.squash.speed = 0;
      this.squash.kick(mode === "rest" ? 1 : mode === "stand" ? -0.5 : 0);
    } else this.since += dt;

    // 动作带方向时按方向翻面，否则朝着主角；正上正下和贴得很近时保持原样，不来回翻。
    const toward = mode === "stand" && !this.aiming ? (Math.abs(playerX - x) > 12 ? playerX - x : 0) : Math.abs(e.dirX) > 0.02 ? e.dirX : 0;
    if (toward) this.face = toward < 0 ? 1 : -1;
    if (this.clock === 0 || mode !== "stand" || this.aiming) this.turned = this.face;
    else this.turned = Math.max(-1, Math.min(1, this.turned + (Math.sign(this.face - this.turned) * dt) / 45));
    this.angle = mode === "rush" ? Math.atan2(-e.dirY, -e.dirX * this.face) * this.face : 0;

    this.clock += dt;
    this.hurtMs = Math.max(0, this.hurtMs - dt);
    this.jolt.follow(0, dt);
    this.squash.follow(0, dt);
    const pace = dt && mode === "stand" && !this.aiming ? Math.min(1, step / dt / 0.06) : 0;
    if (dt) this.walk = approach(this.walk, pace, dt, 90);
    if (step < 60 && mode === "stand") this.gait += step / STRIDE;
    if (dt) this.lag = approach(this.lag, Math.max(-7, Math.min(7, ((dx * this.face) / dt) * 55)), dt, 130);

    if (slam) {
      // 双手过肩，最后六帧向前劈落。斧刃和手指仍由同一根柄定位。
      const swing = ease(Math.max(0, Math.min(1, (6 - e.actionTicks) / 6)));
      this.standing.settle(SHAPES.stand, HOLDS.stand, dt, 60);
      this.standing.hold = { x:-94-55*swing, y:-229+218*swing, angle:-12-128*swing,
        length:1, left:1, right:1, down:88 };
    } else if (this.waveMs && e.action === "move") {
      const swing = 1-this.waveMs/240;
      this.standing.settle(SHAPES.walk, {x:-139,y:-150+100*swing,angle:-36-117*swing,
        length:1,left:1,right:1,down:95},dt,35);
    } else if (this.aiming) this.standing.settle(SHAPES.aim, aimHold(e.dirX * this.face, e.dirY), dt, 55);
    else if (this.clock < POSE_MS) this.standing.settle(SHAPES.stand, HOLDS.stand, dt, 60);
    else this.standing.settle(SHAPES.walk, HOLDS.walk, dt, 70);
    const behind = this.standing.hold.angle < 60 && this.clock >= POSE_MS;
    const up = this.aiming && !slam && e.dirY < -0.6;
    this.standing.layer(slam ? e.actionTicks > 6 : up || (!this.aiming && !this.waveMs && this.clock >= POSE_MS) || (behind && !this.waveMs), up);
    const crossed = this.crack(e.hp <= e.maxHp / 2);
    // 冲出去前的最后一下往后收。
    const wind = this.aiming ? ease(Math.max(0, Math.min(1, (9 - e.actionTicks) / 9))) : 0;
    this.pose(wind);
    return crossed;
  }

  /** 战败和波末撤走，状态里已经没有它了。 */
  linger(dt: number) {
    this.since += dt;
    if (this.dying >= 0) this.dying += dt;
    else this.leaving += dt;
    this.pose(0);
  }

  private pose(wind: number) {
    const { standing, rushing, resting, kneeling, mode, body } = this;
    standing.view.visible = mode === "stand";
    rushing.view.visible = mode === "rush";
    resting.view.visible = mode === "rest";
    kneeling.view.visible = mode === "kneel";
    this.view.position.set(this.x, this.y);
    const jolt = this.jolt.value;
    // 转身像翻纸片，中间不完全压扁。
    const flat = mode === "stand" ? Math.sign(this.turned || this.face) * Math.max(0.35, Math.abs(this.turned)) : this.face;
    const press = 0.1 * this.squash.value;
    body.scale.set(flat * (1 + press), 1 - press);
    // 以脚底为准压扁。
    body.position.set(0, mode === "rush" ? 0 : 40 * press);
    body.rotation = 0;
    let sunk = 0;
    if (mode === "stand") {
      const face = this.hurtMs > 0 ? "hurt" : this.half || this.enraged ? "rage" : this.aiming ? "focus" : this.clock % 2700 > 2580 ? "blink" : "head";
      standing.bones.face.wear(face);
      // 柄尾离水面一截，站稳那一下顿到地上。
      const lift = this.clock < RISE_MS ? 44 : 44 * Math.max(0, 1 - (this.clock - RISE_MS) / 50) ** 2;
      standing.pose({
        gait: this.gait, walk: this.walk, clock: this.clock, jolt, lag: this.lag,
        lift: this.clock < POSE_MS ? lift : 0, back: 16 * wind,
      });
      if (this.rising) {
        const q = this.clock / RISE_MS - 1;
        sunk = 152 * -(2 * q ** 3 + q ** 2);
      }
    } else if (mode === "rush") {
      rushing.pose(this.since);
      body.rotation = this.angle;
      const stretch = 0.1 * Math.exp(-this.since / 70);
      body.scale.set(this.face * (1 + stretch), 1 - stretch);
    } else if (mode === "rest") resting.pose(this.since, jolt);
    else kneeling.pose(this.dying);
    this.figure.y = sunk;
    this.surface.visible = this.rising;
    this.figure.mask = this.rising ? this.surface : null;
    const flash = this.hurtMs > 0 ? 0.35 * Math.max(0, 1 - (HURT_FACE_MS - this.hurtMs) / FLASH_MS) : 0;
    this.set(
      flash,
      this.leaving >= 0 ? 0.8 * Math.max(0, 1 - this.leaving / LEAVE_MS) : 1,
      this.dying > MELT_AT ? Math.min(1, (this.dying - MELT_AT) / MELT_MS) : 0,
    );
  }
}
