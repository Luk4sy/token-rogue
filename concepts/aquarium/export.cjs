const sharp = require("../deepseek/hero-v2/tools/node_modules/sharp");
const a = "concepts/aquarium/",
  dest = "game/public/assets/aquarium/",
  title = "game/public/assets/pages/";
const empty = (width, height) => sharp({ create: { width, height, channels: 4, background: "#00000000" } });
const cut = (file, left, top, width, height) => sharp(a + file + ".png").extract({ left, top, width, height });
async function main() {
  // Four wall strips and floor scale independently in Pixi. Sample the quiet floor inside the pipes.
  const floor = await cut("arena", 140, 155, 1299, 788).removeAlpha().raw().toBuffer();
  for (let i = 0; i < floor.length; i += 3) {
    const level = 0.2126 * floor[i] + 0.7152 * floor[i + 1] + 0.0722 * floor[i + 2];
    const k = Math.min(1, 46 / level);
    for (let j = i; j < i + 3; j++) floor[j] = Math.floor(floor[j] * k);
  }
  await sharp(floor, { raw: { width: 1299, height: 788, channels: 3 } })
    .webp({ quality: 93 })
    .toFile(dest + "floor.webp");
  for (const [name, x, y, w, h] of [
    ["left", 0, 143, 72, 701],
    ["right", 1504, 143, 72, 701],
  ])
    await cut("arena", x, y, w, h)
      .webp({ quality: 93 })
      .toFile(dest + name + ".webp");
  for (const [name, y, h, cy, ch, height] of [
    ["top", 0, 61, 0, 144, 136],
    ["bottom", 941, 57, 839, 159, 96],
  ]) {
    const slices = await Promise.all(
      [
        [0, cy, 167, ch, 167],
        [167, y, 1242, h, 2066],
        [1409, cy, 167, ch, 167],
      ].map(([x, t, w, hh, width]) =>
        cut("arena", x, t, w, hh).resize(width, height, { fit: "fill" }).png().toBuffer(),
      ),
    );
    await empty(2400, height)
      .composite(slices.map((input, i) => ({ input, left: [0, 167, 2233][i], top: 0 })))
      .webp({ quality: 94 })
      .toFile(dest + name + ".webp");
  }
  const { data, info } = await cut("water", 0, 0, 1774, 540)
    .resize(640)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) data[i + 3] *= Math.max(0, (data[i] - 185) / 70);
  await sharp(data, { raw: info })
    .webp({ quality: 90 })
    .toFile(dest + "ripple.webp");
  const bg = await sharp("concepts/pages/title.png")
    .resize(1920, 1044, { fit: "fill" })
    .extend({ bottom: 36, extendWith: "mirror" })
    .removeAlpha()
    .png()
    .toBuffer();
  await sharp(bg)
    .webp({ quality: 92 })
    .toFile(title + "title_bg.webp");
  const hair = await sharp(bg)
    .extract({ left: 660, top: 268, width: 241, height: 233 })
    .ensureAlpha()
    .raw()
    .toBuffer();
  for (let i = 0; i < hair.length; i += 4) {
    const x = (i / 4) % 241,
      y = Math.floor(i / 4 / 241);
    hair[i + 3] =
      255 *
      Math.max(
        0,
        Math.min(
          1,
          (1 - ((x - 115) / 122) ** 2 - ((y - 112) / 125) ** 2) * 3,
          (x - 11) / 28,
          (216 - y) / 32,
          (y - 4) / 16,
        ),
      );
  }
  const ends = await sharp(hair, { raw: { width: 241, height: 233, channels: 4 } })
    .resize(244, 236)
    .png()
    .toBuffer();
  await empty(1920, 1080)
    .composite([{ input: ends, left: 660, top: 266 }])
    .webp({ quality: 96 })
    .toFile(title + "title_hair.webp");
  const fx = await Promise.all(
    [
      [72, 394, 200, 127],
      [526, 311, 882, 244],
      [913, 407, 660, 802],
      [1344, 339, 96, 701],
    ].map(async ([x, w, left, top]) => ({
      input: await cut("water", x, 555, w, 321)
        .resize(Math.floor(w * 0.45))
        .png()
        .toBuffer(),
      left,
      top,
    })),
  );
  await empty(1920, 1080)
    .composite(fx)
    .webp({ quality: 91 })
    .toFile(title + "title_fx.webp");
  const guides = [];
  for (const [x, y, w, h, color] of [
    [240, 130, 1440, 820, "#e6fcff"],
    [240, 130, 800, 820, "#38ff9e"],
    [1120, 0, 740, 1080, "#ffc42e"],
  ])
    for (const [left, top, width, height] of [
      [x, y, w, 4],
      [x, y + h - 4, w, 4],
      [x, y, 4, h],
      [x + w - 4, y, 4, h],
    ])
      guides.push({ input: { create: { width, height, channels: 3, background: color } }, left, top });
  await sharp(bg).composite(guides).png().toFile("concepts/pages/title-safe.png");
}
main();
