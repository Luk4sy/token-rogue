const s = require("../../deepseek/hero-v2/tools/node_modules/sharp"),
  fs = require("fs");
const root = "concepts/aquarium/archive/",
  dir = "game/public/assets/aquarium/big/",
  src = "concepts/aquarium/big/";
const { border } = require("../../../game/public/assets/boss-fx/boss-fx.json");
const layout = {
  world: [1800, 1140],
  view: [1200, 760],
  walk: [52, 68, 1748, 1092],
  period: [982, 506],
  walls: [],
  lights: [],
  marks: [],
  arrow: { inset: 28, width: 24, height: 17, alphaMin: 0.6 },
  edge: { depth: 40, alpha: 0.2 },
};
const crop = (name, left, top, width, height) =>
  s(root + name + ".webp").extract({
    left: left * 2,
    top: top * 2,
    width: width * 2,
    height: height * 2,
  });
const save = (name, img) =>
  img.webp({ lossless: true }).toFile(dir + name + ".webp");
(async () => {
  // 在地砖中段做周期过渡，不镜像水纹。首末行、列完全相同。
  const raw = await s(root + "floor.webp")
      .removeAlpha()
      .raw()
      .toBuffer(),
    width = 982,
    height = 506,
    data = Buffer.alloc(width * height * 3);
  function taps(n, period) {
    if (n >= 30) return [[n, 1]];
    const f = (1 - Math.cos((n * Math.PI) / 30)) / 2;
    return [
      [n, f],
      [n + period - 1, 1 - f],
    ];
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const a = taps(x, width),
        b = taps(y, height);
      for (let i = 0; i < 3; i++) {
        let v = 0;
        for (const [u, p] of a)
          for (const [t, q] of b)
            v += p * q * raw[3 * ((t + 38) * 1299 + 146 + u) + i];
        data[3 * (y * width + x) + i] = Math.round(v);
      }
    }
  await save("floor", s(data, { raw: { width, height, channels: 3 } }));
  for (const [i, [name, x, y, w, h, alpha]] of [
    ["drain", 325, 245, 142, 116, 0.76],
    ["crack", 947, 306, 235, 184, 1],
    ["stencil", 1445, 207, 189, 62, 0.19],
    ["keyboard", 455, 815, 148, 99, 0.78],
    ["hatch", 916, 630, 159, 107, 0.58],
    ["fan", 1487, 891, 115, 103, 0.7],
  ].entries()) {
    const width = 512,
      height = 512;
    const raw = await s(src + "landmarks.png")
      .extract({
        left: (i % 3) * 512,
        top: Math.floor(i / 3) * 512,
        width,
        height,
      })
      .raw()
      .toBuffer();
    for (let a = 3; a < raw.length; a += 4)
      if (raw[a] < 40) raw.fill(0, a - 3, a + 1);
    await save(
      name,
      s(raw, { raw: { width, height, channels: 4 } })
        .modulate({ brightness: i === 1 ? 1.85 : 1 })
        .trim({ threshold: 10 })
        .resize(2 * w, 2 * h, { fit: "fill" }),
    );
    layout.marks.push([name, x, y, w, h, alpha]);
  }
  await save(
    "arrow",
    s(src + "hud.png")
      .extract({ left: 890, top: 69, width: 388, height: 272 })
      .resize(96, 68, { fit: "fill" }),
  );
  await save(
    "edge",
    s(src + "hud.png")
      .extract({ left: 300, top: 556, width: 1500, height: 143 })
      .resize(512, 80, { fit: "fill" }),
  );
  for (const upper of [true, false])
    for (const west of [true, false]) {
      const name = (upper ? "n" : "s") + (west ? "w" : "e"),
        h = upper ? 68 : 48;
      const left = west ? 0 : 8;
      const img = s({
        create: {
          width: 112,
          height: 2 * (h + 65),
          channels: 4,
          background: "#00000000",
        },
      }).composite([
        {
          input: await crop(upper ? "top" : "bottom", west ? 0 : 1144, 0, 56, h)
            .png()
            .toBuffer(),
          top: upper ? 0 : 130,
          left: 0,
        },
        {
          input: await crop(west ? "left" : "right", 0, upper ? 0 : 579, 52, 65)
            .png()
            .toBuffer(),
          top: upper ? h * 2 : 0,
          left,
        },
      ]);
      await save(name, img);
      layout.walls.push([name, west ? 0 : 1744, upper ? 0 : 1027, 56, h + 65]);
    }
  for (const name of ["top", "bottom", "left", "right"]) {
    const horizontal = ["top", "bottom"].includes(name),
      normal = name === "top" || name === "left",
      thick = horizontal ? (normal ? 68 : 48) : 52;
    const stops = horizontal
      ? normal
        ? [56, 378, 822, 1144]
        : [56, 384, 816, 1144]
      : [65, 192, 452, 579];
    const list = horizontal ? [0, 2, 1, 0, 2] : [0, 1, 2, 1, 2];
    const sizes = horizontal
      ? [315, 306, 446, 306, 315]
      : [136, 244, 136, 244, 134];
    let pos = horizontal ? 56 : 133;
    for (let j = 0; j < 3; j++) {
      const len = stops[j + 1] - stops[j];
      await save(
        name + j,
        horizontal
          ? crop(name, stops[j], 0, len, thick)
          : crop(name, 0, stops[j], thick, len),
      );
    }
    list.forEach((j, i) => {
      const len = sizes[i],
        a = stops[j],
        b = stops[j + 1];
      layout.walls.push(
        horizontal
          ? [name + j, pos, normal ? 0 : 1092, len, thick]
          : [name + j, normal ? 0 : 1748, pos, thick, len],
      );
      for (const [type, x, y, w, h, r] of border) {
        if (
          horizontal
            ? r !== 0 || y < 400 !== normal
            : r !== 90 || x < 600 !== normal
        )
          continue;
        const old = horizontal ? x : y - 68;
        if (old < a || old >= b) continue;
        const t = pos + ((old - a) * len) / (b - a);
        layout.lights.push(
          [
            type,
            horizontal ? t : normal ? 26 : 1774,
            horizontal ? (normal ? y : y + 380) : t,
            (w * len) / (b - a),
            h,
            r,
          ].map((v) => (typeof v === "number" ? +v.toFixed(2) : v)),
        );
      }
      pos += len;
    });
  }
  fs.writeFileSync(dir + "layout.json", JSON.stringify(layout, null, 2) + "\n");
})();
