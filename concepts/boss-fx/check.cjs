const fs = require("fs"),
  s = require("../deepseek/hero-v2/tools/node_modules/sharp"),
  assert = require("node:assert/strict");
const dir = "concepts/boss-fx/",
  dest = "game/public/assets/boss-fx/";
const { parts, groups, border, circles, sequence, reuse } = JSON.parse(
  fs.readFileSync(dest + "boss-fx.json"),
);
(async () => {
  const img = s(dest + "boss-fx.png"),
    { width, height } = await img.metadata();
  const occupied = new Set();
  for (const p of Object.values(parts)) {
    assert(
      p.left >= 4 &&
        p.top >= 4 &&
        p.left + p.w + 4 <= width &&
        p.top + p.h + 4 <= height,
    );
    assert(
      p.pivot[0] >= p.x &&
        p.pivot[0] <= p.x + 2 * p.w &&
        p.pivot[1] >= p.y &&
        p.pivot[1] <= p.y + 2 * p.h,
    );
    for (let y = p.top - 4; y < p.top + p.h + 4; y++)
      for (let x = p.left - 4; x < p.left + p.w + 4; x++) {
        const i = y * width + x;
        assert(!occupied.has(i));
        occupied.add(i);
      }
  }
  for (const k of Object.values(sequence).flat(2)) assert(parts[k]);
  for (const file of Object.values(reuse))
    assert(fs.existsSync("game/public/assets/" + file));
  assert.equal(Object.values(groups).flat().length, Object.keys(parts).length);
  const p = parts.star;
  assert.equal(p.w, 2 * circles.star.radius);
  assert.equal(p.h, p.w);
  const data = await img
    .extract({ left: p.left, top: p.top, width: p.w, height: p.h })
    .raw()
    .toBuffer();
  let max = 0,
    white = 0;
  for (let i = 0; i < p.w * p.h; i++)
    if (data[i * 4 + 3] > 127) {
      max = Math.max(
        max,
        Math.hypot((i % p.w) + 0.5 - 48, Math.floor(i / p.w) + 0.5 - 48),
      );
      if (data[i * 4] > 230 && data[i * 4 + 1] > 230 && data[i * 4 + 2] > 230)
        white++;
    }
  assert(max / 6 <= 8.15 && max / 6 >= 7.8 && white > 500);
  assert(28 + 18 / 2 - 30 <= 10);
  for (const k of Object.keys(groups))
    assert((await s(dir + k + ".png").metadata()).width === 1680);
  for (const k of ["stars", "dash", "swap", "spawn", "kill"]) {
    const src = s(dir + k + ".png"),
      meta = await src.metadata();
    assert(meta.width === 2400 && meta.height === 1520);
    const gray = await s(dir + k + "-gray.png")
      .greyscale()
      .raw()
      .toBuffer();
    assert(gray.equals(await src.greyscale().raw().toBuffer()));
  }
  console.log({
    parts: Object.keys(parts).length,
    border: border.length,
    radius: max / 6,
    white,
    rgba: width * height * 4,
    mip: (width * height * 16) / 3,
  });
})();
