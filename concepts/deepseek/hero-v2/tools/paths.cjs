const fs = require("node:fs"),
  path = require("node:path");
const root = path.resolve(__dirname, "../../../..");
if (root !== process.cwd()) throw Error("请从仓库根目录运行");
const out = path.resolve(process.env.HERO_OUT || ".cache/hero-v2") + "/";
const dev = process.env.HERO_DEV || "http://127.0.0.1:61650/";
const preview = process.env.HERO_PREVIEW || "http://127.0.0.1:57759/";
for (const sub of ["", "hero", "orbit", "water"]) fs.mkdirSync(out + sub, { recursive: true });
module.exports = { out, dev, preview };
