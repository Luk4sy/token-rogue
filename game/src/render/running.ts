import { Container, MeshPlane, type Texture } from "pixi.js";
import { knee, sampleStep } from "./gait";
import type { HeroMotion } from "./heroMotion";
import { SoftPart } from "./softPart";

// 同一张连续网格跨越两段骨骼，平滑混合关节附近的顶点权重。
// 以肢体轴为纵向，袖子和腿的原图方向相差 90°。
class Skin extends MeshPlane {
  constructor(
    texture: Texture,
    private arm = false,
  ) {
    super({ texture, verticesX: arm ? 19 : 5, verticesY: arm ? 5 : 19 });
  }

  /** 图集里两块同样大小的图互换时，Pixi 不会重算贴图坐标，要手动通知。 */
  wear(texture: Texture) {
    if (this.texture === texture) return;
    this.texture = texture;
    this.geometry.getBuffer("aUV").update();
  }

  stand(x: number, y: number, bent: boolean) {
    const v = this.geometry.positions;
    for (let i = 0; i < v.length; i += 2) {
      const k = i / 2,
        t = Math.floor(k / 5) / 18;
      v[i] = x + ((k % 5) / 4 - (bent ? 0.68 : 0.36)) * (bent ? 22 : 18);
      v[i + 1] = y + (t - 0.8) * 37;
    }
    this.geometry.getBuffer("aPosition").update();
  }

  deform(x: number, y: number, jx: number, jy: number, ex: number, ey: number, angle: number) {
    const v = this.geometry.positions;
    const arm = this.arm;
    const m = arm ? 0.49 : 0.48,
      end = arm ? 0.86 : 0.81;
    const start = arm ? 0.21 : 0.12;
    const a = Math.atan2(jy - y, jx - x),
      b = Math.atan2(ey - jy, ex - jx);
    for (let i = 0; i < v.length; i += 2) {
      const k = i / 2;
      const t = arm ? 1 - (k % 19) / 18 : Math.floor(k / 5) / 18;
      const cross = arm ? Math.floor(k / 19) / 4 : (k % 5) / 4;
      const weight = Math.min(1, Math.max(0, (t - m + 0.12) / 0.24));
      const p = (t - start) / (m - start),
        q = (t - m) / (end - m);
      const tip = Math.max(0, t - end) * (arm ? 37 : 44);
      const tx = t > end ? ex + tip * Math.cos(angle) : jx + (ex - jx) * q;
      const ty = t > end ? ey + tip * Math.sin(angle) : jy + (ey - jy) * q;
      const u = t > end ? angle : b;
      const width = arm ? (cross - 0.5) * -17 : (cross - 0.64) * -18;
      v[i] = (1 - weight) * (x + (jx - x) * p - width * Math.sin(a)) + weight * (tx - width * Math.sin(u));
      v[i + 1] = (1 - weight) * (y + (jy - y) * p + width * Math.cos(a)) + weight * (ty + width * Math.cos(u));
    }
    this.geometry.getBuffer("aPosition").update();
  }
}

type Parts = Record<"stand" | "support" | "bent" | "leg_l" | "arm_l_fist" | "arm_l", Texture>;
export class Running {
  readonly view = new Container();
  readonly lower = new Container();

  palmX = 0;
  palmY = 0;
  private readonly legs: Skin[];
  private readonly arms: Skin[];

  private readonly dress: SoftPart;

  constructor(private parts: Parts) {
    this.legs = [new Skin(parts.leg_l), new Skin(parts.leg_l)];
    this.arms = [new Skin(parts.arm_l_fist, true), new Skin(parts.arm_l_fist, true)];

    this.dress = new SoftPart(parts.stand, "skirt");
    this.dress.pivot.set(163, 97);
    this.legs[0]!.tint = 0xf4f5ff;
    this.arms[0]!.tint = 0xeff3ff;
    this.lower.addChild(...this.legs);
    this.view.addChild(this.arms[0]!, this.dress, this.arms[1]!);
  }

  /** 上一帧实际画出的脚踝和手臂，换步态或翻身时从这里接。 */
  readonly limbs = [0, 1].map(() => ({ x: 0, y: 29, foot: 0, upper: 0, lower: 0 }));
  /** 目标姿势突变时留下的差值，很快衰减到零。 */
  private readonly carry = [0, 1].map(() => ({ x: 0, y: 0, foot: 0, upper: 0, lower: 0 }));
  private flip = 0;
  private moving = false;
  private clock = 0;

