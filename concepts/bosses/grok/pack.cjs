const deps = "../../deepseek/hero-v2/tools/node_modules/",
  s = require(deps + "sharp"),
  fs = require("fs"),
  { MaxRectsPacker } = require(deps + "maxrects-packer"),
  assert = require("node:assert/strict");
const dir = "concepts/bosses/grok/",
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
    if (
      raw[i] < 85 ||
      (file === "dress" &&
        y === 636 &&
        i < 4 * width * 10 &&
        Math.abs(((i >> 2) % width) - width / 2) > 100)
    )
      raw.fill(0, i - 3, i + 1);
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
  const gear = "arms-gear";
  for (let i = 0; i < 2; i++) {
    const axe = await cut(
      gear,
      i ? [332, 72, 628, 1198] : [33, 72, 322, 1198],
      162,
      610,
    );
    const off = i ? 0 : 5;
    const aligned = await canvas(344, 1220)
      .composite([{ input: axe, left: 8 - 2 * off, top: 0 }])
      .png()
      .toBuffer();

    const suffix = i ? "_broken" : "";
    if (!i)
      await add(
        "rest_grip",
        await s(aligned)
          .extract({ left: 144, top: 476, width: 56, height: 300 })
          .png()
          .toBuffer(),
        28,
        150,
        14,
        144,
        { gripRest: [14, 144] },
      );
    const crop = (x, y, w, h) =>
      s(aligned)
        .extract({ left: x * 2, top: y * 2, width: w * 2, height: h * 2 })
        .png()
        .toBuffer();
    await add("blade" + suffix, await crop(0, 0, 172, 207), 172, 207, 86, 204, {
      blade: [86, 101],
      socket: [86, 204],
    });
    await add("shaft" + suffix, await crop(61, 201, 50, 409), 50, 409, 25, 58, {
      socket: [25, 3],
      grip1: [25, 58],
      grip2: [25, 180],
      gripDash: [25, 144.75],
      gripRest: [25, 181],
      butt: [25, 408],
    });
    await piece(
      gear,
      i ? "crown_broken" : "crown",
      i ? [979, 132, 1190, 311] : [689, 132, 924, 314],
      101,
      76,
      54,
      66,
      { base: [54, 66] },
    );
  }
  for (const [i, box] of [
    [640, 378, 778, 633],
    [799, 446, 938, 624],
    [962, 449, 1080, 604],
    [1118, 479, 1205, 600],
    [631, 701, 757, 867],
    [814, 709, 980, 880],
    [1030, 749, 1194, 871],
    [633, 974, 771, 1105],
    [845, 978, 966, 1114],
    [1050, 961, 1194, 1130],
  ].entries()) {
    const w = [38, 35, 32, 28, 37, 38, 32, 46, 30, 32][i];
    await piece(
      gear,
      i < 4
        ? "blade_shard_" + i
        : i < 7
          ? "crown_shard_" + (i - 4)
          : ["dizzy", "spark_a", "spark_b"][i - 7],
      box,
      w,
      Math.round((w * (box[3] - box[1])) / (box[2] - box[0])),
    );
  }
  for (const [key, box, w, h, x, y] of [
    ["wing", [107, 25, 654, 298], 245, 156, 229, 112],
    ["sweep", [103, 381, 699, 568], 220, 82, 15, 66],
    ["droop", [276, 649, 534, 1002], 105, 148, 91, 14],
  ]) {
    await piece("wings", key + "_l", box, w, h, x, y, { wing: [x, y] });
    if (key === "sweep")
      await piece("wings", "sweep_r", [870, 381, 1458, 568], 205, 77, 15, 62, {
        wing: [15, 62],
      });
    else
      await piece(
        "wings",
        key + "_r",
        box,
        w,
        h,
        w - x,
        y,
        { wing: [w - x, y] },
        true,
        key + "_l",
      );
  }
  const base = await cut("faces", [18, 57, 480, 458], 256, 224);
  for (let i = 0; i < 5; i++) {
    const u = (i % 3) * 512,
      v = i >= 3 ? 512 : 0;
    let img = base;
    if (i) {
      const a = await s(base).raw().toBuffer(),
        b = await s(
          await cut("faces", [18 + u, 57 + v, 480 + u, 458 + v], 256, 224),
        )
          .raw()
          .toBuffer();
      for (let y = 168; y < 382; y++)
        for (let x = 62; x < 355; x++) {
          const j = (512 * y + x) * 4;
          for (let c = 0; c < 3; c++) a[j + c] = b[j + c];
        }
      img = await s(a, { raw: { width: 512, height: 448, channels: 4 } })
        .png()
        .toBuffer();
    }
    await add(
      ["head", "blink", "focus", "hurt", "rage"][i],
      img,
      256,
      224,
      126,
      187,
      {
        neck: [126, 187],
        tie_l: [47, 54],
        tie_r: [209, 48],
        ahoge: [159, 22],
        crown: [121, 20],
      },
    );
  }
  await piece("faces", "ahoge", [1112, 713, 1204, 834], 37, 50, 20, 45);
  await piece("faces", "mess", [1265, 714, 1466, 869], 99, 70, 49, 29);
  for (const [key, box, w, h, x, y, j] of [
    ["pony_l", [39, 10, 424, 578], 132, 332, 114, 36, { tie: [114, 36] }],
    ["pony_r", [1109, 10, 1495, 579], 132, 332, 18, 36, { tie: [18, 36] }],
    [
      "torso",
      [613, 52, 919, 310],
      193,
      163,
      96,
      121,
      {
        neck: [96, 16],
        hip: [96, 121],
        shoulder_l: [39, 50],
        shoulder_r: [153, 50],
        wing_l: [56, 60],
        wing_r: [136, 60],
      },
    ],
    ["armor", [487, 332, 1042, 635], 342, 174, 171, 19, { hip: [171, 19] }],
    ["skirt", [453, 636, 1075, 1003], 329, 188, 165, 20, { hip: [165, 20] }],
    [
      "boot_l",
      [162, 625, 282, 996],
      60,
      171,
      42,
      12,
      { hip: [42, 12], knee: [42, 65], ankle: [42, 138] },
    ],
    [
      "boot_r",
      [1254, 625, 1373, 996],
      60,
      171,
      18,
      12,
      { hip: [18, 12], knee: [18, 65], ankle: [18, 138] },
    ],
  ])
    await piece("dress", key, box, w, h, x, y, j);
  for (let i = 0; i < 2; i++) {
    const side = i ? "r" : "l";
    await piece(
      "hands",
      "arm_" + side,
      i ? [402, 126, 615, 1156] : [68, 126, 282, 1156],
      73,
      190,
      36,
      30,
      {
        shoulder: [36, 30],
        elbow: [36, 96],
        wrist: [36, 153],
        grip: [36, 175],
      },
    );
    await piece(
      "hands",
      "fingers_" + side,
      i ? [998, 239, 1156, 471] : [735, 239, 896, 472],
      44,
      42,
      22,
      21,
      { grip: [22, 21] },
    );
  }
  await piece("hands", "claw", [752, 617, 1115, 1074], 68, 78, 34, 18, {
    wrist: [34, 18],
  });
  await piece("special", "rush", [132, 35, 840, 471], 542, 301, 95, 199, {
    hand_l: [21, 198],
    hand_r: [103, 206],
    neck: [128, 186],
    wing_l: [204, 159],
    wing_r: [220, 162],
    crown: [112, 39],
  });
  await piece(
    "special",
    "rest_body",
    [951, 545, 1370, 1001],
    249,
    238,
    102,
    81,
    { neck: [76, 17], hip: [102, 81], grip: [22, 45] },
  );
  await piece(
    "special",
    "rest_head",
    [192, 567, 665, 988],
    318,
    268,
    145,
    169,
    { neck: [145, 169], crown: [149, 27] },
  );
  await piece("special", "kneel", [909, 12, 1467, 512], 353, 319, 175, 248, {
    hip: [175, 248],
    crown: [147, 31],
  });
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
    .toFile(out + "grok.png");
  fs.writeFileSync(
    out + "grok.json",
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
