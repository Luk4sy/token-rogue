const tools = "../deepseek/hero-v2/tools/node_modules/";
const sharp = require(tools + "sharp"),
  { MaxRectsPacker } = require(tools + "maxrects-packer"),
  fs = require("fs");
const out = "game/public/assets/whales/",
  dir = "concepts/whales/";
const parts = {},
  rects = [];
const center = [1024, 1024];
const row = (k, x = 0, y = 0, ...rest) => [k, 1024 + x * 8, 1024 + y * 8, ...rest];
const poses = {
  whale_gun: [row("dart_tail", -10, 1), row("dart"), row("dart_fin", 1, 3)],
  boom_whale: [row("ball_tail", -22, -5, 24), row("ball")],
  spirit: [row("fluke", -59, 6), row("stock", -14, -1), row("spirit", 38, 0), row("pectoral", 45, 5)],
};
const tiers = [
  ["#cbd5e1", 0, 0, 0],
  ["#38bdf8", 26, 0, 0],
  ["#a78bfa", 48, 3, 0],
  ["#fb5660", 52, 3, 2],
].map(([tint, wakeLength, bubbles, stars]) => ({ tint, wakeLength, bubbles, stars }));
const body = [
  ["dart", 29, 24, 0.5, 0.54, [223, 70, 380, 250]],
  ["dart_tail", 14, 14, 0.76, 0.5, [700, 90, 280, 230]],
  ["dart_fin", 10, 7, 0.8, 0.22, [1000, 90, 260, 230]],
  ["ball", 58, 62, 0.5, 0.535, [215, 350, 350, 350]],
  ["ball_tail", 24, 24, 0.76, 0.48, [660, 387, 300, 300]],
  ["bubble", 7, 7, 0.5, 0.5, [1050, 420, 195, 200]],
  ["spirit", 124, 46, 0.5, 0.5, [10, 750, 620, 260]],
  ["stock", 62, 22, 0.8, 0.5, [692, 780, 235, 158]],
  ["fluke", 52, 44, 0.8, 0.52, [928, 730, 281, 260]],
  ["pectoral", 47, 32, 0.85, 0.13, [1196, 790, 238, 210]],
];
const fx = [
  ["wake", 52, 9, 1, 0.61],
  ["jet", 30, 13, 0.04, 0.55],
  ["impact", 23, 19, 0.14, 0.89],
  ["line", 24, 4, 0, 0.5, [1160, 150, 192, 100]],
  ["arc", 38, 56, 0.5, 0.5],
  ["dashes", 38, 56, 0.5, 0.5],
  ["ring", 58, 57, 0.5, 0.5],
  ["vortex", 50, 50, 0.5, 0.5],
  ["spike_1", 18, 6, 0.1, 0.5],
  ["spike_2", 17, 8, 0.1, 0.5],
  ["spike_3", 21, 10, 0.1, 0.5],
  ["star", 9, 9, 0.5, 0.5],
];
const clamp = (t) => Math.max(0, Math.min(1, t));
async function add(name, w, h, u, v, pixels, mask = false) {
  const x = 1024 - w * 4,
    y = 1024 - h * 4,
    pivot = [x + Math.round(w * u) * 2, y + Math.round(h * v) * 2];
  const joints = { root: pivot };
  for (const [child, x, y] of {
    dart: [
      ["tail", -10, 1],
      ["fin", 1, 3],
    ],
    ball: [["tail", -22, -5]],
    spirit: [
      ["stock", -52, -1],
      ["fin", 7, 5],
    ],
    stock: [["fluke", -45, 7]],
  }[name] || [])
    joints[child] = [pivot[0] + 8 * x, pivot[1] + 8 * y];
  parts[name] = { x, y, w, h, pivot, joints };
  const input = await sharp(pixels, { raw: { width: w, height: h, channels: 4 } })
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
(async () => {
  for (const [list, file] of [
    [body, "whaleparts"],
    [fx, "whalefx"],
  ])
    for (const [i, [name, width, height, u, v, crop]] of list.entries()) {
      const [left, top, W, H] = crop || [(i % 4) * 362, ((i / 4) | 0) * 362, 362, 362];
      const pixels = await sharp(dir + file + ".png")
        .extract({ left, top, width: W, height: H })
        .ensureAlpha()
        .raw()
        .toBuffer();
      let l = W,
        t = H,
        r = 0,
        b = 0;
      for (let k = 0; k < pixels.length; k += 4) {
        const x = (k / 4) % W,
          y = (k / 4 / W) | 0;
        if (
          (name === "pectoral" && x < 20 && y < 120) ||
          (name === "fluke" && x > 258 && y > 190) ||
          (name === "spirit" && x > 600 && y > 132) ||
          pixels[k + 3] < 48
        ) {
          pixels[k + 3] = 0;
          continue;
        }
        if (pixels[k + 3] > 145) {
          l = Math.min(l, x);
          t = Math.min(t, y);
          r = Math.max(r, x);
          b = Math.max(b, y);
        }
      }
      if (name === "line") {
        l = 0;
        r = W - 1;
      }
      const w = 4 * width,
        h = 4 * height;
      let data = await sharp(pixels, { raw: { width: W, height: H, channels: 4 } })
        .extract({ left: l, top: t, width: r - l + 1, height: b - t + 1 })
        .resize(w, h, { fit: "fill" })
        .raw()
        .toBuffer();
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const k = (y * w + x) * 4;
          if (name === "dart" || name === "spirit") data[k + 3] *= clamp((x / w - 0.048) * 21);
          if (name === "spirit" && x < w * 0.48) {
            const cut = 0.045 + Math.max(0, y / h - 0.49) * 0.51;
            data[k + 3] *= clamp((x / w - cut) * 24);
          }
          if (name === "stock") data[k + 3] *= clamp((0.9 - x / w) * 17) * clamp((x / w - 0.03) * 14);
          if (name === "fluke") data[k + 3] *= clamp((0.94 - x / w) * 22);
          if (name === "line" && x >= w - 8)
            for (let c = 0; c < 4; c++)
              data[k + c] = Math.round((data[k + c] * (w - 1 - x)) / 7 + (data[y * w * 4 + c] * (x - w + 8)) / 7);
        }
      // 保留原蒙皮的 alpha 和连接处，只取全息稿的颜色。
      if (list === body && i >= 6) {
        const rgb = await sharp(dir + "holo.png")
          .extract({ left: left + l, top: top + t, width: r - l + 1, height: b - t + 1 })
          .flatten({ background: "#edffff" })
          .resize(w, h, { fit: "fill" })
          .raw()
          .toBuffer();
        for (let j = 0; j < w * h; j++) {
          const u = (j % w) / w,
            v = Math.floor(j / w) / h;
          if (name === "stock") data[4 * j + 3] *= clamp((0.94 - u - Math.abs(v - 0.51) * 0.26) * 12);
          if (name === "fluke") data[4 * j + 3] *= clamp((0.96 - u - Math.abs(v - 0.47) * 1.1) * 20);
          data[j * 4] = rgb[j * 3];
          data[j * 4 + 1] = Math.min(255, Math.max(142, 1.6 * rgb[j * 3 + 1] - 150));
          data[j * 4 + 2] = rgb[j * 3 + 2];
        }
      }
      await add(name, w, h, u, v, data, list === body && i < 5);
    }
  const pack = new MaxRectsPacker(1024, 1024, 0, { smart: false, pot: false, square: false });
  pack.addArray(rects);
  if (pack.bins.length > 1) throw Error("超过上限");
  const sprites = pack.bins[0].rects.map(({ name, input, x, y }) => {
    const left = x + 3,
      top = y + 3;
    Object.assign(parts[name], { left, top });
    return { input, left, top };
  });
  await sharp({ create: { width: 1024, height: 720, channels: 4, background: "#00000000" } })
    .composite(sprites)
    .png()
    .toFile(out + "whales.png");
  fs.writeFileSync(
    out + "whales.json",
    JSON.stringify({ parts, poses, tiers, center, unitsPerPixel: 8 }, null, 2) + "\n",
  );
})();
