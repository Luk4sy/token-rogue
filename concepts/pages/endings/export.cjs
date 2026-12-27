const sharp = require("../../deepseek/hero-v2/tools/node_modules/sharp");
const root = "concepts/pages/endings/",
  dest = "game/public/assets/pages/";
const src = (k) => sharp(root + k + ".png");
const blank = () => sharp({ create: { width: 1920, height: 1080, channels: 4, background: "#00000000" } });
const save = async (s, name, q) =>
  s.webp({ quality: q, alphaQuality: 65, effort: 5 }).toFile(dest + name + ".webp");
(async () => {
  for (const key of ["victory", "gameover"]) {
    const win = key === "victory";
    const { data: input, info } = await sharp(
      await src("pagehero")
        .extract({ left: win ? 0 : 887, top: 0, width: 887, height: 887 })
        .png()
        .toBuffer(),
    )
      .trim({ threshold: 14 })
      .resize(win ? 532 : 500)
      .png()
      .toBuffer({ resolveWithObject: true });
    const bg = src(key)
      .resize(1920, 1080, { fit: "fill" })
      .composite([{ input, left: win ? 34 : 55, top: (win ? 879 : 875) - info.height }]);
    await save(bg, key + "_bg", 89);
  }
  // 保持两侧连续，让上下摊位在 720p 也能露全。
  const slices = [];
  for (const [top, height, y, h] of [
    [0, 166, 0, 119],
    [166, 584, 119, 833],
    [750, 191, 952, 128],
  ]) {
    slices.push({
      input: await src("shop")
        .extract({ left: 0, top, width: 1672, height })
        .resize(1920, h, { fit: "fill" })
        .png()
        .toBuffer(),
      left: 0,
      top: y,
    });
  }
  await save(blank().composite(slices), "shop_bg", 88);
  const fx = async (left, width, w, h) =>
    src("pagefx").extract({ left, top: 0, width, height: 724 }).resize(w, h, { fit: "fill" }).png().toBuffer();
  // 右侧破窗的左框从 (1760,291) 延伸至 (1750,405)，水头藏到框后。
  const water = await fx(0, 703, 456, 609);
  const masked = await sharp(water).raw().toBuffer();
  for (let y = 0; y < 609; y++) {
    for (let x = 0; x < 456; x++) {
      const u = 1348 + x, v = 277 + y;
      const d = Math.max(1760 - (v - 291) * 0.085 - u, 292 - (u - 1760) * 0.30 - v, v - 405 + (u - 1750) * 0.19);
      masked[(y * 456 + x) * 4 + 3] *= Math.min(1, Math.max(0, d), Math.max(0, (v - 299) / 12));
    }
  }
  const stream = await sharp(masked, { raw: { width: 456, height: 609, channels: 4 } }).png().toBuffer();
  const clean = async (w, h) => {
    const raw = await sharp(await fx(850, 485, w, h))
      .ensureAlpha()
      .raw()
      .toBuffer();
    for (let j = 0; j < raw.length; j += 4) if (raw[j + 3] < 96) raw.fill(0, j, j + 4);
    return sharp(raw, { raw: { width: w, height: h, channels: 4 } })
      .png()
      .toBuffer();
  };
  const confetti = await clean(336, 292),
    streamers = await clean(301, 404);
  const whale = await fx(1590, 459, 196, 309);
  await save(blank().composite([{ input: stream, left: 1348, top: 277 }]), "victory_water", 80);
  await save(
    blank().composite([
      { input: confetti, left: 100, top: 9 },
      { input: streamers, left: 1370, top: 48 },
    ]),
    "victory_confetti",
    75,
  );
  await save(blank().composite([{ input: whale, left: 363, top: 142 }]), "gameover_whale", 78);
})();
