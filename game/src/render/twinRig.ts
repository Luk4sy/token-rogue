import { exhausted } from "./twinPhase";
import { Container, Graphics, MeshPlane } from "pixi.js";
import type { DeepReadonly, EnemyState } from "../contract/types";
import { approach, Bone, type Box, turn } from "./grokRig";
import { outline } from "./outline";
import type { PartAtlas } from "./partAtlas";
import { Spring } from "./spring";
import { isEnemyPreFiring, PRE_FIRE_WINDUP_TICKS } from "./visualModel";

const RAD = Math.PI / 180;
/** 出水、甩开袖子站稳用时。 */
export const TWIN_RISE_MS = 250;
/** 站稳后停一下才开始飘。 */
const POSE_MS = 400;
/** 搭档没了以后愣这么久。 */
export const CANCEL_MS = 200;
/** 连续挨打时最快隔这么久抖一次。 */
const JOLT_GAP_MS = 150;
const HURT_MS = 190;
const FLASH_MS = 95;
/** 开火以后手再举一小会儿。 */
const RECOIL_MS = 110;
/** 战败跪下后，从什么时候开始沉、什么时候沉完。 */
export const SINK_AT = 200;
export const TWIN_DEATH_MS = 600;
export const TWIN_LEAVE_MS = 440;

/** 身体外框，相对判定圆心，不算星刃。 */
const STAND_BOX: Box = [-46, -85, 46, 41];
const AIM_BOX: Box = [-49, -76, 49, 41];
/** 飞扑，朝左时。 */
const DASH_BOX: Box = [-47, -45, 84, 40];

/** 姿势数字和图集的 poses 相同：四分之一逻辑像素，原点是判定圆心，脸朝左。 */
const STAND = {
  /** 腰以上整体高低，头偏多少、歪多少。 */
  dy: 0, hx: 0, tilt: 0,
  /** 星刃：相邻夹角、横纵半径、大小。 */
  spread: 29, rx: 214, ry: 197, bladeW: 0.85, bladeH: 1,
  tail: 0, tailW: 0.91, hairW: 0.92, hairH: 1, boot: 0, bootH: 1, gown: 0.91, ear: 1.35,
  /** 肩宽，左右上臂的角度和长度，袖口再折多少、多长。 */
  shoulder: 45, armL: 31, armR: -31, longL: 1, longR: 1, cuffL: 0, cuffR: 0, sleeveL: 0.86, sleeveR: 0.86,
};
export type TwinShape = typeof STAND;
export const TWIN_SHAPES = {
  stand: STAND,
  glide: { ...STAND, dy: -12, tail: 8, boot: 10, armL: 6, armR: -56, cuffL: -10, cuffR: -10 },
  fire: { ...STAND, spread: 22, tailW: 0.63, hairW: 0.84, armL: 132, armR: -94, longL: 1.87, longR: 1.23, cuffL: -14, cuffR: -3, sleeveL: 0.97 },
  aim: {
    ...STAND, dy: 54, hx: -19, tilt: -5, rx: 192, ry: 143, bladeW: 0.69, bladeH: 0.76, hairH: 0.83, bootH: 0.8, gown: 0.68, ear: 1.1,
    shoulder: 55, armL: 12, armR: -12, cuffL: -55, cuffR: 55, sleeveL: 0.93, sleeveR: 0.93,
  },
} satisfies Record<string, TwinShape>;

/** 在姿势上叠加的小动作，全为 0 就是图集里的姿势。 */
export interface Sway {
  /** 上下飘。 */
  bob: number;
  /** 头发、尾巴和袖子向后甩。 */
  lag: number;
  /** 挨打 0 到 1。 */
  hurt: number;
  clock: number;
  /** 飘动幅度 0 到 1。 */
  live: number;
}
export const STILL: Sway = { bob: 0, lag: 0, hurt: 0, clock: 0, live: 0 };

const sides = [-1, 1] as const;

/** 站、飘、举手、抱袖共用的一副骨架。 */
class Figure {
  readonly view = new Container();
  shape: TwinShape = { ...TWIN_SHAPES.aim };
  readonly blades: Bone[];
  readonly pin: Bone;
  readonly face: Bone;
  readonly wild: Bone[];
  /** 举高那只手的掌心。 */
  palm = { x: 0, y: 0 };
  private readonly b: Record<"tail" | "gown" | "curl" | "head", Bone>;
  private readonly pairs: Record<"hair" | "boot" | "arm" | "cuff" | "ear", [Bone, Bone]>;
  private readonly stars: Bone[];

