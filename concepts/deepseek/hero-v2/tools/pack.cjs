const S = require("sharp"),
  { MaxRectsPacker } = require("maxrects-packer"),
  fs = require("fs"),
  src = "concepts/deepseek/hero-v2/",
  dest = require("./paths.cjs").out + "hero/";
const p = {
  profile: [580, 622],
  dress: [580, 790],
  hair_back: [580, 420],
  tail: [776, 1020],
  leg_l: [454, 880],
  leg_r: [692, 880],
  skirt: [580, 790],
  torso: [580, 790],
  arm_l: [432, 692],
  arm_l_fist: [432, 692],
  frill: [432, 692],
  arm_r: [712, 692],
  head: [580, 622],
  ahoge: [564, 112],
  leg_sit: [450, 910],
  cup: [180, 468],
  dash: [627, 617],
};
for (let f of fs.readdirSync(src))
  if (!f.includes("open") && f.startsWith("hero_eyes")) p[f.slice(5, -4)] = p.head;
(async () => {
  const rects = [],
    json = {},
    old = require("../../../../game/public/assets/hero/hero.json");
  for (const [name, pivot] of Object.entries(p)) {
    const path = src + "hero_" + name + ".png";
    const { data, info } = await S(path)
      .resize(627)
      .png()
      .toBuffer()
      .then((a) => S(a).trim({ threshold: 1 }).png().toBuffer({ resolveWithObject: true }));
    const { width: w, height: h, trimOffsetLeft, trimOffsetTop } = info;
    rects.push({ width: w + 6, height: h + 6, name, input: data });
    json[name] = { x: -2 * trimOffsetLeft, y: -2 * trimOffsetTop, w, h, pivot };
  }
  console.log(rects.reduce((s, r) => s + r.width * r.height, 0));
  const pack = new MaxRectsPacker(1024, 1024, 0, { smart: false, pot: false, square: false });
  pack.addArray(rects);
  if (pack.bins.length > 1) throw Error(pack.bins[1].rects.map((r) => r.name));
  const parts = pack.bins[0].rects.map(({ name, input, x, y }) => {
    const left = x + 3,
      top = y + 3;
    Object.assign(json[name], { left, top, joints: old[name]?.joints });
    return { input, left, top };
  });
  await S({ create: { width: 1024, height: 1024, channels: 4, background: "#00000000" } })
    .composite(parts)
    .png()
    .toFile(dest + "hero.png");
  fs.writeFileSync(dest + "hero.json", JSON.stringify(json, null, 2) + "\n");
})();
