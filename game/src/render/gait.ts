// 侧视朝左，局部坐标以判定点为原点，单位为逻辑像素。
// 一步包括着地、承重下沉、通过支撑脚、蹬伸腾空。另一条腿错开半周。
const stride = 112;
const STANCE = 0.32;
const FRONT = -19;
const keys = [
  // 相位、踝 x、踝 y、鞋尖角度、骨盆 y、肩膀后摆量、前臂屈曲角
  [0, FRONT, 29, 0.23, -2, 0.86, 1.18],
  [0.105, -7.24, 29, 0, 3, 0.58, 1.32],
  [0.205, 3.96, 29, 0, 1, -0.03, 1.55],
  [STANCE, 16.84, 28, -0.3, -3.7, -0.84, 1.4],
  [0.41, 27, 20, -0.95, -7, -1.18, 1.12],
  [0.5, 30, 11, -1.36, -2, -1.28, 1.06],
  [0.605, 21, 10, -1.15, 3, -0.92, 1.22],
  [0.705, 1, 15, -0.68, 1, -0.03, 1.54],
  [0.82, -19, 17, -0.25, -3.7, 0.66, 1.45],
  [0.91, -25, 22, 0.25, -7, 0.96, 1.2],
] as const;

// 关键姿势间隔不等，斜率按相邻两段时长加权，过每个关键点时速度连续。
const slopes = keys.map((key, i) => {
  const n = keys.length;
  const a = keys[(i + n - 1) % n]!,
    b = keys[(i + 1) % n]!;
  const before = (key[0] - a[0] + 1) % 1,
    after = (b[0] - key[0] + 1) % 1;
  return key.map((v, k) => {
    if (k === 1 && key[0] <= STANCE) return stride;
    if (k === 2 && key[0] < 0.21) return 0;
    return (((v - a[k]!) / before) * after + ((b[k]! - v) / after) * before) / (before + after);
  });
});

export function sampleStep(t: number) {
  t -= Math.floor(t);
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1]![0] <= t) i++;
  const j = (i + 1) % keys.length;
  const a = keys[i]!,
    b = keys[j]!;
  const h = (b[0] || 1) - a[0],
    q = (t - a[0]) / h;
  function at(k: number) {
    // 落地前脚仍有向下的速度，踩实才停，保留重量感。
    const end = k === 2 && j === 0 ? 70 : slopes[j]![k]!;
    const d = b[k]! - a[k]!,
      s = slopes[i]![k]! * h,
      e = end * h;
    return a[k]! + q * (s + q * (3 * d - 2 * s - e + q * (s + e - 2 * d)));
  }
  return {
    x: t <= STANCE ? FRONT + stride * t : at(1),
    y: t <= 0.205 ? 29 : at(2),
    foot: at(3),
    hip: at(4),
    swing: at(5),
    bend: at(6),
  };
}

export function knee(x: number, y: number, ax: number, ay: number) {
  const dx = ax - x,
    dy = ay - y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  // 脚跟回收时限制小腿折叠，避免踝点靠近髋部导致膝盖翻转。
  const ratio = Math.sqrt(Math.max(0, 20.5 ** 2 - dist ** 2 / 4)) / Math.max(18, dist);
  return { x: (x + ax) / 2 - dy * ratio, y: (y + ay) / 2 + dx * ratio };
}

/** 步幅相对基准移速 220 的倍数。快跑时步幅和步频各涨一半，慢走时各降一半。 */
export function strideScale(speed: number) {
  return Math.max(0.7, Math.min(1.24, Math.sqrt(speed / 220)));
}
/** 身体原地镜像后，让踩地的脚留在同一处地面的相位。 */
export function mirrorStep(t: number) {
  const next = (-2 * FRONT) / stride - t;
  return next - Math.floor(next);
}
/** 站姿后脚对应的蹬地相位，起跑从这里接。 */
export const PUSH_OFF = (14 - FRONT) / stride;
export const strideLength = stride;
