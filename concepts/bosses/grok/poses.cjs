// 静态评审姿势。设计坐标以判定中心为原点，每 4 单位对应 1 逻辑像素。
const p = (key, x, y, a = 0, sx = 1, sy = 1) => [
  key,
  Math.round(627 + x * 2),
  Math.round(627 + y * 2),
  +a.toFixed(3),
  false,
  +sx.toFixed(4),
  +sy.toFixed(4),
];
const move = (x, y, a, dx, dy) => {
  a *= Math.PI / 180;
  return [
    x + dx * Math.cos(a) - dy * Math.sin(a),
    y + dy * Math.cos(a) + dx * Math.sin(a),
  ];
};
function axe(x, y, a, sy = 1, broken = false) {
  const suffix = broken ? "_broken" : "";
  return [
    p("shaft" + suffix, x, y, a, 1, sy),
    p("blade" + suffix, ...move(x, y, a, 0, -55 * sy), a),
  ];
}
const poses = {};
for (const name of [
  "stand",
  "walk_l",
  "walk_r",
  "aim",
  "aim_up",
  "hurt",
  "half",
  "limits",
  "limits_back",
]) {
  const aim = name.startsWith("aim"),
    up = name === "aim_up",
    half = name === "half",
    walk = name === "walk_l" ? 1 : name === "walk_r" ? -1 : 0,
    test = name === "limits" ? 1 : name === "limits_back" ? -1 : 0;
  const face = aim
    ? "focus"
    : name === "hurt"
      ? "hurt"
      : half
        ? "rage"
        : "head";
  const x = aim ? -14 : walk ? -7 : 0,
    y = aim ? -3 : -61,
    neck = aim ? -77 : -198,
    hx = x - 4,
    ha = test * 10 + (name === "hurt" ? -8 : 0);
  const anchor = (dx, dy) => move(hx, neck, ha, dx, dy);
  const out = (poses[name] = []);
  out.push(
    p("wing_l", x - 40, y - 85, test * 20 + (aim ? -18 : -14)),
    p("wing_r", x + 40, y - 85, -test * 20 + (aim ? 18 : 14)),
  );
  out.push(
    p("pony_l", ...anchor(-79, -133), test * 25 - 2),
    p("pony_r", ...anchor(83, -139), -test * 25 - 2),
  );
  out.push(p("skirt", 0, -186, 0, 0.94, 1.92));
  out.push(
    p(
      "boot_l",
      walk === -1 ? 46 : -48,
      aim ? -14 : walk === -1 ? -19 : walk ? 14 : 3,
      walk === -1 ? -19 : walk * 23,
    ),
    p(
      "boot_r",
      walk === -1 ? -46 : 48,
      aim ? -14 : walk === 1 ? -19 : 3,
      walk === 1 ? -8 : walk === -1 ? 28 : 0,
    ),
  );
  out.push(
    p("skirt", x, y + 5, walk * 3, 1.08, aim ? 0.76 : walk ? 0.96 : 1.03),
    p("armor", x, y, walk * -3, 1.15, aim ? 0.74 : walk ? 1.04 : 1.21),
    p("torso", x, y, 0, 1.22, aim ? 0.84 : 1.23),
  );
  const shoulders = [x - 69, x + 69],
    ys = y - 71 * (aim ? 0.84 : 1.23);
  const ax = up
    ? [-186, -106, -56]
    : aim
      ? [-193, 0, -90]
      : walk
        ? [176, -63, 145]
        : [-190, -195, 0];
  const arm = (i, tx, ty, hold) => {
    const id = i ? "r" : "l",
      dx = tx - shoulders[i],
      dy = ty - ys,
      a = (Math.atan2(-dx, dy) * 180) / Math.PI;
    out.push(p("arm_" + id, shoulders[i], ys, a, 1, Math.hypot(dx, dy) / 145));
    return hold
      ? p("fingers_" + id, tx, ty, ax[2], 1.13, 1.15)
      : p("claw", tx - 0.14 * dx, ty - 0.14 * dy, a);
  };
  const hands = [];
  if (test)
    hands.push(arm(0, ...move(shoulders[0], ys, 24 + test * 60, 0, 145), true));
  else if (aim || !walk) hands.push(arm(0, ax[0], ax[1], true));
  else hands.push(arm(0, -147, ys + 92, false));
  if (aim) hands.push(arm(1, ...move(...ax, 0, 122), true));
  else if (walk) hands.push(arm(1, ax[0], ax[1], true));
  else
    hands.push(
      arm(1, ...move(shoulders[1], ys, -24 + test * 60, 0, 145), false),
    );
  if (walk) out.push(...axe(...ax));
  out.push(
    p(face, hx, neck, ha),
    p("ahoge", ...anchor(33, -165), ha + 24),
    p(half ? "crown_broken" : "crown", ...anchor(-5, -167), ha - 6),
  );
  if (half)
    out.push(
      p("mess", ...anchor(22, -115), 21),
      p("spark_a", -235, -358),
      p("spark_b", 26, -406),
    );
  if (!walk && !test) out.push(...axe(...ax, 1, half));
  out.push(...hands);
}
poses.dash = [
  p("sweep_l", 116, -80, -7),
  ...axe(-19, 48, -84.4, 0.95),
  p("rush", 55, 49),
  p("sweep_r", 156, -26, 4),
  p("crown", 72, -111, -18),
];
poses.rest = [
  p("skirt", 0, -166, 0, 0.89, 1.73),
  p("droop_l", -65, -81, 23),
  p("droop_r", 64, -73, -30),

  p("rest_body", -19, -10),
  ...axe(-139.5, -12, 230, 0.43),
  p("rest_head", -37, -84, -6),
  p("rest_grip", -99, -46, 230, 1, 0.43),
  p("fingers_l", -99, -46, 50),
  p("crown", -51, -224, -24),
  p("dizzy", -147, -268, 12, 0.75, 0.75),
  p("dizzy", 29, -256, 28, 0.72, 0.72),
];
poses.kneel = [
  p("kneel", 0, 75),
  p("crown", -25, -135, -24),
  ...axe(-164, 132, -94, 0.77),
];
module.exports = poses;
