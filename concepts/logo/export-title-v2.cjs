const sharp = require("../deepseek/hero-v2/tools/node_modules/sharp"),
  fs = require("node:fs"),
  assert = require("node:assert/strict"),
  { execFileSync } = require("node:child_process");
const base = "game/public/assets/pages/",
  file = base + "title_bg.webp";
const old = execFileSync("git", ["show", "74e1fef:" + file]),
  region = { left: 170, top: 600, width: 780, height: 368 };
(async () => {
  const src = await sharp(__dirname + "/logo-title-v2.png")
    .resize(1560, 736, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer();
  const data = await sharp(old).removeAlpha().raw().toBuffer();
  const polygon = [
    [64, 115],
    [92, 65],
    [78, 14],
    [140, 7],
    [176, 22],
    [201, 25],
    [225, 26],
    [267, 34],
    [310, 39],
    [335, 42],
    [384, 44],
    [454, 42],
    [476, 38],
    [490, 37],
    [509, 26],
    [554, 25],
    [578, 30],
    [570, 15],
    [610, 6],
    [661, 11],
    [674, 33],
    [683, 75],
    [689, 91],
    [731, 101],
    [741, 167],
    [696, 191],
    [654, 208],
    [694, 263],
    [711, 280],
    [676, 292],
    [699, 323],
    [649, 347],
    [563, 349],
    [185, 347],
    [110, 328],
    [91, 302],
    [47, 275],
    [82, 236],
    [86, 222],
    [89, 206],
    [110, 189],
    [61, 181],
  ];
  const weight = (x, y) => {
    let inside = false,
      d = 1e6;
    for (let j = 0; j < polygon.length; j++) {
      const [a, b] = polygon[j],
        [c, e] = polygon[(j + 1) % polygon.length];
      if (b > y !== e > y && x < a + ((y - b) * (c - a)) / (e - b))
        inside = !inside;
      const t = Math.max(
        0,
        Math.min(
          1,
          ((x - a) * (c - a) + (y - b) * (e - b)) /
            ((c - a) ** 2 + (e - b) ** 2),
        ),
      );
      d = Math.min(d, (x - a - t * (c - a)) ** 2 + (y - b - t * (e - b)) ** 2);
    }
    return Math.max(
      0,
      Math.min(
        1,
        0.5 +
          ((inside ? 1 : -1) * Math.sqrt(d)) /
            (x > 648 && y < 75 ? 32 : y < 60 ? 3 : 13),
      ),
    );
  };
  // 英文中缝加宽，避开中文和下行闪电。上沿与原标相接。
  for (let y = 0; y < 368; y++)
    for (let x = 0; x < 780; x++) {
      const mix = weight(x, y);
      if (!mix) continue;
      const v =
        y < 200
          ? y +
            Math.min(
              1,
              Math.max(0, (y - 13) / 35) +
                Math.min(1, Math.max(0, (558 - x) / 35)),
            ) *
              Math.min(1, (200 - y) / 154) *
              Math.min(
                1,
                Math.max(0, (x - 64) / 45),
                Math.max(0, (752 - x) / 35),
              ) *
              17
          : y;
      const gap =
        Math.min(1, Math.max(0, (198 - y) / 14)) * 5 * Math.tanh((x - 391) / 8);

      const u =
        x -
        gap +
        Math.min(Math.max(0, (x - 165) * 0.03), Math.max(0, 738 - x) * 0.33);
      const p = (1920 * (600 + y) + 170 + x) * 3;
      const ix = Math.floor(u * 2),
        iy = Math.floor(v * 2),
        tx = u * 2 - ix,
        ty = v * 2 - iy;
      for (let i = 0; i < 3; i++) {
        let val = 0;
        for (let a = 0; a < 3; a++)
          for (let b = 0; b < 3; b++)
            val +=
              src[((iy + b) * 1560 + ix + a) * 3 + i] *
              [1 - tx, 1, tx][a] *
              [1 - ty, 1, ty][b];
        data[p + i] = Math.round(data[p + i] * (1 - mix) + (mix * val) / 4);
      }
    }
  const raw = { width: 1920, height: 1080, channels: 3 };
  const original = await sharp(old).removeAlpha().raw().toBuffer();
  for (let y = 0; y < 1080; y++) {
    const off = y * 1920 * 3;
    assert(
      data
        .subarray(off + 950 * 3, off + 1920 * 3)
        .equals(original.subarray(off + 950 * 3, off + 1920 * 3)),
    );
  }
  assert(
    data
      .subarray(0, 600 * 1920 * 3)
      .equals(original.subarray(0, 600 * 1920 * 3)),
  );
  const img = sharp(data, { raw });
  let done = false;
  for (let quality = 96; quality >= 90; quality--) {
    const webp = await img
      .clone()
      .webp({ quality, effort: 6, smartSubsample: true })
      .toBuffer();
    if (webp.length > 400000) continue;
    fs.writeFileSync(file, webp);
    done = true;
    console.log(quality, webp.length);
    break;
  }
  assert(done);
  const meta = await sharp(file).metadata();
  assert(meta.width === 1920 && meta.height === 1080);
  const decoded = await sharp(file).raw().toBuffer();
  let sum = 0;
  for (let y = 0; y < 1080; y++)
    for (let x = 950 * 3; x < 1920 * 3; x++) {
      const i = y * 1920 * 3 + x;
      sum += Math.abs(decoded[i] - original[i]);
    }
  console.log("右侧每通道平均绝对误差", sum / (970 * 1080 * 3));
  const fluids = base + "title_fx.webp";
  const snapshots = await Promise.all(
    [old, file].map((input) =>
      sharp(input)
        .composite([{ input: base + "title_hair.webp" }, { input: fluids }])
        .png()
        .toBuffer(),
    ),
  );
  await sharp({
    create: { width: 2560, height: 720, channels: 3, background: "#061933" },
  })
    .composite(
      await Promise.all(
        snapshots.map(async (input, i) => ({
          input: await sharp(input).resize(1280).png().toBuffer(),
          left: i * 1280,
          top: 0,
        })),
      ),
    )
    .png()
    .toFile(__dirname + "/compare-v2.png");
  await sharp(file)
    .extract(region)
    .png()
    .toFile(__dirname + "/proof-v2.png");
  const layers = await Promise.all(
    [-9, 9].map(async (d, i) => ({
      input: await sharp(file)
        .extract(region)
        .composite([
          {
            input: await sharp(fluids)
              .extract({ ...region, top: region.top - d })
              .png()
              .toBuffer(),
          },
        ])
        .png()
        .toBuffer(),
      top: 368 * i,
      left: 0,
    })),
  );
  await sharp({
    create: { width: 780, height: 736, channels: 3, background: "#001133" },
  })
    .composite(layers)
    .png()
    .toFile("/tmp/title-extremes.png");
})();
