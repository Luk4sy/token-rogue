const sharp = require("../../deepseek/hero-v2/tools/node_modules/sharp");
// 只替换发带到鲸尾之间的流动发梢。软边留给发根与外侧的背景。
module.exports = async function (bg, dest) {
  const box = { left: 600, top: 220, width: 360, height: 360 };
  const raw = { width: 360, height: 360, channels: 4 };
  const hair = await sharp(bg).extract(box).ensureAlpha().raw().toBuffer();
  const patch = await sharp("concepts/pages/endings/locksClean.png").resize(360).ensureAlpha().raw().toBuffer();
  const polygon = [
    [80, 120],
    [150, 116],
    [204, 80],
    [245, 91],
    [245, 78],
    [284, 54],
    [340, 90],
    [334, 139],
    [420, 165],
    [426, 308],
    [366, 307],
    [303, 357],
    [255, 370],
    [204, 340],
    [180, 420],
    [106, 450],
    [8, 402],
    [3, 325],
    [14, 264],
    [69, 227],
  ];
  for (let j = 0; j < 360 * 360; j++) {
    const x = ((j % 360) * 520) / 360,
      y = (Math.floor(j / 360) * 520) / 360;
    let inside = false,
      d = 1000;
    polygon.forEach(([a, b], i) => {
      const [u, v] = polygon[(i + 1) % polygon.length];
      if (b > y !== v > y && x < ((u - a) * (y - b)) / (v - b) + a) inside = !inside;
      const t = Math.max(0, Math.min(1, ((x - a) * (u - a) + (y - b) * (v - b)) / ((u - a) ** 2 + (v - b) ** 2)));
      d = Math.min(d, Math.hypot(x - a - t * (u - a), y - b - t * (v - b)));
    });
    const distance = inside ? d : -d;
    const opacity = (n) => Math.round(255 * Math.max(0, Math.min(1, n)));
    patch[j * 4 + 3] = opacity((distance + 4) / 10);
    hair[j * 4 + 3] = opacity((distance + 13) / 6);
  }
  const layer = (data) => sharp(data, { raw }).png().toBuffer();
  const empty = sharp({ create: { width: 1920, height: 1080, channels: 4, background: "#00000000" } });
  const exportPatch = async (s, data, file, quality) =>
    s
      .composite([{ input: await layer(data), left: box.left, top: box.top }])
      .webp({ quality })
      .toFile(dest + file + ".webp");
  await exportPatch(sharp(bg), patch, "title_bg", 92);
  await exportPatch(empty, hair, "title_hair", 96);
};
