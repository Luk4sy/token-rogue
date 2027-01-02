import type { VolleyPattern, WeaponCoordination } from "../contract/types";

export const coordination: WeaponCoordination = {
  orbitRadius: 42,
  orbitDegPerTick: 1,
  initialDelayPerSlot: 4.8,
  recoilPx: 4,
  estimateGraceTicks: 2,
  turretRings: [56, 88, 120],
  turretCandidates: 12,
  turretRadius: 14,
  turretClearance: 4,
  turretMinDistance: 36,
  turretRetryTicks: 12,
};

function pattern(
  label: string,
  description: string,
  angles: number[],
  offsets: number[] = [],
  extra: Partial<VolleyPattern> = {},
): VolleyPattern {
  return {
    form: { label, description, projectileCount: angles.length },
    lanes: angles.map((angleDeg, i) => ({ angleDeg, offset: offsets[i] ?? 0 })),
    ...extra,
  };
}
const fan = { sideAimDeg: 6, focusMargin: 4 };
const wings = { sideAimDeg: 8, focusMargin: 16, lateralAmplitude: 12 };
export const patterns = {
  whale_gun: [
    pattern("单发", "朝目标发射一粒水弹", [0]),
    pattern("平行双发", "两粒水弹平行射向同一目标", [0, 0], [-6, 6]),
    pattern("三发扇射", "中弹直射，两翼可分靶或收束", [0, -12, 12], [], fan),
    pattern(
      "五发齐射",
      "五粒水弹同时出膛，对单靶收束",
      [0, -10, 10, -20, 20],
      [],
      fan,
    ),
  ],
  boom_whale: [
    pattern("直返", "飞出后追随玩家折返", [0]),
    pattern("双翼对开", "两翼交叉，去回各可命中一次", [-14, 14], [], wings),
    pattern("中轴双翼", "中路直射，两翼交叉贯穿", [0, -21, 21], [], wings),
    pattern(
      "两对交叉",
      "两对回旋鱼交叉贯穿并折返",
      [-10, 10, -28, 28],
      [],
      wings,
    ),
  ],
  think_ray: [
    pattern("单束", "瞬击高血目标", []),
    pattern("单分叉", "从主靶分出一支射线", [], [], {
      branch: { count: 1, radius: 70, damageRatio: 0.15 },
    }),
    pattern("双分叉", "从主靶分出两支射线", [], [], {
      branch: { count: 2, radius: 70, damageRatio: 0.25 },
    }),
    pattern("范围爆破", "在主靶处爆破，伤及周围其他敌人", []),
  ],
  mini_turret: [
    pattern("单管", "在身边部署独立射击的炮台", [0]),
    pattern("双管交替", "左右炮管轮流发射，每轮一粒", [0], [-4], {
      alternateBarrels: true,
    }),
    pattern("双管并射", "两管同时开火，可分别瞄准", [0, 0], [-5, 5]),
    pattern("三管分靶", "三管独立瞄准，单靶时集中射击", [0, 0, 0], [0, -5, 5]),
  ],
};
