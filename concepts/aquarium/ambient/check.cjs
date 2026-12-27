const s = require("../../deepseek/hero-v2/tools/node_modules/sharp"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const base = "game/public/assets/aquarium/big/",
  { walls, lights } = require("../../../" + base + "layout.json"),
  { parts, groups } = require("../../../" + base + "ambient.json");
(async () => {
  const tex = s(base + "ambient.png"),
    { width, height } = await tex.metadata();
  const used = new Set();
  for (const [key, p] of Object.entries(parts)) {
    assert(
      p.left >= 3 &&
        p.top >= 3 &&
        p.left + p.w + 3 <= width &&
        p.top + p.h + 3 <= height,
      key,
    );
    for (let y = p.top - 3; y < p.top + p.h + 3; y++)
      for (let x = p.left - 3; x < p.left + p.w + 3; x++) {
        const pos = y * width + x;
        assert(!used.has(pos));
        used.add(pos);
      }
  }
  const counts = {};
  assert.equal(groups.length, walls.length);
  for (const [i, { wall, back, actors }] of groups.entries()) {
    const [name, x, y, w, h] = walls[i];
    assert.equal(wall, name);
    for (const [key, u, v, b, d, flip, alpha = 1, dx = 0, dy = 0] of [
      back,
      ...actors,
    ]) {
      counts[key] = (counts[key] || 0) + 1;
      const p = parts[key],
        ax = (p.pivot[0] - p.x) / (2 * p.w),
        ay = (p.pivot[1] - p.y) / (2 * p.h);
      const l = u - (flip ? 1 - ax : ax) * b,
        t = v - ay * d;
      assert(
        l - dx >= x - 0.001 &&
          l + b + dx <= x + w + 0.001 &&
          t - dy >= y - 0.001 &&
          t + d + dy <= y + h + 0.001,
        wall,
      );
      assert(
        l + b + dx <= 52.001 ||
          l - dx >= 1747.999 ||
          t + d + dy <= 68.001 ||
          t - dy >= 1091.999,
        wall,
      );
      if (key !== back[0]) {
        assert(alpha < 0.9);
        assert(
          Math.abs(u - back[1]) + dx + b * Math.max(ax, 1 - ax) <=
            back[3] / 2 + 0.001,
        );
        assert(
          t - dy >= back[2] - back[4] / 2 &&
            t + d + dy <= back[2] + back[4] / 2,
        );
      }
    }
  }
  assert.equal(counts.glass, lights.filter(([n]) => n === "tank").length);
  assert.equal(counts.jelly, 6);
  assert.equal(counts.stream, 4);
  assert.equal(counts.tetra + counts.minnow, 52);
  let mip = 0;
  for (
    let w = width, h = height;
    ;
    w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)
  ) {
    mip += 4 * w * h;
    if (w === 1 && h === 1) break;
  }
  console.log({
    counts,
    width,
    height,
    png: fs.statSync(base + "ambient.png").size,
    json: fs.statSync(base + "ambient.json").size,
    rgba: width * height * 4,
    mip,
  });
})();