  /** 新一局从头站好，不从上一局的手脚位置滑过来。 */
  reset() {
    this.flip = this.clock = 0;
    this.moving = false;
    for (const limb of this.limbs) Object.assign(limb, { x: 0, y: 29, foot: 0, upper: 0, lower: 0 });
    for (const gap of this.carry) Object.assign(gap, { x: 0, y: 0, foot: 0, upper: 0, lower: 0 });
  }

  draw(m: HeroMotion, weight: number) {
    const near = sampleStep(m.stride),
      far = sampleStep(m.stride + 0.5);
    const rest = 1 - m.dive;
    const lean = m.ahead(m.lean);
    const hip = near.hip * weight * (0.6 + 0.4 * m.reach) + m.crouch.value + m.dive * 5;
    const reach = m.fire * (0.72 + 0.28 * Math.min(1.2, m.thrust.value));
    const sign = m.rear ? 0.45 : -1;
    const recoil = m.recoil.value * (m.shotAge < 900 ? 1 : 0);
    const hurt = m.hurt.value * m.knock * m.flip;
    const upright = (1 - weight) * rest;
    const standing = upright > 0.89;
    const farIndex = standing ? 1 : 0;
    if (this.view.getChildIndex(this.arms[0]!) !== farIndex) this.view.setChildIndex(this.arms[0]!, farIndex);

    // 胯跟腿走，肩晚一点反着拧，两头错开才像在用腰。
    const hips = near.swing * weight,
      chest = sampleStep(m.stride - 0.035).swing * weight;
    this.dress.position.set(
      -4 * lean + hips * 1.6 + 2.2 * recoil + sign * reach * 3 + hurt * 2,
      hip - 5 + upright * 3,
    );
    this.dress.rotation = -0.11 * lean + chest * 0.05 + 0.1 * recoil + sign * reach * 0.11 + hurt * 0.1;
    this.dress.scale.set(
      (0.17 + upright * 0.019 + hip * 0.0017) * (1 - 0.44 * m.dive),
      0.16 + upright * 0.033 - hip * 0.002,
    );
    const drag = m.ahead(m.skirt);
    this.dress.bend(
      26 * drag + 10 * drag * weight,
      -6 - 12 * weight - 8 * Math.abs(near.swing) * weight - 16 * Math.abs(drag - weight),
      3 + 15 * m.flutter,
      m.wave - 0.6,
      13 * chest,
    );

    const dt = Math.max(0, m.clock - this.clock);
    this.clock = m.clock;
    const mirrored = this.flip !== 0 && this.flip !== m.flip;
    const rebase = this.flip !== 0 && (mirrored || this.moving !== m.moving);
    this.flip = m.flip;
    this.moving = m.moving;
    // 停步时悬空的脚先落地承重，另一只再挪过来。起跑则两脚同时进入步态。
    const airborne = near.y < far.y ? 1 : 0;
    for (let i = 0; i < 2; i++) {
      const leg = i ? near : far;
      const last = this.limbs[i]!,
        carry = this.carry[i]!;
      const home = i === m.front ? -14 : 14;
      const blend = m.moving
        ? weight
        : Math.min(1, Math.max(0, i === airborne ? (weight - 0.42) / 0.58 : weight / 0.62));
      const lift = m.moving ? 0 : 5 * Math.sin(Math.PI * blend);
      const ax = (leg.x * m.reach * blend + home * (1 - blend)) * rest + (i ? 6 : 17) * m.dive;
      const ay = (leg.y * blend + 29 * (1 - blend) - lift) * rest + 34 * m.dive;
      const turnFoot = leg.foot * blend;

      const arm = sampleStep(m.stride + (i ? 0 : 0.5) - 0.02);
      const swing = arm.swing * weight;
      // 前臂比上臂晚半拍，肘像有重量一样甩过去。
      const bend = sampleStep(m.stride + (i ? 0 : 0.5) - 0.07).bend + 0.16 * (arm.swing - leg.swing);
      const upper = (i ? 0.5 : 2.64) * (1 - weight) + 1.31 * weight - swing * 1.2;
      const lower = upper + bend * weight + (i ? 1.98 : -1.98) * (1 - weight);

      if (rebase) {
        // 镜像后同一处地面在局部坐标里正负相反，再扣掉身体这一帧走过的距离。
        const side = mirrored ? -1 : 1;
        carry.x = side * last.x - m.stepX * m.flip - ax;
        carry.y = last.y - ay;
        carry.foot = (mirrored ? 0.4 : 1) * last.foot - turnFoot;
        carry.upper = wrap((mirrored ? Math.PI - last.upper : last.upper) - upper);
        carry.lower = wrap((mirrored ? Math.PI - last.lower : last.lower) - lower);
      }
      const fade = Math.exp(-dt / 38),
        ease = Math.exp(-dt / 48);
      if (!rebase) {
        carry.x *= fade;
        carry.y *= fade;
        carry.foot *= fade;
        carry.upper *= ease;
        carry.lower *= ease;
      }
      const fx = (last.x = ax + carry.x * rest),
        fy = (last.y = Math.min(ay + carry.y * rest, 34));
      last.foot = turnFoot + carry.foot;
      last.upper = upper + carry.upper;
      last.lower = lower + carry.lower;

      // 骨盆随支撑腿左右起伏，两侧反相。
      const x = (i ? 2 : -2) + leg.swing * 2 * weight + hurt * 1.5;
      const k = knee(x, hip - 1.5 * leg.swing * weight, fx, fy);
      k.x = k.x * weight + (1 - weight) * (fx + (x - fx) * 0.25);
      const foot = this.legs[i]!;
      const bent = i !== m.front;
      const stocking = standing ? (bent ? this.parts.bent : this.parts.support) : this.parts.leg_l;
      foot.wear(stocking);
      if (standing) foot.stand(fx, fy, bent);
      else foot.deform(x, hip, k.x, k.y, fx, fy, Math.PI / 2 + last.foot);

      const fire = i ? m.fire * rest : 0;
      const pull = i ? 0 : m.fire * m.thrust.value * 0.5;
      // 朝上打时肩往前送，手露在脸前面，不藏到头后。
      const raised = Math.max(0, m.aim - 0.4) / 0.65;
      const shoulderX =
        (i ? 1 : -11) +
        upright * (i ? 10 : -2) +
        swing * 4 +
        2 * recoil -
        fire * (m.rear ? 4 : 10 + raised * 8) +
        sign * reach * 2 +
        hurt * 3;
      const shoulderY = hip - 15 - swing * 2.4 + fire * (2 * recoil - 3 * Math.sin(m.aim));
      // 肩先收后送，前臂绕肘展开；后方目标只转肩，保持手在脸的下方。
      const target = Math.PI + m.aim;
      const fold = 0.12 + 0.9 * Math.max(0, m.cock.value) + 0.2 * recoil;
      const flail = m.hurt.value * (i ? 0.8 : -0.8);
      const a = (last.upper * (1 - fire) + (target - fold) * fire - pull + flail) * rest + (i ? 3.78 : 4.2) * m.dive;
      const b = (last.lower * (1 - fire) + (target + fold) * fire - pull + flail) * rest + (i ? 4.35 : 4.5) * m.dive;
      const slack = 3 * upright * (1 - fire);
      const push = Math.min(1.2, Math.max(0, m.thrust.value)) * fire;
      const elbowX = shoulderX + (13 + 4 * fire - slack) * Math.cos(a),
        elbowY = shoulderY + (13 + 4 * fire - slack) * Math.sin(a);
      const forearm = 14 + 6 * fire + 4 * push - 4 * upright * (1 - fire);
      const wristX = elbowX + forearm * Math.cos(b);
      const wristY = elbowY + forearm * Math.sin(b);
      const sleeve = this.arms[i]!;
      const texture = fire > 0.36 || m.dive > 0.35 ? this.parts.arm_l : this.parts.arm_l_fist;
      sleeve.wear(texture);
      sleeve.deform(shoulderX, shoulderY, elbowX, elbowY, wristX, wristY, b);
      if (i) {
        this.palmX = (wristX + 7 * Math.cos(b)) * m.flip;
        this.palmY = wristY + 7 * Math.sin(b);
      }
    }
    return hip;
  }
}

function wrap(a: number) {
  a = Math.atan2(Math.sin(a), Math.cos(a));
  return Math.max(-1.6, Math.min(1.6, a));
}
