const tools = "../deepseek/hero-v2/tools/node_modules/";
const sharp = require(tools + "sharp"),
  { MaxRectsPacker } = require(tools + "maxrects-packer"),
  fs = require("fs");
const out = "game/public/assets/surge/",
  dir = "concepts/surge/";
const parts = {},
  rects = [],
  center = [1024, 1024];
const row = (k, x = 0, y = 0, ...rest) => [k, 1024 + x * 8, 1024 + y * 8, ...rest];
const poses = {
  mini_turret: [row("base"), row("barrel", 0, 8)],
  mini_turret_red: [row("base"), row("barrel", 0, 8), row("crown", 0, -16, -9)],
  level: [row("pool", 0, 46), row("column", 0, 46), row("crest", 0, -4)],
  merge: [row("stream", -14, 0, -34), row("stream", 14, 0, 146), row("flash")],
  hit: [row("impact"), row("spray", 12, -5), row("spray", -10, 7, 180)],
};
const spec = [
  ["gem", 20, 20, [45, 42, 224, 225]],
  ["blade", 80, 7, [325, 138, 286, 44]],
  ["hoop", 42, 42, [650, 34, 262, 251]],
  ["burst", 140, 140],
  ["base", 37, 31, [30, 352, 250, 236]],
  ["barrel", 21, 12, [350, 397, 246, 150], 0.15, 0.57],
  ["crown", 19, 14, [678, 390, 210, 162]],
  ["orb", 14, 14, [985, 359, 224, 220]],
  ["impact", 44, 42, [22, 645, 274, 264]],
  ["spray", 32, 28, [350, 664, 245, 222]],
  ["landing", 58, 26, [631, 701, 304, 163]],
  ["drop", 5, 7, [1040, 695, 116, 173]],
  ["pool", 94, 27, [10, 1044, 294, 113]],
  ["column", 46, 50, [409, 976, 124, 223], 0.5, 1],
  ["crest", 98, 36, [630, 1030, 306, 142], 0.5, 0.87],
  ["stream", 44, 43, [970, 979, 266, 218]],
];
const clamp = (t) => Math.max(0, Math.min(1, t));
async function add(name, w, h, u, v, pixels, mask = false) {
  const x = 1024 - w,
    y = 1024 - h,
    pivot = [x + Math.round(w * u) * 2, y + Math.round(h * v) * 2];
  const joints = { root: pivot };
  if (name === "base") Object.assign(joints, { barrel: [1024, 1088], crown: [1024, 896] });
  if (name === "barrel") joints.muzzle = [x + 2 * w, pivot[1]];
  parts[name] = { x, y, w, h, pivot, joints };
  let input = await sharp(pixels, { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toBuffer();
  if (name === "tip" || name === "blade")
    input = await sharp(input)
      .extend({ left: 3, right: 3, top: 0, bottom: 0, extendWith: "copy" })
      .png()
      .toBuffer();
  rects.push({ name, input, width: w + 6, height: h + 6 });
  if (!mask) return;
  // 同一白色剪影供四阶染色，合并在本体背面，不在部件之间画分隔线。
  const W = w + 8,
    H = h + 8,
    alpha = Buffer.alloc(W * H * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = pixels[(y * w + x) * 4 + 3];
      if (!a) continue;
      for (let dy = -4; dy <= 4; dy++)
        for (let dx = -4; dx <= 4; dx++) {
          const k = ((y + 4 + dy) * W + x + 4 + dx) * 4;
          const v = Math.round(clamp(4.45 - Math.hypot(dx, dy)) * a);
          if (v > alpha[k + 3]) {
            alpha[k] = alpha[k + 1] = alpha[k + 2] = 255;
            alpha[k + 3] = v;
          }
        }
    }
  await add(name + "_rim", W, H, (Math.round(w * u) + 4) / W, (Math.round(h * v) + 4) / H, alpha);
}
// 将原稿由内向外的水刺沿半径翻到圆内，白色水线严格落在事件圆边。
function inward(src) {
  const buf = Buffer.alloc(560 * 560 * 4);
  for (let y = 0; y < 560; y++)
    for (let x = 0; x < 560; x++) {
      const u = x + 0.5 - 280,
        v = y + 0.5 - 280,
        d = Math.hypot(u, v);
      if (d >= 280 || d < 103) continue;
      const r = 74 + (280 - d) * 0.435;
      const X = 1097 + (u / d) * r,
        Y = 157 + (v / d) * r * 0.965;
      const ix = Math.floor(X),
        iy = Math.floor(Y),
        k = (y * 560 + x) * 4;
      for (let c = 0; c < 4; c++) {
        let value = 0;
        for (let a = 0; a <= 1; a++)
          for (let b = 0; b <= 1; b++)
            value +=
              src[((iy + b) * 1254 + ix + a) * 4 + c] * (1 - Math.abs(X - ix - a)) * (1 - Math.abs(Y - iy - b));
        const rim = clamp((d - 271) / 6);
        buf[k + c] = Math.round(
          c === 3
            ? Math.max(255 * rim, 255 * clamp((value - 62) / 190) * clamp((d - 103) / 12))
            : value * (1 - rim) + [194, 250, 255][c] * rim,
        );
      }
    }
  return buf;
}
(async () => {
  const src = await sharp(dir + "sheet.png")
    .ensureAlpha()
    .raw()
    .toBuffer();
  for (const [name, width, height, crop, u = 0.5, v = 0.5] of spec) {
    const w = width * 4,
      h = height * 4;
    if (name === "burst") {
      await add(name, w, h, u, v, inward(src));
      continue;
    }
    const [left, top, W, H] = crop;
    const pixels = await sharp(src, { raw: { width: 1254, height: 1254, channels: 4 } })
      .extract({ left, top, width: W, height: H })
      .raw()
      .toBuffer();
    let l = W,
      t = H,
      r = 0,
      b = 0;
    for (let k = 0; k < pixels.length; k += 4) {
      const x = (k / 4) % W,
        y = (k / 4 / W) | 0;
      if (name === "base" && ((y < 39 && x > 147) || (x > 193 && y < 73))) pixels[k + 3] = 0;
      pixels[k + 3] = Math.round(255 * clamp((pixels[k + 3] - 72) / 173));
      if (pixels[k + 3] > 110) {
        l = Math.min(l, x);
        t = Math.min(t, y);
        r = Math.max(r, x);
        b = Math.max(b, y);
      }
      if (name === "stream") for (let c = 0; c < 3; c++) pixels[k + c] = Math.round(184 + pixels[k + c] * 0.275);
    }
    const data = await sharp(pixels, { raw: { width: W, height: H, channels: 4 } })
      .extract({ left: l, top: t, width: r - l + 1, height: b - t + 1 })
      .resize(w, h, { fit: "fill" })
      .raw()
      .toBuffer();
    if (name === "column")
      for (let j = 0; j < w * h; j++) {
        const v = ((j / w) | 0) / h;
        data[j * 4 + 3] *= clamp(v * 7) * clamp((1 - v) * 7);
      }
    if (name === "orb")
      for (let j = 0; j < w * h; j++) {
        const dist = Math.hypot((j % w) + 0.5 - w / 2, Math.floor(j / w) + 0.5 - h / 2);
        data[4 * j + 3] = dist >= 28 ? 0 : Math.max(data[4 * j + 3], Math.round(255 * clamp((dist - 24) / 2)));
      }
    if (name === "blade") {
      const slice = (left, width) =>
        sharp(data, { raw: { width: w, height: h, channels: 4 } })
          .extract({ left, top: 0, width, height: h })
          .raw()
          .toBuffer();
      const cap = await slice(0, 128),
        mid = await slice(128, 64);
      for (let j = 0; j < h; j++)
        for (let i = 0; i < 4; i++) {
          const a = cap[(j * 128 + 127) * 4 + i];
          for (let x = 0; x < 64; x++) {
            const p = (j * 64 + x) * 4 + i,
              k = clamp(Math.min(x, 63 - x) / 10);
            mid[p] = Math.round(a * (1 - k) + mid[p] * k);
          }
        }
      await add("tip", 128, h, 0, 0.5, cap);
      await add("blade", 64, h, 0, 0.5, mid);
      continue;
    }
    if (name === "gem") {
      const flash = Buffer.from(data);
      for (let j = 0; j < w * h; j++)
        for (let i = 0; i < 3; i++) flash[4 * j + i] = Math.round(201 + flash[4 * j + i] * 0.21);
      await add("flash", w, h, u, v, flash);
    }
    await add(name, w, h, u, v, data, ["base", "barrel", "gem"].includes(name));
  }
  const pack = new MaxRectsPacker(1024, 1024, 0, { smart: false, pot: false, square: false });
  pack.addArray(rects);
  if (pack.bins.length !== 1) throw Error("超出图集");
  const sprites = pack.bins[0].rects.map(({ name, input, x, y }) => {
    const left = x + 3,
      top = y + 3;
    Object.assign(parts[name], { left, top });
    return { input, left: name === "tip" || name === "blade" ? left - 3 : left, top };
  });
  const height = Math.ceil(Math.max(...Object.values(parts).map((p) => p.top + p.h + 3)) / 16) * 16;
  await sharp({ create: { width: 1024, height, channels: 4, background: "#00000000" } })
    .composite(sprites)
    .png()
    .toFile(out + "surge.png");
  const circles = { burst: { center: [280, 280], radius: 280 }, orb: { center: [28, 28], radius: 28 } };
  fs.writeFileSync(
    out + "surge.json",
    JSON.stringify({ parts, poses, center, unitsPerPixel: 8, circles }, null, 2) + "\n",
  );
  console.log(height, parts.burst, parts.orb);
})();
