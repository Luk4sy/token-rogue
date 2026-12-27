const s = require("../../deepseek/hero-v2/tools/node_modules/sharp"),
  dir = "game/public/assets/aquarium/big/";
const { walls } = require("../../../" + dir + "layout.json"),
  { groups, parts } = require("../../../" + dir + "ambient.json");
const image = (w, h) =>
  s({ create: { width: w, height: h, channels: 4, background: "#071831" } });
(async () => {
  const board = [];
  for (const [i, mode] of ["empty", "rest", "limit"].entries()) {
    const layers = [];
    for (const [j, [key, x, y, w, h]] of walls.entries()) {
      const g = groups[j];
      layers.push({
        input: await s(dir + key + ".webp")
          .resize(w * 2, h * 2, { fit: "fill" })
          .png()
          .toBuffer(),
        left: x * 2,
        top: y * 2,
      });
      for (const [n, u, v, b, d, flip, alpha = 1, dx = 0, dy = 0] of [
        g.back,
        ...(i ? g.actors : []),
      ]) {
        const f = parts[n],
          a = (f.pivot[0] - f.x) / (2 * f.w),
          c = (f.pivot[1] - f.y) / (2 * f.h);
        const sign = i === 2 ? (j % 2 ? 1 : -1) : 0,
          W = Math.round(b * 2),
          H = Math.round(d * 2);
        const input = await s(dir + "ambient.png")
          .extract({ left: f.left, top: f.top, width: f.w, height: f.h })
          .resize(W, H, { fit: "fill" })
          .flop(flip)
          .linear([1, 1, 1, alpha], [0, 0, 0, 0])
          .png()
          .toBuffer();
        layers.push({
          input,
          left: Math.round((u + sign * dx) * 2 - W * (flip ? 1 - a : a)),
          top: Math.round((v + sign * dy) * 2 - H * c),
        });
      }
    }
    const whole = await image(3600, 2280).composite(layers).png().toBuffer();
    for (const [j, [x, y, w, h]] of [
      [0, 0, 112, 266],
      [3488, 0, 112, 266],
      [0, 2054, 112, 226],
      [3488, 2054, 112, 226],
      [0, 266, 104, 272],
      [3496, 1026, 104, 272],
      [0, 666, 104, 220],
    ].entries()) {
      board.push({
        input: await s(whole)
          .extract({ left: x, top: y, width: w, height: h })
          .png()
          .toBuffer(),
        left: 12 + j * 125,
        top: 10 + i * 410,
      });
    }
    for (const [j, [x, y]] of [
      [380, 14],
      [1660, 2184],
      [2840, 10],
    ].entries()) {
      board.push({
        input: await s(whole)
          .extract({ left: x, top: y, width: 280, height: 96 })
          .png()
          .toBuffer(),
        left: 12 + j * 290,
        top: 294 + i * 410,
      });
    }
    if (i === 1) {
      const floor = await s(__dirname + "/../big/world.png")
        .extract({ left: 104, top: 136, width: 3392, height: 2048 })
        .png()
        .toBuffer();
      await s(whole)
        .composite([{ input: floor, left: 104, top: 136 }])
        .webp({ quality: 94 })
        .toFile(__dirname + "/world.webp");
    }
  }
  await image(887, 1230)
    .composite(board)
    .png()
    .toFile(__dirname + "/review.png");
})();