  constructor(atlas: PartAtlas, private readonly name: string) {
    const b = (part: string) => new Bone(atlas, part);
    const own = (part: string) => b(`${name}_${part}`);
    const two = (part: string): [Bone, Bone] => [b(part), b(part)];
    this.blades = Array.from({ length: 7 }, () => own("blade"));
    this.b = { tail: own("tail"), gown: b("gown"), curl: own("curl"), head: own("smirk") };
    this.pairs = { hair: two(name + "_hair"), boot: two("boot"), arm: two(name + "_arm"), cuff: two(name + "_cuff"), ear: two(name + "_ear") };
    this.stars = name === "pink" ? two("cuff_star") : [];
    this.face = own("focus");
    this.wild = [own("curl"), own("curl")];
    this.pin = b("pin");
    const { hair, boot, arm, cuff, ear } = this.pairs;
    const order = [
      ...this.blades, this.b.tail, hair[0], boot[0], hair[1], boot[1], this.b.gown,
      ...sides.flatMap((_, i) => [arm[i]!, cuff[i]!, ...(this.stars[i] ? [this.stars[i]] : [])]),
      ...ear, this.b.curl, this.b.head, this.face, ...this.wild, this.pin,
    ];
    this.view.addChild(...order.map((v) => v.node));
  }

  settle(shape: TwinShape, ms: number, tau: number) {
    for (const k of Object.keys(shape) as (keyof TwinShape)[]) this.shape[k] = approach(this.shape[k], shape[k], ms, tau);
  }

  /** 表情块盖在笑脸上，null 就是笑脸。 */
  look(face: string | null) {
    this.face.node.visible = !!face;
    if (face) this.face.wear(`${this.name}_${face}`);
  }

  tired = false;

  pose({ bob, lag, hurt, clock, live }: Sway) {
    const s = this.shape,
      { b, pairs } = this;
    const wave = (speed: number, shift: number) => live * Math.sin(clock * speed + shift);
    const dy = s.dy + bob,
      sway = 3 * wave(0.0034, -1) + lag;
    this.blades.forEach((blade, i) => {
      const a = (i - 3) * s.spread;
      // 每枚各自上下浮，像挂在水里。
      const drift = 5 * wave(0.0031, i * 0.9);
      blade.node.alpha = this.tired ? 0.5 : 1;
      if (this.tired) {
        blade.put((i-3)*70, -65+drift+Math.abs(i-3)*18, 180-a*0.28, s.bladeW, s.bladeH);
        return;
      }
      blade.put(
        Math.sin(a * RAD) * s.rx + 0.8 * lag, -174 + dy - (s.ry + drift) * Math.cos(a * RAD), a + 4 * wave(0.0023, i * 1.7), s.bladeW, s.bladeH,
      );
    });
    b.tail.put(65, 43 + bob, s.tail + 5 * wave(0.0042, 0) + lag, s.tailW, 1.22);
    b.gown.put(0, -27 + dy, 0.5 * lag, 1, s.gown);

    const hx = s.hx,
      hy = -99 + dy + 5 * hurt,
      tilt = s.tilt - 10 * hurt + 1.2 * wave(0.0034, -0.6);
    const on = (x: number, y: number) => turn(hx, hy, tilt, x, y);
    sides.forEach((side, i) => {
      pairs.hair[i]!.put(hx * 0.5 - side * 3, -184 + dy, sway, -side * s.hairW, s.hairH);
      pairs.boot[i]!.put(side * 56, 36 + s.dy * 0.45 + bob, -side * s.boot + 3 * wave(0.0034, side), -side, s.bootH);
      const [arm, long, fold, sleeve] = side < 0 ? [s.armL, s.longL, s.cuffL, s.sleeveL] : [s.armR, s.longR, s.cuffR, s.sleeveR];
      const x = side * s.shoulder,
        y = -74 + dy;
      const a = arm + 0.7 * lag + 1.5 * wave(0.0034, side) - side * 14 * hurt;
      pairs.arm[i]!.put(x, y, a, -side, long);
      const elbow = turn(x, y, a, 0, 44 * long),
        // 袖口比胳膊慢半拍。
        c = a + fold + 0.8 * lag + 2.5 * wave(0.0034, side - 1);
      pairs.cuff[i]!.put(elbow.x, elbow.y, c, -side, sleeve);
      const mark = turn(elbow.x, elbow.y, c, 0, 24);
      this.stars[i]?.put(mark.x, mark.y, c);
      if (side < 0) this.palm = turn(elbow.x, elbow.y, c, 0, 76 * sleeve);
      const ear = on(side * 66, -139);
      pairs.ear[i]!.put(ear.x, ear.y, tilt + side * (5 + 56 * hurt), side, s.ear);
    });
    const spot = (bone: Bone, x: number, y: number, a = 0, wide = 1, tall = 1) => {
      const p = on(x, y);
      bone.put(p.x, p.y, tilt + a, wide, tall);
    };
    spot(b.curl, -5, -153, 1.4 * sway - 10 * hurt);
    spot(b.head, 0, 0);
    spot(this.face, 0, 0);
    spot(this.wild[0]!, -105, -54, -67, 0.6, 0.56);
    spot(this.wild[1]!, 117, -65, 65, -0.63, 0.61);
    spot(this.pin, 95, -114);
  }
}

