const sharp = require("sharp"),
  dir = require("./paths.cjs").out,
  out = require("./paths.cjs").out;
async function sheet(name, items, cols, w = 288, h = 270) {
  const parts = await Promise.all(
    items.map(async ([n, f], i) => ({
      input: await sharp(dir + n + "/" + f + ".png")
        .extract({ left: 360 - w / 2, top: (n === "glide" ? 260 : 247) - h / 2, width: w, height: h })
        .resize(w * 2, h * 2)
        .png()
        .toBuffer(),
      left: (i % cols) * w * 2,
      top: Math.floor(i / cols) * h * 2,
    })),
  );
  const img = await sharp({
    create: {
      width: w * cols * 2,
      height: h * 2 * Math.ceil(items.length / cols),
      channels: 3,
      background: "#0b192f",
    },
  })
    .composite(parts)
    .png()
    .toBuffer();
  require("fs").writeFileSync(out + name + ".png", img);
}
sheet(
  "face-4x",
  [
    ["calm", 12],
    ["calm", 129],
    ["poise", 40],
    ["fire", 20],
  ],
  2,
);
sheet(
  "slide-4x",
  Array.from({ length: 8 }, (_, i) => ["glide", 42 * i + 17]),
  2,
  396,
  288,
);
sheet(
  "enter-4x",
  Array.from({ length: 6 }, (_, i) => ["glide", 11 + i]),
  3,
  308,
  278,
);
sheet(
  "exit-4x",
  Array.from({ length: 6 }, (_, i) => ["glide", 23 + i]),
  3,
  308,
  278,
);
