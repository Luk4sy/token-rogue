import * as T from "three";
export const UNIT = 50;
/** 以 CSS 尺寸更新视锥。只用双轴都能整分的倍率，避免缓冲区取整引入拉伸。 */
export function fitCamera(camera: T.PerspectiveCamera, width: number, height: number, dpr: number) {
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  const scale = Math.min(dpr, 1.5);
  return Number.isInteger(width * scale) && Number.isInteger(height * scale) ? scale : 1;
}

export const X = (x: number) => (x - 1500) / UNIT,
  Z = (y: number) => (y - 950) / UNIT;
export function look(camera: T.PerspectiveCamera, x: number, z: number, yaw = 0, pitch = 45, distance = 25) {
  const a = T.MathUtils.degToRad(pitch),
    b = T.MathUtils.degToRad(yaw);
  camera.position.set(
    x + distance * Math.cos(a) * Math.sin(b),
    distance * Math.sin(a),
    z + distance * Math.cos(a) * Math.cos(b),
  );
  camera.lookAt(x, 0, z);
  camera.updateMatrixWorld();
}
const plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
export function pick(
  camera: T.PerspectiveCamera,
  r: Pick<DOMRect, "left" | "top" | "width" | "height">,
  x: number,
  y: number,
) {
  const u = (x - r.left) / r.width,
    v = (y - r.top) / r.height;
  if (!r.width || !r.height || u < 0 || v < 0 || u > 1 || v > 1) return null;
  const caster = new T.Raycaster();
  caster.setFromCamera(new T.Vector2(2 * u - 1, 1 - 2 * v), camera);
  const point = caster.ray.intersectPlane(plane, new T.Vector3());
  return point ? { x: point.x * UNIT + 1500, y: point.z * UNIT + 950 } : null;
}