/** 飞扑：整身一张图，头和手不动，尾巴裙摆往后甩，星刃收在身后。 */
class Leap {
  readonly view = new Container();
  readonly blades: Bone[];
  readonly pin: Bone;
  private readonly mesh: MeshPlane;
  private readonly rest: Float32Array;

  constructor(atlas: PartAtlas, name: string) {
    this.blades = Array.from({ length: 4 }, () => new Bone(atlas, name + "_blade"));
    const texture = atlas.textures[name + "_dash"]!,
      anchor = atlas.anchor(name + "_dash");
    this.mesh = new MeshPlane({ texture, verticesX: 13, verticesY: 4 });
    this.mesh.pivot.set(anchor.x * texture.width, anchor.y * texture.height);
    this.mesh.position.set(11 / 4, 6 / 4);
    this.mesh.scale.set(0.25, 0.25 * 1.08);
    this.rest = this.mesh.geometry.positions.slice();
    this.pin = new Bone(atlas, "pin_broken");
    const pin = atlas.joint(name + "_dash", "pin");
    this.pin.put(11 + pin.x * 4, 6 + pin.y * 4 * 1.08, 0, 0.8, 0.8);
    this.view.addChild(...this.blades.map((v) => v.node), this.mesh, this.pin.node);
  }

  pose(clock: number) {
    const beat = clock * 0.03;
    this.blades.forEach((blade, i) => blade.put(301 + i * 55, -86 + 40 * i + 6 * Math.sin(beat - i), 90, 0.56, 1));
    const v = this.mesh.geometry.positions,
      long = this.mesh.texture.width;
    for (let i = 0; i < v.length; i += 2) {
      const u = Math.max(0, this.rest[i]! / long - 0.45) / 0.55;
      v[i + 1] = this.rest[i + 1]! + 12 * u ** 1.6 * Math.sin(beat - 4 * u);
    }
    this.mesh.geometry.getBuffer("aPosition").update();
  }
}

type Mode = "stand" | "dash" | "kneel";

/** 黑心双子中的一只。颜色在创建时定死，之后不管朝向、血量和另一只的死活都不换。只读快照，不影响判定。 */
export class TwinRig {
  readonly view = new Container();
  readonly figure: Figure;
  readonly leap: Leap;
  readonly kneel: Bone;
  readonly jolt = new Spring(31, 0.32);
  private readonly body = new Container();
  private readonly whole = new Container();
  private readonly surface = new Graphics().rect(-110, -200, 220, 240).fill(0xffffff);
  private readonly rim;

  id = -1;
  x = 0;
  y = 0;
  mode: Mode = "stand";
  clock = 0;
  since = 0;
  /** 战败、撤走后各过了多久，负数表示没发生。 */
  dying = -1;
  leaving = -1;
  half = false;
  /** 1 朝左，-1 朝右。 */
  face = 1;
  /** 还要愣多久。 */
  dazed = 0;
  aiming = false;
  /** 两只站到同一处时画面左右错开一点，只挪图，判定圈不动。 */
  nudge = 0;
  /** 开火预备 0 到 1，不在预备时为 0。 */
  windup = 0;
  private turned = 1;
  private hurtMs = 0;
  private recoil = 0;
  private lag = 0;
  private angle = 0;

