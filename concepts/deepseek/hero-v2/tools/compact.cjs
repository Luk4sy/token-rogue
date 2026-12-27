const sharp = require("sharp"),
  fs = require("node:fs"),
  assert = require("node:assert/strict"),
  { MaxRectsPacker } = require("maxrects-packer");
const root = "concepts/deepseek/hero-v2/atlas-old/",
  out = "game/public/assets/hero/";
const read = (n) => JSON.parse(fs.readFileSync(root + n + ".json"));
const hero = read("hero"),
  rx = read("reactions");
const rects = [],
  parts = {},
  mapping = {},
  inputs = {};
let oldPixels = 0,
  oldBytes = 0;
async function source(n) {
  const file = root + n + ".png";
  oldBytes += fs.statSync(file).size;
  const {
    data,
    info: { width, height },
  } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  oldPixels += width * height;
  return { data, width, height };
}
function add(name, src, p, old) {
  parts[name] = { ...p };
  mapping[old] = name;
  rects.push({ name, width: p.w + 6, height: p.h + 6 });
  inputs[name] = crop(src, p);
}
function crop(src, p) {
  const out = Buffer.alloc(p.w * p.h * 4);
  for (let i = 0; i < p.h; i++) {
    const k = ((p.top + i) * src.width + p.left) * 4;
    src.data.copy(out, i * p.w * 4, k, k + p.w * 4);
  }
  return out;
}
(async () => {
  const h = await source("hero"),
    r = await source("reactions");
  for (const key of ["hair_back", "tail", "ahoge", "leg_l", "arm_l", "arm_l_fist"])
    add("side_" + key, h, hero[key], "hero.png/" + key);
  for (const [key, p] of Object.entries(rx.parts)) add(key, r, p, "reactions.png/" + key);
  for (const key of ["calm", "blink", "hit", "shout", "surf", "stand", "support", "bent"]) {
    const s = await source(key);
    const meta = ["calm", "blink", "hit", "shout"].includes(key)
      ? hero.profile
      : key === "surf"
        ? { pivot: [600, 390] }
        : key === "stand"
          ? { pivot: [326, 194] }
          : {};
    add(key, s, { x: 0, y: 0, ...meta, left: 0, top: 0, w: s.width, h: s.height }, key + ".png");
  }
  let best;
  for (let width = 1024; width <= 2048; width += 16) {
    const pack = new MaxRectsPacker(width, 2100, 0, { smart: false, pot: false, square: false });
    pack.addArray(rects.map((r) => ({ ...r })));
    if (pack.bins.length !== 1) continue;
    const list = pack.bins[0].rects,
      height = Math.max(...list.map((p) => p.y + p.height));
    if (!best || width * height < best.width * best.height) best = { width, height, list };
  }
  const { width, height, list } = best,
    data = Buffer.alloc(width * height * 4);
  for (const { name, x, y } of list) {
    const p = parts[name];
    p.left = x + 3;
    p.top = y + 3;
    for (let i = 0; i < p.h; i++)
      inputs[name].copy(data, ((p.top + i) * width + p.left) * 4, i * p.w * 4, (i + 1) * p.w * 4);
  }
  const encode = () => sharp(data, { raw: { width, height, channels: 4 } });
  const bytes = await encode().png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
  const decoded = await sharp(bytes).ensureAlpha().raw().toBuffer();
  console.log({
    width,
    height,
    oldBytes,
    oldPixels,
    newBytes: bytes.length,
    oldMiB: oldPixels / 196608,
    newMiB: (width * height) / 196608,
  });
  for (const [name, p] of Object.entries(parts)) {
    const actual = crop({ data: decoded, width }, p);
    const diff = actual.reduce((count, v, i) => count + Number(v !== inputs[name][i]), 0);
    assert.equal(diff, 0, name);
    console.log(name, diff);
  }
  assert(decoded.equals(data), "RGBA 存在差异");
  const { left, top, ...profile } = hero.profile;
  const cfg = { image: "compact.png", width, height, parts, profile, poses: rx.poses, mapping };
  fs.writeFileSync(out + cfg.image, bytes);
  fs.writeFileSync(out + "compact.json", JSON.stringify(cfg, null, 2) + "\n");
})();
