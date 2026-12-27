const tools = "../deepseek/hero-v2/tools/node_modules/";
const sharp = require(tools + "sharp"),
  { MaxRectsPacker } = require(tools + "maxrects-packer"),
  fs = require("fs");
const dest = "game/public/assets/mobs/",
  dir = "concepts/mobs/";
// 在原 alpha 内沿轮廓向内烘边，关节藏入壳体的一端逐渐减弱。
async function rim(input, name, w, h) {
  const bug = name.startsWith("bug_");
  const leg = name === "bug_leg" || name === "strut";
  const color = bug ? [243, 149, 143] : [209, 194, 176];
  const pixels = await sharp(input).ensureAlpha().raw().toBuffer();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const idx = 4 * (y * w + x);
      if (!pixels[idx + 3]) continue;
      let edge = 0;
      for (let dy = -4; dy <= 4; dy++)
        for (let dx = -4; dx <= 4; dx++) {
          const d = Math.hypot(dx, dy);
          if (d > 4.4) continue;
          const a =
            x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h
              ? 0
              : pixels[4 * ((y + dy) * w + x + dx) + 3] / 255;
          edge = Math.max(edge, (1 - a) * Math.min(1, 4.4 - d));
        }
      if (leg) edge *= Math.max(0, Math.min(1, (x / w + y / h - 0.58) * 2));
      else if (bug && y > h * 0.4) edge *= 0.82;
      for (let c = 0; c < 3; c++) pixels[idx + c] = Math.round(pixels[idx + c] * (1 - edge) + color[c] * edge);
    }
  return sharp(pixels, { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toBuffer();
}
const specs = [
  ...["move", "near", "hit"].map((k) => ["bug_" + k, 28, 23]),
  ["bug_leg", 11, 10, 0.166, 0.321],
  ...["move", "near", "hit"].map((k) => ["slime_" + k, 48, k === "hit" ? 40 : 44]),
  ["bubble", 10, 10],
  ["base", 26, 15],
  ["strut", 14, 16, 0.226, 0.224],
  ["horn", 33, 25, 0.46, 0.5],
  ["horn_lit", 33, 25, 0.46, 0.5],
  ...[12, 11, 10, 9, 10, 11].map((w, i) => ["shard_" + i, w, 10]),
  ["burst", 23, 20],
  ["sound", 14, 22, 0.28, 0.5],
  ["foam", 56, 20],
  ["splash", 25, 18, 0.12, 0.89],
  ["spray", 15, 12],
  ["drop", 5, 6],
];
const parts = {},
  poses = {},
  rects = [];
const at = (name, x = 0, y = 0, ...rest) => [name, 384 + x * 8, 384 + y * 8, ...rest];
const smash = [
  at("splash", -3, 8, 0, true),
  at("splash", 3, 8),
  at("burst"),
  at("shard_0", -13, -15, -18),
  at("shard_1", 13, -13, 39),
  at("shard_2", -20, 0, 90),
  at("shard_3", 18, 0, -34),
  at("shard_4", -10, 13, -46),
  at("shard_5", 10, 12, 80),
];
for (const key of ["move", "near", "hit"]) {
  const hit = key === "hit",
    legs = [];
  for (const s of [-1, 1])
    for (const [x, y, a] of [
      [9, -2, -38],
      [9, 2, 1],
      [6, 5, 34],
    ])
      legs.push(at("bug_leg", s * x, y, s * a, s < 0));
  poses["bug_" + key] = [...legs, at("bug_" + key, hit ? 1 : 0, -1, hit ? -8 : 0)];
  poses["slime_" + key] = [at("slime_" + key, 0, hit ? 2 : 0)];
  poses["turret_" + key] = [
    at("strut", 0, 4, 33),
    at("strut", -7, 3, 12, true),
    at("strut", 7, 3, -12),
    at("base", 0, 3),
    at(key === "near" ? "horn_lit" : "horn", 0, -3, hit ? -24 : 0),
  ];
}
poses.bug_death = smash;
poses.slime_death = [
  at("foam", 0, 13),
  at("splash", 2, 8),
  at("splash", -2, 9, 0, true),
  at("burst"),
  ...smash.slice(3, 5),
  ...[
    [-25, -8],
    [23, -17],
    [-2, -22],
    [14, 4],
    [-12, 9],
    [3, 16],
  ].map(([x, y]) => at("bubble", x, y)),
];
poses.turret_death = [
  at("spray", -18, -1, 0, true),
  at("splash", 4, 11),
  at("base", -5, 6, -14),
  at("strut", -22, -7, 134),
  at("strut", 24, 6, -76),
  at("strut", 6, 21, 130),
  at("burst"),
  at("horn", 6, -20, 34),
  at("shard_0", -16, -16),
  at("shard_5", -18, 11),
];
(async () => {
  for (let i = 0; i < specs.length; i++) {
    const [name, width, height, u = 0.5, v = 0.5] = specs[i];
    const w = width * 4,
      h = height * 4,
      x = 384 - 4 * w,
      y = 384 - 4 * h;
    const cell = await sharp(dir + (i < 12 ? "mobs" : "shards") + ".png")
      .extract({ left: (i % 4) * 362, top: Math.floor((i % 12) / 4) * 362, width: 362, height: 362 })
      .ensureAlpha()
      .raw()
      .toBuffer();
    let l = 362,
      r = 0,
      t = 362,
      b = 0;
    for (let j = 0; j < cell.length; j += 4) {
      const p = j / 4,
        col = p % 362,
        row = (p / 362) | 0;
      if (cell[j + 3] < 32) {
        cell[j + 3] = 0;
        continue;
      }
      if (cell[j + 3] > 119) {
        l = Math.min(l, col);
        r = Math.max(r, col);
        t = Math.min(t, row);
        b = Math.max(b, row);
      }
      if (i < 4 && cell[j] > cell[j + 2] * 1.35 && cell[j + 1] < 145) {
        cell[j] *= 0.82;
        cell[j + 1] *= 0.78;
        cell[j + 2] *= 0.82;
      }
    }
    let input = await sharp(cell, { raw: { width: 362, height: 362, channels: 4 } })
      .extract({ left: l, top: t, width: r - l + 1, height: b - t + 1 })
      .resize(w, h, { fit: "fill" })
      .png()
      .toBuffer();
    if (i < 4 || i === 8 || i === 9) input = await rim(input, name, w, h);
    const pivot = [x + Math.round(u * w) * 2, y + Math.round(v * h) * 2];
    const joints = { root: pivot };
    if (name.startsWith("horn")) joints.muzzle = [x + 2 * w, pivot[1]];
    if (name === "bug_leg" || name === "strut") joints.foot = [x + 2 * w - 6, y + 2 * h - 4];
    parts[name] = { x, y, w, h, pivot, joints };
    rects.push({ name, input, width: w + 6, height: h + 6 });
  }
  const pack = new MaxRectsPacker(512, 640, 0, { smart: false, pot: false, square: false });
  pack.addArray(rects);
  if (pack.bins.length !== 1) throw Error("超出图集");
  const sprites = pack.bins[0].rects.map(({ name, input, x, y }) => {
    const left = x + 3,
      top = y + 3;
    Object.assign(parts[name], { left, top });
    return { input, left, top };
  });
  await sharp({ create: { width: 512, height: 640, channels: 4, background: "#00000000" } })
    .composite(sprites)
    .png()
    .toFile(dest + "mobs.png");
  fs.writeFileSync(
    dest + "mobs.json",
    JSON.stringify({ parts, poses, center: [384, 384], unitsPerPixel: 8 }, null, 2) + "\n",
  );
})();