  constructor(
    atlas: PartAtlas,
    /** 0 号金，1 号紫粉。 */
    readonly index: number,
  ) {
    const name = index === 1 ? "pink" : "gold";
    this.figure = new Figure(atlas, name);
    this.leap = new Leap(atlas, name);
    this.kneel = new Bone(atlas, name + "_kneel");
    this.kneel.put(4, 0);
    // 各描各的颜色，两只叠在一起时也分得开。
    this.rim = outline({ near: index === 1 ? [0.97, 0.7, 1] : [1, 0.9, 0.58], far: [0.07, 0.03, 0.09], nearAt: 0.8, farAt: 1.6 });
    this.body.addChild(this.figure.view, this.leap.view, this.kneel.node);
    this.whole.addChild(this.body);
    this.whole.filters = [this.rim];
    this.view.addChild(this.surface, this.whole);
    this.view.visible = this.surface.visible = false;
  }

  destroy() {
    this.rim.destroy();
  }

  begin(id: number, x: number, y: number, half: boolean, fresh: boolean) {
    Object.assign(this, { id, x, y, mode: "stand", clock: fresh ? 0 : POSE_MS, dying: -1, leaving: -1, aiming: false });
    this.nudge = this.since = this.dazed = this.windup = this.hurtMs = this.recoil = this.lag = this.angle = 0;
    this.jolt.value = this.jolt.speed = 0;
    this.figure.tired = false;
    this.figure.shape = { ...(fresh ? TWIN_SHAPES.aim : TWIN_SHAPES.glide) };
    this.half = !half;
    this.crack(half);
  }

  /** 半血换裂星刃、裂发饰和乱发，颜色不变。返回是不是刚刚换的。 */
  private crack(half: boolean) {
    if (half === this.half) return false;
    this.half = half;
    const name = this.index === 1 ? "pink" : "gold";
    for (const blade of [...this.figure.blades, ...this.leap.blades]) blade.wear(name + (half ? "_blade_broken" : "_blade"));
    this.figure.pin.wear(half ? "pin_broken" : "pin");
    this.leap.pin.node.visible = half;
    for (const curl of this.figure.wild) curl.node.visible = half;
    return true;
  }

  get rising() {
    return this.clock < TWIN_RISE_MS && this.dying < 0;
  }
  /** 掌心在场地里的位置。 */
  get palm() {
    return this.place(this.figure.palm);
  }
  /** 发饰在场地里的位置，过半血时从这里崩碎片。 */
  get pinAt() {
    const { x, y } = (this.mode === "dash" ? this.leap.pin : this.figure.pin).node.position;
    return this.place({ x: x * 4, y: y * 4 });
  }
  private place({ x, y }: { x: number; y: number }) {
    const p = turn(0, 0, this.mode === "dash" ? this.angle / RAD : 0, (x / 4) * this.face, y / 4);
    return { x: this.x + p.x, y: this.y + p.y };
  }

