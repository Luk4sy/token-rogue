const deps = "../../deepseek/hero-v2/tools/node_modules/",
  s = require(deps + "sharp"),
  fs = require("node:fs"),
  { MaxRectsPacker } = require(deps + "maxrects-packer");
const base = "game/public/assets/aquarium/big/",
  layout = require("../../../" + base + "layout.json");
const parts = {},
  tiles = [],
  groups = [];
async function put(key, img, w, h, px = w / 2, py = h / 2) {
  const input = await img.resize(w, h, { fit: "fill" }).png().toBuffer();
  parts[key] = {
    x: 512 - 2 * px,
    y: 512 - 2 * py,
    w,
    h,
    pivot: [512, 512],
    joints: { root: [512, 512] },
  };
  tiles.push({ key, input, width: w + 6, height: h + 6 });
}
(async () => {
  for (const [key, left, top, width, height, w, h] of [
    ["jelly", 207, 84, 390, 861, 84, 188],
    ["tetra", 904, 174, 404, 307, 76, 52],
    ["minnow", 858, 603, 458, 187, 76, 32],
  ]) {
    const buf = await s(__dirname + "/animals.png")
      .extract({ left, top, width, height })
      .raw()
      .toBuffer();
    for (let i = 3; i < buf.length; i += 4)
      if (buf[i] < 22) buf.fill(0, i - 3, i + 1);
    await put(key, s(buf, { raw: { width, height, channels: 4 } }), w, h);
  }
  await put("glass", s("concepts/boss-fx/tank.png").removeAlpha(), 208, 74);
  await put(
    "column",
    s(__dirname + "/dry.png").extract({
      left: 1046,
      top: 107,
      width: 279,
      height: 815,
    }),
    72,
    208,
  );
  const dry = await s(__dirname + "/dry.png")
    .resize(360, 280, { fit: "fill" })
    .png()
    .toBuffer();
  for (const [key, left, top, height] of [
    ["upper", 4, 116, 149],
    ["lower", 124, 5, 131],
  ]) {
    const buf = await s(dry)
      .extract({ left, top, width: 104, height })
      .ensureAlpha()
      .raw()
      .toBuffer();
    for (let y = 0; y < height; y++)
      for (let x = 0; x < 104; x++) {
        const d = Math.min(
          x,
          103 - x,
          key === "lower" ? 30 : y,
          height - 1 - y,
        );
        buf[(y * 104 + x) * 4 + 3] = Math.round(255 * Math.min(1, d / 6));
      }
    await put(
      key,
      s(buf, { raw: { width: 104, height, channels: 4 } }),
      104,
      height,
    );
  }
  // 沿用原画的水柱，分离蓝色亮线，顶部锚在干管口。
  const water = await s(base + "nw.webp")
    .extract({ left: 41, top: 162, width: 54, height: 93 })
    .ensureAlpha()
    .raw()
    .toBuffer();
  for (let y = 0; y < 93; y++)
    for (let x = 0; x < 54; x++) {
      const i = (y * 54 + x) * 4,
        level = Math.min(water[i + 1], water[i + 2]);
      const outside =
        (y < 65 && (x < (y < 22 ? 15 : 19) || x > 40 || (y < 21 && x > 34))) ||
        (y >= 65 && x < 9 && y < 79);
      water[i + 3] = outside
        ? 0
        : Math.max(0, Math.min(255, (level - 94) * 2.5));
    }
  await put(
    "stream",
    s(water, { raw: { width: 54, height: 93, channels: 4 } }),
    54,
    93,
    23,
    4,
  );
  const boxes = {
    top0: [372, 34, 180, 71],
    top1: [349, 34, 190, 71],
    top2: [91, 34, 184, 71],
    bottom0: [303, 22, 199, 50],
    bottom1: [328, 22, 209, 50],
    bottom2: [155, 22, 200, 50],
    left1: [23, 168, 59, 146],
    right1: [24, 168, 58, 146],
    left0: [20, 22, 72, 208],
    right0: [13, 22, 72, 208],
    left2: [20, 12, 72, 202],
    right2: [13, 12, 72, 202],
  };
  for (const [name, x, y, w, h] of layout.walls) {
    const { width, height } = await s(base + name + ".webp").metadata();
    const sx = w / width,
      sy = h / height,
      flip = name.endsWith("e");
    let back,
      actors = [];
    if (!boxes[name]) {
      const north = name.startsWith("n");
      back = [
        north ? "upper" : "lower",
        x + (flip ? 30 : 26),
        y + (north ? 92.75 : 32.75),
        52,
        north ? 74.5 : 65.5,
        flip,
      ];
      actors.push([
        "stream",
        x + (flip ? 24 : 32),
        y + (north ? 83.5 : 16.5),
        27,
        46.5,
        flip,
        0.71,
        0,
        0,
      ]);
    } else {
      const [l, t, b, d] = boxes[name],
        cx = x + (l + b / 2) * sx,
        cy = y + (t + d / 2) * sy,
        bw = b * sx,
        bh = d * sy;
      const vertical = name === "left1" || name === "right1",
        jelly = bh > 90;
      back = [
        jelly ? "column" : "glass",
        cx,
        cy,
        bw,
        bh,
        name.startsWith("right"),
      ];
      if (jelly) actors.push(["jelly", cx, cy - 12, 18, 51, false, 0.88, 3, 8]);
      else
        for (let i = 0; i < (vertical ? 3 : 4); i++) {
          const small = i % 2 === 1,
            sign = small ? 1 : -1;
          actors.push([
            small ? "minnow" : "tetra",
            cx + (vertical ? sign * 3 : (i - 1.5) * bw * 0.2),
            cy + (vertical ? (i - 1) * bh * 0.265 : sign * bh * 0.155),
            vertical ? 11 : small ? 16 : 14,
            small ? 5.7 : 8.5,
            !!(groups.length % 2),
            0.86,
            vertical ? 2 : 6,
            vertical ? 4 : 1.6,
          ]);
        }
    }
    const round = (v) => (typeof v === "number" ? +v.toFixed(3) : v);
    groups.push({
      wall: name,
      back: back.map(round),
      actors: actors.map((a) => a.map(round)),
    });
  }
  const pack = new MaxRectsPacker(512, 512, 0, {
    smart: false,
    pot: false,
    square: false,
  });
  pack.addArray(tiles);
  if (pack.bins.length !== 1) throw Error("atlas overflow");
  const layers = pack.bins[0].rects.map(({ x, y, input, key }) => {
    const left = x + 3,
      top = y + 3;
    Object.assign(parts[key], { left, top });
    return { input, left, top };
  });
  const W = Math.max(...tiles.map((r) => r.x + r.width)),
    H = Math.max(...tiles.map((r) => r.y + r.height));
  await s({
    create: { width: W, height: H, channels: 4, background: "#00000000" },
  })
    .composite(layers)
    .png()
    .toFile(base + "ambient.png");
  fs.writeFileSync(
    base + "ambient.json",
    JSON.stringify({ parts, poses: {}, groups }, null, 2) + "\n",
  );
})();
