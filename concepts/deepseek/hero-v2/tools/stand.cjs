const s = require("sharp"),
  src = "concepts/deepseek/hero-v2/stand-target.png";
for (const [name, left, top, width, height, w, h] of [
  ["stand", 1108, 96, 512, 416, 326, 209],
  ["support", 1166, 544, 153, 298, 95, 207],
  ["bent", 1379, 544, 190, 298, 95, 207],
])
  s(src)
    .extract({ left, top, width, height })
    .resize(w, h, { fit: "fill" })
    .png()
    .toFile(require("./paths.cjs").out + "hero/" + name + ".png");
