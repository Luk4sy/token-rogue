const s = require("../deepseek/hero-v2/tools/node_modules/sharp"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const dest = "game/public/assets/icons/",
  dir = "concepts/icons/";
const weapons = ["whale_gun", "think_ray", "boom_whale", "mini_turret"];
const items = [
  "token_hp",
  "compute_dmg",
  "infer_spd",
  "crit_hit",
  "light_shoes",
  "big_magnet",
];
const upgrades = [
  "maxHp",
  "damagePct",
  "attackSpeedPct",
  "critChance",
  "moveSpeedPct",
  "pickupRadius",
];
const names = [
  ...weapons,
  ...items,
  "gold",
  "xp",
  "sound_on",
  "sound_off",
  "pause",
  "refresh",
];
const parts = {},
  mapping = Object.fromEntries(upgrades.map((key, i) => [key, items[i]]));
const canvas = (width, height, background = "#00000000") =>
  s({ create: { width, height, channels: 4, background } });
(async () => {
  const sprites = [];
  for (const [i, key] of names.entries()) {
    const col = i % 4,
      row = Math.floor(i / 4),
      xs = [0, 385, 725, 1070, 1448],
      ys = [0, 380, 727, 1086];
    const override = ["think_ray", "boom_whale", "xp"].indexOf(key);
    const raw =
      override >= 0
        ? s(dir + "trio.png").extract({
            left: override * 724,
            top: 0,
            width: 724,
            height: 724,
          })
        : i < 4
          ? s("game/public/assets/orbit/" + key + ".png")
          : s(dir + "source.png").extract({
              left: xs[col],
              top: ys[row - 1],
              width: xs[col + 1] - xs[col],
              height: ys[row] - ys[row - 1],
            });
    const input = await s(await raw.png().toBuffer())
      .trim({ threshold: 14 })
      .resize(120, 120, { fit: "contain", background: "#00000000" })
      .png()
      .toBuffer();
    const left = 128 * col + 4,
      top = 128 * row + 4;
    parts[key] = {
      x: 0,
      y: 0,
      w: 120,
      h: 120,
      pivot: [120, 120],
      joints: { root: [120, 120] },
      left,
      top,
    };
    sprites.push({ input, left, top });
  }
  const png = dest + "icons.png";
  await canvas(512, 512)
    .composite(sprites)
    .png({ palette: true, colours: 256, dither: 0.3, effort: 9 })
    .toFile(png);
  fs.writeFileSync(
    dest + "icons.json",
    JSON.stringify({ parts, mapping }, null, 2) + "\n",
  );
  const size = fs.statSync(png).size + fs.statSync(dest + "icons.json").size;
  console.log("PNG + JSON", size);
  assert(size <= 150000);
  const preview = [];
  for (const [i, key] of names.entries()) {
    const { left, top, w: width, h: height } = parts[key];
    for (const [j, n] of [18, 24, 40, 64].entries()) {
      const input = await s(png)
        .extract({ left, top, width, height })
        .resize(n)
        .png()
        .toBuffer();
      preview.push({
        input,
        left: 52 + 100 * (i % 8) - n / 2,
        top: 52 + Math.floor(i / 8) * 338 + j * 72 - n / 2,
      });
    }
  }
  await canvas(804, 660, "#111e37")
    .composite(preview)
    .png()
    .toFile(dir + "sizes.png");
})();
