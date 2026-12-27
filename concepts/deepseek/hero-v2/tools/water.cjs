const S = require("sharp"),
  fs = require("fs"),
  dir = "concepts/deepseek/hero-v2/";
(async () => {
  for (const [group, names] of [
    ["water", ["wave", "splash", "ring", "wake"]],
    ["orbit", ["whale_gun", "think_ray", "boom_whale", "mini_turret"]],
  ]) {
    const path = dir + group + "-sheet.png",
      size = 620;
    for (const [i, name] of names.entries()) {
      const data = await S(path)
        .extract({ left: (i % 2) * size, top: Math.floor(i / 2) * size, width: size, height: size })
        .ensureAlpha()
        .raw()
        .toBuffer();
      for (let j = 3; j < data.length; j += 4) if (data[j] < 40) data[j] = 0;
      let png = await S(data, { raw: { width: size, height: size, channels: 4 } })
        .trim({ threshold: 2 })
        .png()
        .toBuffer();
      let o = require("./paths.cjs").out + group + "/" + name;
      if (group === "water") {
        await S(png)
          .resize(256)
          .png()
          .toFile(o + ".png");
        continue;
      }
      let { data: icon, info } = await S(png)
        .resize(96, 96, { fit: "contain", background: "#00000000" })
        .extend({ top: 16, bottom: 16, left: 16, right: 16, background: "#00000000" })
        .raw()
        .toBuffer({ resolveWithObject: true });
      const raw = { width: 128, height: 128, channels: 4 };
      const mask = Buffer.alloc(icon.length, 255);
      for (let j = 3; j < mask.length; j += 4) mask[j] = 0;
      for (let k = 0; k < 128 * 128; k++)
        if (icon[k * 4 + 3] > 128)
          for (let a = -10; a <= 10; a++)
            for (let b = -10; b <= 10; b++) if (a * a + b * b <= 100) mask[(k + a + b * 128) * 4 + 3] = 255;
      await S(mask, { raw })
        .png()
        .toFile(o + "_rim.png");
      await S(icon, { raw })
        .png()
        .toFile(o + ".png");
    }
  }
})();
