// 侧视朝左，局部坐标以判定点为原点，单位为逻辑像素。
// 一步包括着地、承重下沉、通过支撑脚、蹬伸腾空。另一条腿错开半周。
const stride = 112;
const keys = [
  // 相位、踝 x、踝 y、鞋尖角度、骨盆 y、肩膀后摆量、前臂屈曲角
  [0, -19, 29, 0.23, -2, 0.86, 1.18],
  [0.105, -7.24, 29, 0, 3, 0.58, 1.32],
  [0.205, 3.96, 29, 0, 1, -0.03, 1.55],
  [0.32, 16.84, 28, -0.3, -3.7, -0.84, 1.4],
  [0.41, 27, 20, -0.95, -7, -1.18, 1.12],
  [0.5, 30, 11, -1.36, -2, -1.28, 1.06],
  [0.605, 21, 10, -1.15, 3, -0.92, 1.22],
  [0.705, 1, 15, -0.68, 1, -0.03, 1.54],
  [0.82, -19, 17, -0.25, -3.7, 0.66, 1.45],
  [0.91, -25, 22, 0.25, -7, 0.96, 1.2],
] as const;

export function sampleStep(t: number) {
  t -= Math.floor(t);
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1]![0] <= t) i++;
  const a = keys[(i + keys.length - 1) % keys.length]!,
    b = keys[i]!,
    c = keys[(i + 1) % keys.length]!,
    d = keys[(i + 2) % keys.length]!;
  const q = (t - b[0]) / ((c[0] || 1) - b[0]);
  function interpolate(k: number) {
    const p0 = a[k]!,
      p1 = b[k]!,
      p2 = c[k]!,
      p3 = d[k]!;
    return p1 + 0.5 * q * (p2 - p0 + q * (2 * p0 - 5 * p1 + 4 * p2 - p3 + q * (3 * (p1 - p2) + p3 - p0)));
  }
  return {
    x: t <= 0.32 ? -19 + stride * t : interpolate(1),
    y: t <= 0.205 ? 29 : interpolate(2),
    foot: interpolate(3),
    hip: interpolate(4),
    swing: interpolate(5),
    bend: interpolate(6),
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
export const strideLength = stride;
