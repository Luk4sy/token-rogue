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

type Parts = Record<"stand" | "support" | "bent" | "leg_l" | "arm_l_fist" | "arm_l" | "dress", Texture>;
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

  draw(m: HeroMotion, weight: number) {
    const near = sampleStep(m.stride),
      far = sampleStep(m.stride + 0.5);
    const hip = near.hip * weight + Math.abs(m.launch) * 4 + m.dive * 5;
    const turn = m.turn * m.turn;
    const reverse = m.turnAge < 50 ? 1 : -1;
    const push = Math.sin(Math.min(1, m.shotAge / 128) * Math.PI) * m.fire;
    const reach = m.fire * (0.68 + 0.32 * push);
    const sign = m.rear ? 0.45 : -1;
    const yaw = near.swing * 0.068 * weight;
    const recoil =
      m.fire * Math.sin(Math.min(300, m.shotAge) * 0.043 - 1.7) * Math.exp(-Math.max(0, m.shotAge - 86) / 56);
    const upright = (1 - weight) * (1 - m.dive);
    const standing = upright > 0.89;
    const farIndex = standing ? 1 : 0;
    if (this.view.getChildIndex(this.arms[0]!) !== farIndex) this.view.setChildIndex(this.arms[0]!, farIndex);
    this.dress.position.set(
      -4 * (1 - upright) + near.swing * 1.6 * weight + 1.5 * recoil + sign * reach * 3,
      hip - 5 + upright * 3,
    );
    this.dress.rotation = -0.11 * weight + yaw * 0.5 + 0.085 * recoil + sign * reach * 0.11;
    this.dress.scale.set(
      (0.17 + upright * 0.019 + hip * 0.0017) * (1 - 0.44 * m.dive),
      0.16 + upright * 0.033 - hip * 0.002,
    );
    this.dress.bend(19 * m.skirt.value + 26 * (1 - upright), -6 - 12 * weight - 8 * Math.abs(near.swing) * weight);
    for (let i = 0; i < 2; i++) {
      const leg = i ? near : far,
        hand = leg;
      // 转身只改变足迹投影，不改变步频、相位或抬脚高度。
      const lane = (i ? 1 : -1) * reverse;
      const x = (i ? 2 : -2) * (1 - turn) + lane * 6 * turn + leg.swing * 2 * (1 - turn);
      // 两脚分时归位，离地的脚先落下，另一脚再调整支撑位置。
      const first = near.y < far.y ? 1 : 0;
      const blend = Math.min(1, Math.max(0, (weight - (i === first ? 0.22 : 0)) / (i === first ? 0.78 : 0.8)));
      const step = 4 * Math.sin(Math.PI * blend);
      const ax =
        ((leg.x * (1 - turn) + lane * 11 * turn) * blend + (i ? 14 : -14) * (1 - blend)) * (1 - m.dive) +
        (i ? 6 : 17) * m.dive;
      const ay = ((leg.y + leg.x * 0.28 * turn) * blend + 29 * (1 - blend) - step) * (1 - m.dive) + 34 * m.dive;
      const k = knee(x, hip, ax, ay);
      k.x = k.x * blend * (1 - turn) + (1 - blend * (1 - turn)) * ax;
      const foot = this.legs[i]!;
      const stocking = standing ? (i ? this.parts.bent : this.parts.support) : this.parts.leg_l;
      if (foot.texture !== stocking) foot.texture = stocking;
      if (standing) foot.stand(ax, ay, !!i);
      else foot.deform(x, hip, k.x, k.y, ax, ay, Math.PI / 2 + leg.foot * blend * (1 - turn));
      const fire = i ? m.fire * (1 - m.dive) : 0;
      const swing = hand.swing * weight;
      const shoulderX =
        (i ? 1 : -11) + upright * (i ? 10 : -2) + swing * 3.2 - fire * (m.rear ? 4 : 10) + sign * reach * 2;
      const shoulderY = hip - 15 - swing * 2 + fire * (2 * recoil - 3 * Math.sin(m.aim));
      const upper = (i ? 0.5 : 2.64) * (1 - weight) + 1.31 * weight - swing * 1.16;
      const lower = upper + hand.bend * weight + (i ? 1.98 : -1.98) * (1 - weight);
      // 肩先收后送，前臂绕肘展开；后方目标只转肩，保持手在脸的下方。
      const target = Math.PI + m.aim;
      const bend = 0.14 + 0.9 * Math.max(0, 1 - m.shotAge / 78) + 0.13 * recoil;
      const a = (upper * (1 - fire) + (target - bend) * fire) * (1 - m.dive) + (i ? 3.78 : 4.2) * m.dive;
      const b = (lower * (1 - fire) + (target + bend) * fire) * (1 - m.dive) + (i ? 4.35 : 4.5) * m.dive;
      const elbowX = shoulderX + (13 + 4 * fire - 3 * upright * (1 - fire)) * Math.cos(a),
        elbowY = shoulderY + (13 + 4 * fire - 3 * upright * (1 - fire)) * Math.sin(a);
      const wristX = elbowX + (14 + 6 * fire + 4 * push - 4 * upright * (1 - fire)) * Math.cos(b);
      const wristY = elbowY + (14 + 6 * fire + 4 * push - 4 * upright * (1 - fire)) * Math.sin(b);
      const sleeve = this.arms[i]!;
      const texture = fire > 0.36 || m.dive > 0.35 ? this.parts.arm_l : this.parts.arm_l_fist;
      if (sleeve.texture !== texture) sleeve.texture = texture;
      sleeve.deform(shoulderX, shoulderY, elbowX, elbowY, wristX, wristY, b);
      if (i) {
        this.palmX = (wristX + 7 * Math.cos(b)) * m.flip;
        this.palmY = wristY + 7 * Math.sin(b);
      }
    }
    return hip;
  }
}
