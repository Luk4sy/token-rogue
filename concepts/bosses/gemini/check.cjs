const fs = require("fs"),
  assert = require("node:assert/strict"),
  s = require("../../deepseek/hero-v2/tools/node_modules/sharp");
const path = "game/public/assets/bosses/gemini";
const { parts, poses } = JSON.parse(fs.readFileSync(path + ".json"));
(async () => {
  const atlas = s(path + ".png"),
    { width, height } = await atlas.metadata();
  let mip = 0;
  for (
    let x = width, y = height;
    ;
    x = Math.max(1, x >> 1), y = Math.max(1, y >> 1)
  ) {
    mip += x * y * 4;
    if (x === 1 && y === 1) break;
  }
  assert(mip < 8e6);
  const list = Object.entries(parts);
  for (const [i, [key, p]] of list.entries()) {
    const { left, top, w, h } = p;
    assert(
      left >= 3 && top >= 3 && left + w + 3 <= width && top + h + 3 <= height,
    );
    for (const [, b] of list.slice(0, i))
      assert(
        left + w + 6 <= b.left ||
          b.left + b.w + 6 <= left ||
          top + h + 6 <= b.top ||
          b.top + b.h + 6 <= top,
      );
    for (const [x, y] of Object.values(p.joints))
      assert(x >= p.x && x <= p.x + w * 2 && y >= p.y && y <= p.y + h * 2, key);
    const img = s(__dirname + "/source/" + key + ".png"),
      meta = await img.metadata();
    assert(meta.width === 1254 && meta.height === 1254 && meta.hasAlpha);
    const a = await img
        .extract({ left: p.x, top: p.y, width: w * 2, height: h * 2 })
        .resize(w, h)
        .raw()
        .toBuffer(),
      b = await atlas
        .clone()
        .extract({ left, top, width: w, height: h })
        .raw()
        .toBuffer();
    for (let j = 0; j < a.length; j += 4) {
      assert(Math.abs(a[j + 3] - b[j + 3]) <= 1, key);
      if (a[j + 3] > 80)
        for (let l = 0; l < 3; l++)
          assert(Math.abs(a[j + l] - b[j + l]) < 5, key);
    }
  }
  for (const [k, layers] of Object.entries(poses)) {
    for (const [q, x, y, a, m, u, v] of layers)
      assert(
        parts[q] &&
          [x, y, a, u, v].every(Number.isFinite) &&
          typeof m === "boolean" &&
          u > 0 &&
          v > 0,
        k,
      );
    if (!/dash|kneel/.test(k)) {
      const gold = k.startsWith("gold");
      assert.equal(layers.filter(([q]) => q.endsWith("_cuff")).length, 2);
      assert.equal(
        layers.filter(([q]) => q === "cuff_star").length,
        gold ? 0 : 2,
      );
    }
  }
  console.log(
    list.length,
    Object.keys(poses).length,
    width,
    height,
    "PNG",
    fs.statSync(path + ".png").size,
    "JSON",
    fs.statSync(path + ".json").size,
    "RGBA",
    width * height * 4,
    "mip",
    mip,
  );
})();
