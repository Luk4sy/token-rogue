const s = require("../../deepseek/hero-v2/tools/node_modules/sharp"),
  fs = require("fs"),
  assert = require("node:assert/strict");
const dir = "game/public/assets/aquarium/big/",
  layout = require("../../../game/public/assets/aquarium/big/layout.json");
(async () => {
  let bytes = 0,
    rgba = 0,
    mip = 0;
  const pixels = new Uint8Array(1800 * 1140);
  for (const name of fs.readdirSync(dir).filter((x) => x.endsWith(".webp"))) {
    const { width, height } = await s(dir + name).metadata();
    bytes += fs.statSync(dir + name).size;
    rgba += width * height * 4;
    for (
      let w = width, h = height;
      ;
      w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)
    ) {
      mip += w * h * 4;
      if (w === 1 && h === 1) break;
    }
  }
  console.log({
    bytes,
    rgba,
    mip,
    json: fs.statSync(dir + "layout.json").size,
    lights: layout.lights.length,
  });
  for (const [name, x, y, w, h] of layout.walls) {
    const alpha = await s(dir + name + ".webp")
      .ensureAlpha()
      .extractChannel("alpha")
      .resize(w, h, { fit: "fill", kernel: "nearest" })
      .raw()
      .toBuffer();
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++)
        if (alpha[j * w + i] > 127) pixels[(y + j) * 1800 + x + i]++;
  }
  for (let y = 0; y < 1140; y++)
    for (let x = 0; x < 1800; x++) {
      const expected = x < 52 || x >= 1748 || y < 68 || y >= 1092;
      if (pixels[y * 1800 + x] !== Number(expected))
        throw Error("wall " + x + "," + y);
    }
  for (const [, x, y, w, h, a] of layout.lights)
    assert(
      a
        ? x + h / 2 <= 52 || x - h / 2 >= 1748
        : y + h / 2 <= 68 || y - h / 2 >= 1092,
    );
  for (let u = 0; u <= 600; u++)
    for (let v = 0; v <= 380; v++)
      assert(
        layout.marks.some(
          ([, x, y, w, h]) =>
            x - w / 2 >= u &&
            x + w / 2 <= u + 1200 &&
            y - h / 2 >= v &&
            y + h / 2 <= v + 760,
        ),
      );
  const [w, h] = layout.period,
    tile = await s(dir + "floor.webp")
      .removeAlpha()
      .raw()
      .toBuffer();
  for (let i = 0; i < w * 3; i++)
    assert.equal(tile[i], tile[(h - 1) * w * 3 + i]);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < 3; i++)
      assert.equal(tile[j * w * 3 + i], tile[((j + 1) * w - 1) * 3 + i]);
  const world = await s(__dirname + "/world.png")
    .extract({ left: 104, top: 136, width: 3392, height: 2048 })
    .removeAlpha()
    .raw()
    .toBuffer();
  const luma = (i) =>
    (world[i] * 0.2126 + world[i + 1] * 0.7152 + world[i + 2] * 0.0722) / 255;
  let total = 0,
    peak = 0;
  for (let y = 0; y < 2048; y += 128)
    for (let x = 0; x < 3392; x += 128) {
      let sum = 0,
        n = 0;
      for (let j = y; j < y + 128; j++)
        for (let i = x; i < Math.min(3392, x + 128); i++) {
          sum += luma(3 * (j * 3392 + i));
          n++;
        }
      total += sum;
      peak = Math.max(peak, sum / n);
    }
  console.log({ mean: total / 3392 / 2048, peakBlock: peak });
  assert(total / 3392 / 2048 <= 0.18);
  const { channels } = await s(dir + "edge.webp").stats();
  const textureAlpha = channels[3].max / 255;
  const effectiveAlpha = textureAlpha * layout.edge.alpha;
  console.log({ textureAlpha, layerAlpha: layout.edge.alpha, effectiveAlpha });
  assert(effectiveAlpha >= 0.1 && effectiveAlpha <= 0.15, "S11 边光实际峰值须在 10%～15% 之间");
})();
