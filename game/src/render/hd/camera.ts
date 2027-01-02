import * as T from "three";
import { ARENA_HEIGHT, ARENA_WIDTH, VIEW_HEIGHT, VIEW_WIDTH } from "../../contract/types";
import type { Point } from "../camera";
export const UNIT = 50;
/** 以 CSS 尺寸更新视锥。只用双轴都能整分的倍率，避免缓冲区取整引入拉伸。 */
export function fitCamera(camera: T.PerspectiveCamera, width: number, height: number, dpr: number) {
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  const scale = Math.min(dpr, 1.5);
  return Number.isInteger(width * scale) && Number.isInteger(height * scale) ? scale : 1;
}

export const X = (x: number) => (x - ARENA_WIDTH / 2) / UNIT,
  Z = (y: number) => (y - ARENA_HEIGHT / 2) / UNIT;

/** 跟随器已将逻辑视野及最大跟随偏差限制在 1200×760 内。 */
export function followView(camera: T.PerspectiveCamera, center: Point) {
  // 45° 下近侧两角离镜头最近，半高在深度轴和屏幕竖轴上的分量相等。
  const nearOffset = (VIEW_HEIGHT / (2 * UNIT)) * Math.SQRT1_2;
  const halfWidth = VIEW_WIDTH / (2 * UNIT);
  const slope = Math.tan(T.MathUtils.degToRad(camera.fov / 2));
  const distance = Math.max(25, nearOffset + Math.max(halfWidth / camera.aspect, nearOffset) / (0.99 * slope));
  const far = Math.max(145, distance + ARENA_HEIGHT / UNIT);
  if (camera.far !== far) {
    camera.far = far;
    camera.updateProjectionMatrix();
  }
  look(camera, X(center.x), Z(center.y), 0, 45, distance);
  return distance;
}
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
  return point ? { x: point.x * UNIT + ARENA_WIDTH / 2, y: point.z * UNIT + ARENA_HEIGHT / 2 } : null;
}
