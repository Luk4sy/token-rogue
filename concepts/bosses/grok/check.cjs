const s = require("../../deepseek/hero-v2/tools/node_modules/sharp"),
  fs = require("fs"),
  assert = require("node:assert/strict");
const d = "concepts/bosses/grok/",
  o = "game/public/assets/bosses/",
  { parts, poses } = JSON.parse(fs.readFileSync(o + "grok.json"));
(async () => {
  const a = s(o + "grok.png"),
    { width, height } = await a.metadata();
  let w = width,
    h = height,
    size = 0;
  while (true) {
    size += w * h * 4;
    if (w === 1 && h === 1) break;
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
  }
  assert(size < 8e6);
  const boxes = [];
  const tex = async (k) => {
    const { left, top, w, h } = parts[k];
    return a
      .clone()
      .extract({ left, top, width: w, height: h })
      .raw()
      .toBuffer();
  };
  for (const [k, p] of Object.entries(parts)) {
    const m = await s(d + "source/" + k + ".png").metadata();
    assert(m.width === 1254 && m.height === 1254 && m.hasAlpha);
    for (const [x, y] of Object.values(p.joints))
      assert(
        x >= p.x && y >= p.y && x <= p.x + p.w * 2 && y <= p.y + p.h * 2,
        k,
      );
    if (p.mirrorOf) continue;
    const { left: x, top: y, w, h } = p;
    assert(x >= 3 && y >= 3 && x + w + 3 <= width && y + h + 3 <= height);
    for (const [u, v, i, j] of boxes)
      assert(
        x >= u + i + 6 || y >= v + j + 6 || u >= x + w + 6 || v >= y + h + 6,
      );
    boxes.push([x, y, w, h]);
  }
  const skirt = await tex("skirt");
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 329; x++)
      if (Math.abs(x - 164) > 65) assert.equal(skirt[(y * 329 + x) * 4 + 3], 0);
  const orig = await tex("head");
  for (const key of ["blink", "focus", "hurt", "rage"]) {
    const b = await tex(key);
    assert.deepEqual(parts[key].pivot, parts.head.pivot);
    assert(!b.equals(orig));
    for (let i = 3; i < b.length; i += 4) assert.equal(b[i], orig[i]);
  }
  for (const key of ["shaft", "shaft_broken"]) {
    const b = await tex(key);
    let max = 0;
    for (let y = 19; y < 329; y++) {
      const row = [];
      for (let x = 0; x < 50; x++)
        if (b[(50 * y + x) * 4 + 3] > 127) row.push(x);
      assert(row.length > 10);
      max = Math.max(max, Math.abs((row[0] + row.at(-1) + 1) / 2 - 25));
    }
    console.log(key, "shaft deviation", max);
    assert(max <= 1);
  }
  function at(name, key, joint) {
    const [k, x, y, a, , sx, sy] = poses[name].find((v) => v[0] === key),
      p = parts[k];
    const u = ((p.joints[joint][0] - p.pivot[0]) * sx) / 8,
      v = ((p.joints[joint][1] - p.pivot[1]) * sy) / 8,
      t = (a * Math.PI) / 180;
    return [
      (x - 627) / 8 + u * Math.cos(t) - v * Math.sin(t),
      (y - 627) / 8 + v * Math.cos(t) + u * Math.sin(t),
    ];
  }
  for (const [name, arm, j] of [
    ["stand", "arm_l", "grip1"],
    ["walk_l", "arm_r", "grip1"],
    ["walk_r", "arm_r", "grip1"],
    ["aim", "arm_l", "grip1"],
    ["aim", "arm_r", "grip2"],
    ["aim_up", "arm_l", "grip1"],
    ["aim_up", "arm_r", "grip2"],
    ["dash", "rush", "grip1"],
    ["dash", "rush", "gripDash"],
    ["rest", "rest_body", "gripRest"],
  ]) {
    const [x, y] = at(name, "shaft", j),
      [u, v] = at(
        name,
        arm,
        arm === "rush" ? (j === "grip1" ? "hand_l" : "hand_r") : "grip",
      );
    const delta = Math.hypot(x - u, y - v);
    console.log(name, j, delta);
    assert(delta < 1);
  }
  console.log({
    width,
    height,
    size,
    rgba: width * height * 4,
    parts: Object.keys(parts).length,
    poses: Object.keys(poses).length,
  });
})();
