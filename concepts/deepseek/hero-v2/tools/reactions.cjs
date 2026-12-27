const sharp = require("sharp"),
  fs = require("fs"),
  { MaxRectsPacker } = require("maxrects-packer");
const dir = "concepts/deepseek/hero-v2/reactions/",
  out = "game/public/assets/hero/";
const source = require("../../../../game/public/assets/hero/hero.json");
const transparent = { background: "#00000000" },
  blank = (w, h) => sharp({ create: { width: w, height: h, channels: 4, ...transparent } });
const entries = {},
  parts = {},
  rects = [];
async function add(name, file, box, loc, pivot, joints) {
  const [x, y, w, h] = loc;
  let img = sharp(dir + file + ".png");
  if (box) img.extract({ left: box[0], top: box[1], width: box[2], height: box[3] });
  const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 3; i < data.length; i += 4) if (data[i] < 50) data[i] = 0;
  const raw = await sharp(data, { raw: info }).trim({ threshold: 2 }).png().toBuffer();
  parts[name] = await sharp(raw).resize(w, h, { fit: "fill" }).png().toBuffer();
  await blank(1254, 1254)
    .composite([{ input: parts[name], left: x, top: y }])
    .png()
    .toFile(dir + "hero_" + name + ".png");
  entries[name] = { x, y, w: w / 2, h: h / 2, pivot, joints };
  rects.push({
    width: w / 2 + 6,
    height: h / 2 + 6,
    name,
    input: await sharp(parts[name])
      .resize(w / 2, h / 2)
      .png()
      .toBuffer(),
  });
}
async function main() {
  await sharp(dir + "profile_hit.png")
    .resize(314, 286, { fit: "fill" })
    .png()
    .toFile(out + "hit.png");
  for (let [i, name] of ["hit", "happy", "dizzy", "win"].entries())
    await add(
      "head_" + name,
      "heads",
      [(i % 2) * 627, Math.floor(i / 2) * 627, 627, 627],
      [220, 82, 720, 586],
      [580, 622],
      { neck: [580, 622] },
    );
  for (let name of ["hair_back", "tail", "skirt", "torso", "ahoge"]) {
    const { x, y, w, h, pivot, joints } = source[name];
    await add(name, "../hero_" + name, null, [x, y, w * 2, h * 2], pivot, joints);
  }
  await add("arm_r", "../hero_arm_r", null, [650, 626, 206, 200], [712, 692], {
    shoulder: [712, 692],
    elbow: [730, 744],
    wrist: [787, 776],
  });
  await add("arm_l_fist", "parts", [65, 40, 507, 264], [128, 608, 362, 176], [432, 692], {
    shoulder: [432, 692],
    elbow: [325, 692],
    wrist: [226, 692],
  });
  await add("arm_l", "parts", [659, 40, 551, 264], [80, 608, 410, 180], [432, 692], {
    shoulder: [432, 692],
    elbow: [316, 692],
    wrist: [215, 692],
  });
  await add("leg_l", "parts", [215, 365, 215, 430], [384, 818, 140, 392], [454, 880], {
    hip: [454, 880],
    knee: [454, 1008],
    ankle: [454, 1128],
  });
  await add("leg_sit", "parts", [744, 386, 388, 414], [238, 824, 292, 320], [456, 884], {
    hip: [456, 884],
    knee: [396, 971],
    ankle: [355, 1050],
  });
  await add("cup", "parts", [70, 820, 482, 410], [52, 92, 332, 294], [218, 364], { base: [218, 364] });
  await add("ahoge_drop", "parts", [700, 850, 427, 356], [352, 60, 230, 170], [564, 165], { root: [564, 165] });
  const pabs = new MaxRectsPacker(1024, 1024, 0, { smart: false, pot: false, square: false });
  pabs.addArray(rects);
  if (pabs.bins.length !== 1) throw Error("图集超限");
  const tiles = pabs.bins[0].rects.map(({ x, y, name, input }) => {
    const left = x + 3,
      top = y + 3;
    Object.assign(entries[name], { left, top });
    return { input, left, top };
  });
  await blank(1024, 1024)
    .composite(tiles)
    .png()
    .toFile(out + "reactions.png");
  const poses = {
    hit: [
      ["hair_back", 632, 414, -11],
      ["tail", 798, 964, 15],
      ["leg_l", 484, 859, 30],
      ["leg_l", 692, 888, 19, true],
      ["torso", 576, 792, -15],
      ["skirt", 576, 792, 12],
      ["arm_l", 710, 665, 8, true],
      ["head_hit", 529, 636, -14],
      ["ahoge", 390, 130, -13],
      ["arm_l", 432, 725, -5],
    ],
    celebrate: [
      ["hair_back", 566, 408],
      ["tail", 759, 947, -12],
      ["leg_l", 475, 853, 23],
      ["leg_l", 646, 880, 9, true],
      ["torso", 580, 792],
      ["skirt", 580, 790, -5],
      ["head_happy", 580, 622],
      ["ahoge", 564, 112],
      ["arm_l_fist", 438, 700, 49],
      ["arm_l_fist", 722, 700, -49, true],
    ],
    death: [
      ["hair_back", 596, 613, 6],
      ["tail", 742, 1060, 22],
      ["torso", 580, 896],
      ["arm_l", 438, 820, -26],
      ["arm_l", 722, 820, 26, true],
      ["leg_sit", 430, 967, 15],
      ["leg_sit", 730, 967, -15, true],
      ["skirt", 580, 854],
      ["head_dizzy", 580, 748, 6],
      ["ahoge_drop", 562, 225, -63],
    ],
    victory: [
      ["hair_back", 591, 416],
      ["tail", 778, 966],
      ["leg_l", 440, 870, 13],
      ["leg_l", 720, 870, -13, true],
      ["torso", 580, 792],
      ["skirt", 580, 790, 2],
      ["head_win", 580, 622, -4],
      ["ahoge", 521, 106],
      ["arm_l", 428, 678, 47],
      ["arm_r", 724, 686, -48, true],
      ["cup", 211, 461, -10],
    ],
  };
  for (const [name, list] of Object.entries(poses)) {
    const layers = [];
    for (const [id, x, y, angle = 0, mirror = false] of list) {
      const { pivot, x: ox, y: oy, w, h } = entries[id],
        dx = (pivot[0] - ox - w) * (mirror ? -1 : 1),
        dy = pivot[1] - oy - h,
        t = (angle * Math.PI) / 180;
      let image = parts[id];
      if (mirror) image = await sharp(image).flop().png().toBuffer();
      const { data: input, info } = await sharp(image)
        .rotate(angle, transparent)
        .png()
        .toBuffer({ resolveWithObject: true });
      layers.push({
        input,
        left: Math.round(x - info.width / 2 - dx * Math.cos(t) + dy * Math.sin(t)),
        top: Math.round(y - info.height / 2 - dx * Math.sin(t) - dy * Math.cos(t)),
      });
    }
    await blank(1254, 1254)
      .composite(layers)
      .png()
      .toFile(dir + name + ".png");
  }
  fs.writeFileSync(out + "reactions.json", JSON.stringify({ parts: entries, poses }, null, 2) + "\n");
  await blank(960, 960)
    .composite(
      await Promise.all(
        Object.keys(poses).map(async (n, i) => ({
          input: await sharp(dir + n + ".png")
            .resize(480)
            .png()
            .toBuffer(),
          left: (i % 2) * 480,
          top: Math.floor(i / 2) * 480,
        })),
      ),
    )
    .png()
    .toFile(dir + "check-4x.png");
}
main();
