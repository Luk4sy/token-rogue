const deps = "../deepseek/hero-v2/tools/node_modules/",
  s = require(deps + "sharp"),
  { MaxRectsPacker } = require(deps + "maxrects-packer"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const dir = "concepts/boss-fx/",
  dest = "game/public/assets/boss-fx/",
  pack = new MaxRectsPacker(768, 768, 0, {
    smart: false,
    pot: false,
    square: false,
    allowRotation: false,
  });
const groups = {},
  parts = {};
async function put(group, key, input, w, h, ax = 0.5, ay = 0.5) {
  const px = Math.round(w * ax),
    py = Math.round(h * ay);
  const x = 1024 - 2 * px,
    y = 1024 - 2 * py;
  parts[key] = {
    x,
    y,
    w,
    h,
    pivot: [1024, 1024],
    joints: { root: [1024, 1024] },
  };
  (groups[group] ??= []).push(key);
  let image = await input.resize(w, h, { fit: "fill" }).png().toBuffer();
  if ((group === "F15" || group === "F16") && key !== "crack") {
    const pixels = await s(image).ensureAlpha().raw().toBuffer();
    for (let i = 0; i < pixels.length; i += 4) {
      const shade = Math.min(1, pixels[i] / 105, (255 - pixels[i]) / 72);
      pixels[i] -= Math.round(9 * shade);
      pixels[i+1] -= Math.round(6 * shade);
      pixels[i+2] += Math.round(14 * shade);
    }
    image = await s(pixels, {raw:{width:w,height:h,channels:4}}).png().toBuffer();
  }
  pack.add(w + 8, h + 8, {
    key,
    input: image,
  });
}
async function cut(src, [left, top, width, height], brightness = 1) {
  const data = await s(dir + src + ".png")
    .extract({ left, top, width, height })
    .raw()
    .toBuffer();
  for (let j = 0; j < data.length; j += 4)
    if (data[j + 3] < 100) data.fill(0, j, j + 4);
  return s(data, { raw: { width, height, channels: 4 } })
    .trim({ threshold: 15 })
    .modulate({ brightness });
}
(async () => {
  for (const [k, box, w, h] of [
    ["wall", [0, 0, 728, 212], 208, 48],
    ["break", [728, 0, 720, 212], 208, 36],
    ["mist", [1448, 0, 724, 212], 208, 24],
    ["scrape", [0, 228, 724, 217], 128, 56],
    ["slam", [724, 214, 724, 261], 228, 100],
    ["crack", [1448, 226, 724, 256], 228, 94],
    ["rear", [0, 451, 724, 273], 360, 135],
    ["front", [724, 505, 724, 219], 344, 68],
    ["puddle", [1448, 505, 724, 219], 246, 56],
  ])
    await put(
      ["rear", "front", "puddle"].includes(k) ? "F15" : "F16",
      k,
      (await cut("foam", box)).grayscale().toColourspace("srgb"),
      w,
      h,
      ...(k === "rear" ? [0.5, 0.94] : k === "front" ? [0.5, 0.76] : []),
    );
  for (const [i, key] of [
    "star",
    "gather",
    "focus",
    "flare",
    "gold",
    "gold_fade",
    "magenta",
    "magenta_fade",
    "frame_l",
    "frame_r",
    "glass",
    "rain",
  ].entries()) {
    const row = Math.floor(i / 4),
      col = i % 4,
      xs = row === 1 ? [0, 375, 711, 1090, 1448] : [0, 377, 720, 1088, 1448],
      ys = [0, 413, 666, 1086];
    const size = [
      [96, 96],
      [80, 80],
      [88, 88],
      [146, 80],
      [212, 52],
      [212, 52],
      [212, 52],
      [212, 52],
      [154, 157],
      [154, 157],
      [100, 100],
      [124, 122],
    ][i];
    await put(
      ["F17", "F18", "F19"][row],
      key,
      await cut(
        "magic",
        [xs[col], ys[row], xs[col + 1] - xs[col], ys[row + 1] - ys[row]],
        row === 2 ? 0.71 : 1,
      ),
      ...size,
    );
  }
  await put("S04", "tank", s(dir + "tank.png"), 208, 72);
  for (const [key, color] of Object.entries({
    amber: [255, 142, 39],
    yellow: [255, 211, 51],
    orchid: [229, 102, 255],
  })) {
    for (const [kind, left, top, w, h] of [
      ["strip", 243, 40, 75, 29],
      ["rack", 126, 41, 82, 57],
    ]) {
      const buf = await s("game/public/assets/aquarium/top.webp")
        .extract({ left, top, width: w, height: h })
        .ensureAlpha()
        .raw()
        .toBuffer();
      for (let b = 0; b < buf.length; b += 4) {
        const t = Math.max(buf[b], buf[b + 1]) / 255;
        if (t < 0.28) continue;
        for (let c = 0; c < 3; c++)
          buf[b + c] = Math.min(255, color[c] * t + Math.max(0, t - 0.9) * 320);
      }
      await put(
        "S04",
        kind + "_" + key,
        s(buf, { raw: { width: w, height: h, channels: 4 } }),
        w,
        h,
      );
    }
  }
  assert.equal(pack.bins.length, 1);
  const sprites = pack.bins[0].rects.map((r) => {
    const { key, input } = r.data;
    const left = r.x + 4,
      top = r.y + 4;
    Object.assign(parts[key], { left, top });
    return { input, left, top };
  });
  const border = [];
  for (const [key, y, xs] of [
    ["strip", 27, [140, 448, 750, 1060]],
    ["rack", 35, [84, 208, 514, 995, 1118]],
    ["strip", 730, [95, 436, 764, 1105]],
    ["rack", 735, [170, 509, 688, 1032]],
  ]) {
    for (const x of xs)
      border.push([
        key,
        x,
        y,
        key === "strip" ? 41 : 44,
        y > 712 ? (key === "strip" ? 13 : 21) : key === "strip" ? 16 : 29,
        0,
      ]);
  }
  for (const x of [26, 1174])
    for (const y of [284, 476]) border.push(["strip", x, y, 25, 11, 90]);
  for (const [x, y, w, h, a] of [
    [287, 35, 87, 32],
    [600, 35, 91, 32],
    [913, 35, 88, 32],
    [257, 736, 95, 20],
    [600, 736, 100, 20],
    [944, 736, 95, 20],
    [26, 380, 69, 26, 90],
    [1174, 380, 69, 26, 90],
  ])
    border.push(["tank", x, y, w, h, a || 0]);
  for (const [, x, y, w, h, a] of border) {
    const dx = (a ? h : w) / 2,
      dy = (a ? w : h) / 2;
    assert(x + dx <= 52 || x - dx >= 1148 || y + dy <= 68 || y - dy >= 712);
  }
  await s({
    create: { width: 768, height: 768, channels: 4, background: "#00000000" },
  })
    .composite(sprites)
    .png()
    .toFile(dest + "boss-fx.png");
  fs.writeFileSync(
    dest + "boss-fx.json",
    JSON.stringify(
      {
        parts,
        groups,
        border,
        sequence: {
          F15: [["rear", "front"], ["puddle"]],
          F16: [["scrape"], ["wall", "break", "mist"], ["slam", "crack"]],
          F17: [["gather"], ["focus"], ["flare", "star"]],
          F18: [
            ["gold", "magenta"],
            ["gold_fade", "magenta_fade"],
          ],
          F19: [["frame_l", "frame_r", "glass", "rain"], ["rain"]],
        },
        circles: { star: { center: [48, 48], radius: 48 } },
        reuse: { splash: "water/splash.png", ring: "water/ring.png" },
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    "groups",
    groups,
    "bytes",
    fs.statSync(dest + "boss-fx.png").size,
  );
})();
