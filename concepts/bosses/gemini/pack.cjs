const deps = "../../deepseek/hero-v2/tools/node_modules/",
  s = require(deps + "sharp"),
  fs = require("fs"),
  { MaxRectsPacker } = require(deps + "maxrects-packer"),
  assert = require("node:assert/strict");
const dir = "concepts/bosses/gemini/",
  out = "game/public/assets/bosses/",
  parts = {},
  images = {},
  rects = [];
fs.mkdirSync(dir + "source", { recursive: true });
const canvas = (width, height) =>
  s({ create: { width, height, channels: 4, background: "#00000000" } });
async function cut(file, [x, y, r, b], w, h, flip = false) {
  const width = r - x + 1,
    height = b - y + 1,
    raw = await s(dir + file + ".png")
      .extract({ left: x, top: y, width, height })
      .raw()
      .toBuffer();
  for (let i = 3; i < raw.length; i += 4)
    if (raw[i] < 85) raw.fill(0, i - 3, i + 1);
  return s(raw, { raw: { width, height, channels: 4 } })
    .flop(flip)
    .resize(w * 2, h * 2, { fit: "fill" })
    .modulate({ brightness: 0.94 })
    .png()
    .toBuffer();
}
async function add(k, img, w, h, px, py, j = {}, alias = null) {
  const left = 627 - w,
    top = 627 - h,
    at = ([a, b]) => [left + 2 * a, top + 2 * b],
    root = at([px, py]);
  parts[k] = {
    x: left,
    y: top,
    w,
    h,
    pivot: root,
    joints: Object.fromEntries(
      Object.entries({ root: [px, py], ...j }).map(([n, p]) => [n, at(p)]),
    ),
  };
  await canvas(1254, 1254)
    .composite([{ input: img, left, top }])
    .png()
    .toFile(dir + "source/" + k + ".png");
  if (alias) {
    parts[k].mirrorOf = alias;
    return;
  }
  images[k] = await s(img).resize(w, h).png().toBuffer();
  rects.push({ name: k, width: w + 6, height: h + 6 });
}
async function piece(
  file,
  k,
  box,
  w,
  h,
  px = w / 2,
  py = h / 2,
  j = {},
  flip = false,
  alias = null,
) {
  await add(k, await cut(file, box, w, h, flip), w, h, px, py, j, alias);
}
(async () => {
  await piece("gear", "boot", [803, 18, 993, 359], 80, 146, 47, 18, {
    knee: [47, 56],
    ankle: [47, 98],
    sole: [39, 142],
  });
  await piece("dress", "gown", [530, 28, 1034, 431], 337, 258, 168, 84, {
    neck: [168, 27],
    shoulder_l: [121, 40],
    shoulder_r: [215, 40],
    hip: [168, 105],
  });
  await piece("gear", "pin", [24, 751, 331, 1064], 89, 90);
  await piece("gear", "pin_broken", [390, 751, 697, 1064], 89, 90);
  await piece("gear", "cuff_star", [751, 751, 1060, 1064], 65, 65);
  for (const [i, n] of ["gold", "pink"].entries()) {
    const k = n + "_",
      v = i * 444,
      a = i * 362;
    for (const [j, f] of ["smirk", "focus", "hurt", "shock"].entries()) {
      const l = 444 * j;
      if (j) {
        const head = await cut(
          "faces",
          [l + 7, v + 49, Math.min(1773, l + 441), v + 387],
          252,
          197,
        );
        await add(
          k + f,
          await require(deps + "sharp")(head)
            .extract({ left: 84, top: 174, width: 318, height: 178 })
            .png()
            .toBuffer(),
          159,
          89,
          84,
          88,
        );
        continue;
      }
      await piece(
        "faces",
        k + f,
        [l + 7, v + 49, Math.min(1773, l + 441), v + 387],
        252,
        197,
        126,
        175,
        {
          neck: [126, 175],
          ear_l: [55, 41],
          ear_r: [197, 41],
          pin: [221, 65],
          curl: [120, 15],
        },
      );
    }
    await piece("gear", k + "ear", [43 + a, 38, 313 + a, 339], 83, 96, 43, 77);
    await piece(
      "gear",
      k + "curl",
      i ? [1114, 781, 1421, 1025] : [1122, 67, 1413, 335],
      82,
      75,
      22,
      68,
    );
    for (const j of [0, 1]) {
      let x = 724 * i + 362 * j;
      await piece(
        "gear",
        k + (j ? "blade_broken" : "blade"),
        [26 + x, 378, 334 + x, 704],
        94,
        100,
      );
    }
    await piece(
      "dress",
      k + "hair",
      [8, 55 + v, 262, 430 + v],
      192,
      369,
      190,
      96,
      { bun: [102, 57], lock: [66, 209] },
    );
    await piece(
      "dress",
      k + "tail",
      [1369, 31 + v, 1756, 418 + v],
      153,
      187,
      10,
      179,
    );
    await piece(
      "dress",
      k + "arm",
      [1110, 34 + v, 1300, 187 + v],
      116,
      84,
      58,
      24,
      { shoulder: [58, 24], elbow: [58, 68] },
    );
    await piece(
      "dress",
      k + "cuff",
      [1110, 171 + v, 1300, 400 + v],
      116,
      119,
      58,
      5,
      {
        elbow: [58, 5],
        wrist: [58, 60],
        palm: [58, 81],
        grip: [58, 81],
        mark: [58, 33],
      },
    );
    let y = i * 493;
    await piece(
      "special",
      k + "dash",
      [90, 47 + y, 755, 464 + y],
      526,
      319,
      205,
      176,
      {
        neck: [221, 210],
        palm_l: [54, 219],
        palm_r: [136, 249],
        trail: [480, 163],
        pin: [214, 122],
      },
    );
    await piece(
      "special",
      k + "kneel",
      [924, 30 + y, 1456, 503 + y],
      363,
      317,
      159,
      188,
      { hip: [159, 188], pin: [158, 94] },
    );
  }
  let best;
  for (let width = 900; width <= 2010; width += 4) {
    const pack = new MaxRectsPacker(width, 2300, 0, {
      smart: false,
      pot: false,
      square: false,
    });
    pack.addArray(rects.map((x) => ({ ...x })));
    const list = pack.bins[0].rects,
      height = Math.max(...list.map((t) => t.y + t.height));
    if (
      list.length === rects.length &&
      (!best || width * height < best.width * best.height)
    )
      best = { width, height, list };
  }
  const { width, height, list } = best;
  console.log(
    "area",
    rects.reduce((a, r) => a + r.width * r.height, 0),
    Object.keys(parts).length,
    width,
    height,
    (width * height * 16) / 3,
  );
  const layers = list.map((r) => {
    const left = r.x + 3,
      top = r.y + 3;
    Object.assign(parts[r.name], { left, top });
    return { input: images[r.name], left, top };
  });
  for (const p of Object.values(parts))
    if (p.mirrorOf) {
      const a = parts[p.mirrorOf];
      Object.assign(p, { left: a.left, top: a.top });
    }
  await canvas(width, height)
    .composite(layers)
    .png()
    .toFile(out + "gemini.png");
  fs.writeFileSync(
    out + "gemini.json",
    JSON.stringify(
      {
        parts,
        poses: fs.existsSync(dir + "poses.cjs") ? require("./poses.cjs") : {},
      },
      null,
      2,
    ) + "\n",
  );
})();
