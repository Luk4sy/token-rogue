const modules = "../deepseek/hero-v2/tools/";
const fs = require("fs"),
  cp = require("child_process"),
  ff = require(modules + "node_modules/@ffmpeg-installer/ffmpeg").path;
const out = "concepts/aquarium/review/";
require(modules + "common.cjs")(async (p, url) => {
  const dir = fs.mkdtempSync(require(modules + "paths.cjs").out + "title-") + "/";
  await p.goto(process.env.HERO_PREVIEW || url);
  const start = Date.now();
  let count = 0,
    clicked = false;
  while (Date.now() - start < 4300) {
    if (!clicked && Date.now() - start > 2700) {
      await p.getByText("开始战斗", { exact: true }).click();
      clicked = true;
    }
    await p.screenshot({ path: dir + count++ + ".jpg", quality: 94 });
  }
  cp.execFileSync(ff, [
    "-loglevel",
    "error",
    "-y",
    "-framerate",
    String((count * 1000) / (Date.now() - start)),
    "-i",
    dir + "%d.jpg",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    "16",
    out + "title.mp4",
  ]);
});
