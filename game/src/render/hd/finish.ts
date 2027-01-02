import * as T from "three";

export const wells = [
  [-7, -4.7, 1],
  [7.1, -5.3, 0.89],
  [0, 4.1, 1],
  [-21, 1, 0.9],
  [21, 1, 0.9],
  [-14, 13, 0.86],
  [14, 13, 0.86],
  [-13, -14, 1],
  [13, -14, 1],
] as const;
export const towers = [
  [-8, 23.5, 1],
  [8, 23.5, 0.96],
  [-8, -23.5, 0.98],
  [8, -23.5, 1],
  [-34.5, -10, 0.94],
  [34.5, -10, 0.94],
  [-34.5, 10, 1],
  [34.5, 10, 1],
] as const;
export function pebble() {
  const g = new T.SphereGeometry(1, 18, 12),
    p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const r = 1 + 0.072 * Math.sin(4 * x + 3 * y) * Math.cos(4 * z - y) + 0.046 * Math.sin(6 * y - 2 * x + 5 * z);
    p.setXYZ(i, x * r + 0.14 * y, Math.tanh(y * 1.5) * 1.08 * r, z * r - 0.13 * x);
  }
  g.computeVertexNormals();
  // SphereGeometry duplicates its seam and poles for UVs. Average coincident normals.
  const normals = g.attributes.normal!,
    groups = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e5)).join(",");
    const indices = groups.get(key) ?? [];
    indices.push(i);
    groups.set(key, indices);
  }
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    const sum = new T.Vector3();
    for (const i of ids) sum.add(new T.Vector3().fromBufferAttribute(normals, i));
    sum.normalize();
    for (const i of ids) normals.setXYZ(i, sum.x, sum.y, sum.z);
  }
  return g;
}
// 物体自身 UV 上的沉色、擦痕和矿物纹理，镜头转动时不会在表面滑动。
export function wash(stone: boolean) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const g = c.getContext("2d")!,
    a = g.createLinearGradient(0, 0, 0, 256);
  const stops = stone
    ? ["#eaffea", "#bff2e8", "#a2c9ea", "#8391bc", "#475986"]
    : ["#e3fffb", "#9cd4e6", "#e5faff", "#a1b4df", "#6398b8"];
  stops.forEach((s, i) => a.addColorStop(i / 4, s));
  g.fillStyle = a;
  g.fillRect(0, 0, 512, 256);
  let seed = 47;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 4400; i++) {
    const y = rand() * 256,
      x = rand() * 512,
      w = 1 + rand() ** 3 * 48;
    g.fillStyle = rand() < 0.5 ? "#ecffff" : "#153967";
    g.globalAlpha = 0.035 + rand() * 0.12;
    g.beginPath();
    g.ellipse(
      x,
      y,
      w,
      stone ? rand() * w * 0.28 : 0.3 + rand() * 0.8,
      stone ? Math.sin(y * 0.05) * 0.48 : 0.025,
      0,
      Math.PI * 2,
    );
    g.fill();
  }
  if (!stone)
    for (let i = 0; i < 8; i++) {
      g.globalAlpha = 0.36;
      g.fillStyle = "#102b4f";
      g.fillRect(i * 64, 0, 1.6, 256);
      g.fillStyle = "#ddffff";
      g.fillRect(i * 64 + 2, 0, 1, 256);
    }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}
export function fluke() {
  const s = new T.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.3, 0.86, 1.15, 0.31, 1.73, 1.08);
  s.bezierCurveTo(1.68, 0.24, 1.12, -0.01, 0.65, 0.04);
  s.quadraticCurveTo(0.33, 0.08, 0.16, -0.31);
  s.lineTo(0, -0.32);
  s.closePath();
  return new T.ExtrudeGeometry(s, { depth: 0.18, bevelSegments: 4, bevelSize: 0.052, bevelThickness: 0.055 });
}