  /** 身体现在的外框，相对圆心。 */
  get box(): Box {
    if (this.mode !== "dash") return this.aiming || this.figure.tired ? AIM_BOX : STAND_BOX;
    const [l, t, r, b] = DASH_BOX;
    const corners = [[l, t], [r, t], [l, b], [r, b]].map(([x, y]) => turn(0, 0, this.angle / RAD, x! * this.face, y!));
    const xs = corners.map((p) => p.x),
      ys = corners.map((p) => p.y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }

  hit() {
    if (this.hurtMs > HURT_MS - JOLT_GAP_MS) return;
    this.hurtMs = HURT_MS;
    this.jolt.kick(1 - 0.6 * Math.min(1, Math.abs(this.jolt.value)));
  }

  fire() {
    this.recoil = RECOIL_MS;
  }

  die() {
    this.mode = "kneel";
    this.dying = this.since = this.hurtMs = this.windup = 0;
    this.pose();
  }

  /** 返回这一帧是否刚过半血。 */
  update(e: DeepReadonly<EnemyState>, x: number, y: number, dt: number, playerX: number) {
    const dx = x - this.x;
    this.x = x;
    this.y = y;
    const mode = e.action === "dash" ? "dash" : "stand",
      aiming = e.action === "aim";
    // 抱着袖子没等到飞扑就松开了：搭档没了，愣一下。
    if (this.aiming && !aiming && mode === "stand") this.dazed = CANCEL_MS;
    if (mode !== this.mode) {
      // 飞扑落地从抱袖的样子展开。
      if (mode === "stand") this.figure.shape = { ...TWIN_SHAPES.aim };
      this.mode = mode;
      this.since = 0;
    } else this.since += dt;
    this.aiming = aiming;
    this.figure.tired = exhausted(e);
    this.windup = !this.figure.tired && isEnemyPreFiring(e) ? 1 - (e.shotCooldownTicks - 1) / PRE_FIRE_WINDUP_TICKS : 0;

    // 抱袖和飞扑看着对方，平时看着主角；正上正下时保持原样，不来回翻。
    const locked = aiming || mode === "dash";
    const toward = locked ? (Math.abs(e.dirX) > 0.02 ? e.dirX : 0) : Math.abs(playerX - x) > 12 ? playerX - x : 0;
    if (toward) this.face = toward < 0 ? 1 : -1;
    if (this.clock === 0 || locked) this.turned = this.face;
    else this.turned = Math.max(-1, Math.min(1, this.turned + (Math.sign(this.face - this.turned) * dt) / 45));
    this.angle = mode === "dash" && (e.dirX || e.dirY) ? Math.atan2(-e.dirY, -e.dirX * this.face) * this.face : 0;

    this.clock += dt;
    this.hurtMs = Math.max(0, this.hurtMs - dt);
    this.dazed = Math.max(0, this.dazed - dt);
    this.recoil = Math.max(0, this.recoil - dt);
    this.jolt.follow(0, dt);
    if (dt) this.lag = approach(this.lag, mode === "dash" ? 0 : Math.max(-9, Math.min(9, ((-dx * this.face) / dt) * 80)), dt, 160);

    const { figure } = this;
    if (figure.tired) figure.shape = { ...TWIN_SHAPES.aim, tilt: -12 };
    else if (aiming) figure.settle(TWIN_SHAPES.aim, dt, 55);
    else if (this.windup || this.recoil) figure.settle(TWIN_SHAPES.fire, dt, 45);
    else if (this.clock < POSE_MS || this.dazed) figure.settle(TWIN_SHAPES.stand, dt, 50);
    else figure.settle(TWIN_SHAPES.glide, dt, 80);
    const crossed = this.crack(e.hp <= e.maxHp / 2);
    this.pose();
    return crossed;
  }

  /** 战败和波末撤走，状态里已经没有它了。 */
  linger(dt: number) {
    this.since += dt;
    if (this.dying >= 0) this.dying += dt;
    else this.leaving += dt;
    this.pose();
  }

  private pose() {
    const { figure, leap, kneel, mode, body } = this;
    figure.view.visible = mode === "stand";
    leap.view.visible = mode === "dash";
    kneel.node.visible = mode === "kneel";
    this.view.position.set(this.x + this.nudge, this.y);
    const flat = mode === "stand" ? Math.sign(this.turned || this.face) * Math.max(0.35, Math.abs(this.turned)) : this.face;
    body.scale.set(flat, 1);
    body.position.set(0, 0);
    body.rotation = 0;
    let sunk = 0;
    if (mode === "stand") {
      figure.look(this.hurtMs > 0 ? "hurt" : this.dazed || figure.tired ? "shock" : this.half || this.aiming ? "focus" : null);
      const live = this.aiming ? 0.35 : 1;
      figure.pose({
        // 两只错开半拍，不会一起上下。
        bob: 6 * live * Math.sin(this.clock * 0.0034 + this.index * Math.PI),
        lag: this.lag, hurt: Math.max(-0.3, Math.min(1, this.jolt.value)), clock: this.clock + this.index * 700, live,
      });
      if (this.rising) {
        const q = this.clock / TWIN_RISE_MS - 1;
        sunk = 130 * -(2 * q ** 3 + q ** 2);
      }
    } else if (mode === "dash") {
      leap.pose(this.since);
      body.rotation = this.angle;
      const stretch = 0.1 * Math.exp(-this.since / 70);
      body.scale.set(this.face * (1 + stretch), 1 - stretch);
    } else {
      const press = 0.14 * Math.exp(-this.dying / 70) * Math.cos(this.dying * 0.034);
      body.scale.set(this.face * (1 + press), 1 - press);
      body.position.y = 40 * press;
      sunk = 90 * Math.max(0, Math.min(1, (this.dying - SINK_AT) / (TWIN_DEATH_MS - SINK_AT))) ** 1.6;
    }
    this.whole.y = sunk;
    this.surface.visible = this.rising || sunk > 0;
    this.whole.mask = this.surface.visible ? this.surface : null;
    const flash = this.hurtMs > 0 ? 0.35 * Math.max(0, 1 - (HURT_MS - this.hurtMs) / FLASH_MS) : 0;
    Object.assign(this.rim.resources.flashUniforms.uniforms, {
      // 开火前身体慢慢变亮。
      uFlash: Math.max(flash, 0.12 * this.windup),
      uFade: this.leaving >= 0 ? 0.8 * Math.max(0, 1 - this.leaving / TWIN_LEAVE_MS) : 1,
    });
  }
}
