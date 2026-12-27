const s = require("sharp"),
  p = "concepts/deepseek/hero-v2/",
  dest = require("./paths.cjs").out + "hero/";
for (const [i, n] of ["calm", "blink", "shout"].entries())
  s(p + "profiles.png")
    .extract({ left: i * 724, top: 10, width: 724, height: 680 })
    .resize(314, 286, { fit: "fill" })
    .png()
    .toFile(dest + n + ".png");
s(p + "surf.png")
  .resize(600)
  .png()
  .toFile(dest + "surf.png");
