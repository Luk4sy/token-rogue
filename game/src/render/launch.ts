/** 身体由头、裙子、脚三个圆围成，相对判定中心。 */
const BODY = [
  { x: 0, y: -37, r: 28 },
  { x: 0, y: 3, r: 30 },
  { x: 0, y: 20, r: 17 },
];

/** 跑起来头往前探，lean 是身体前倾的程度，向右为正。 */
export function leanBody(lean: number) {
  BODY[0]!.x = 18 * lean;
}

/** 从身体里的一点沿 angle 走多远才出身体外缘。 */
export function bodyEdge(angle: number, x = 0, y = 0) {
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  let far = 0;
  for (const { x: cx, y: cy, r } of BODY) {
    const along = -((x - cx) * cos + (y - cy) * sin);
    const inside = along * along - ((x - cx) ** 2 + (y - cy) ** 2 - r * r);
    if (inside > 0) far = Math.max(far, along + Math.sqrt(inside));
  }
  return far;
}

/** 站着打 0.1 秒上下就追上。跑着朝前打追得慢，留在身体外等，不缩回头后面；冲刺时到点强制并回。 */
const HOLD_MS = 300;
const JOIN_MS = 100;

/**
 * 出手头几帧真实位置还在身体里，画面先停在身体边缘的水里长大，等真实位置追上来就重合。
 * 只改画的位置，引擎里的弹丸不动。
 */
export class Launch {
  /** 0 刚冒头，1 已经和真实位置重合。 */
  out = 1;
  private age = 0;
  private shown = 0;

  /** 从身体里出手的弹丸才需要。ahead 是真实位置沿飞行方向超出起点的距离。 */
  begin(ahead: number, edge: number) {
    this.age = 0;
    this.shown = 0;
    this.out = ahead < edge && ahead > -edge ? 0 : 1;
  }

  /** 返回沿飞行方向要往前挪多少。travel 是这一帧真实走过的距离。 */
  offset(ahead: number, edge: number, travel: number, dt: number) {
    if (this.out === 1) return 0;
    this.age += dt;
    const u = Math.max(0, Math.min(1, ahead / edge));
    const hold = Math.max(0, 1 - Math.max(0, this.age - HOLD_MS) / JOIN_MS);
    // 只会停住等，不会往回退。
    this.shown = Math.max(0, this.shown - travel, (edge * (0.88 + 0.12 * u) - ahead) * hold);
    this.out = this.shown < 0.01 ? 1 : Math.min(0.99, Math.max(u, this.age / 150));
    return this.shown;
  }
}
