const assert = require("node:assert/strict"),
  sharp = require("../deepseek/hero-v2/tools/node_modules/sharp");
const dir = "game/public/assets/surge/",
  { parts, poses, circles } = require("../../game/public/assets/surge/surge.json");
(async () => {
  const {
    data,
    info: { width, height },
  } = await sharp(dir + "surge.png")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert(width <= 1024 && height <= 1024);
  for (const [key, p] of Object.entries(parts)) {
    assert(p.left >= 3 && p.top >= 3 && p.left + p.w + 3 <= width && p.top + p.h + 3 <= height);
    for (const q of Object.values(parts))
      if (p !== q)
        assert(
          p.left + p.w + 6 <= q.left ||
            q.left + q.w + 6 <= p.left ||
            p.top + p.h + 6 <= q.top ||
            q.top + q.h + 6 <= p.top,
          key,
        );
  }
  for (const pose of Object.values(poses)) for (const [key] of pose) assert(parts[key], key);
  function rgba(key, x, y) {
    const p = parts[key],
      i = ((p.top + y) * width + p.left + x) * 4;
    return data.subarray(i, i + 4);
  }
  for (const [
    key,
    {
      center: [cx, cy],
      radius,
    },
  ] of Object.entries(circles)) {
    const p = parts[key];
    for (let y = 0; y < p.h; y++)
      for (let x = 0; x < p.w; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy),
          a = rgba(key, x, y)[3];
        if (d >= radius) assert.equal(a, 0);
        if (d < radius && d >= radius - 1) assert(a > 210, key);
      }
  }
  for (let y = 0; y < parts.blade.h; y++) {
    const start = rgba("blade", 0, y);
    assert.deepEqual(start, rgba("blade", parts.blade.w - 1, y));
    assert.deepEqual(start, rgba("tip", parts.tip.w - 1, y));
  }
  console.log("通过图集边界、间距、姿势引用、两个圆的内外沿和水刀拼接检查");
})();
