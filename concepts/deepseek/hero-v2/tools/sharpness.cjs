const s = require("sharp"),
  fs = require("fs");
const dir = require("./paths.cjs").out;
require("./common.cjs")(async (p, url) => {
  const browser = p.context().browser();
  for (let dpr of [2, 1])
    for (let w of [1280, 1920]) {
      const page = await browser.newPage({ viewport: { width: w, height: (w * 9) / 16 }, deviceScaleFactor: dpr });
      page.on("console", (m) => {
        if (m.type() === "error") console.log(m.text().slice(0, 100));
      });
      await page.route("**/compare", (r) =>
        r.fulfill({
          contentType: "text/html",
          body: '<body style="margin:0"><div style="width:100vw;height:100vh"></div></body>',
        }),
      );
      let mode = "old";
      let parts = [[], []];
      for (mode of ["old", "final"]) {
        await page.goto((mode === "old" ? process.env.HERO_BASE || "http://127.0.0.1:56129/" : url) + "compare");
        const imgs = await page.evaluate(async () => {
          const { createRenderer } = await import("/src/render/index.ts"),
            { createEngine } = await import("/src/engine/index.ts"),
            { gameContent } = await import("/src/data/index.ts");
          const e = createEngine(gameContent);
          e.dispatch({
            type: "start_run",
            config: { seed: 1, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true },
          });
          const r = createRenderer();
          await r.mount(document.querySelector("div"));
          const s = structuredClone(e.getState());
          s.weapons = [];
          s.player.invulnTicks = 0;
          const c = document.querySelector("canvas"),
            out = document.createElement("canvas"),
            ctx = out.getContext("2d");
          out.width = out.height = Math.round((c.height / 760) * 164);
          const img = [];
          for (let i = 0; i < 40; i++) {
            s.player.moving = i > 9;
            if (s.player.moving) {
              s.player.prevX = s.player.x;
              s.player.x += 3.666667;
            }
            r.render({ state: s, alpha: 1, deltaMs: 1000 / 60, events: [] });
            if (i === 8 || i === 37) {
              ctx.drawImage(
                c,
                Math.round(((600 - s.player.x) * c.height) / 760 + out.width / 2 - c.width / 2),
                Math.round(out.height / 2 - c.height / 2 + (17 * c.height) / 760),
              );
              img.push(out.toDataURL().split(",")[1]);
            }
          }
          return img;
        });
        for (let i = 0; i < 2; i++) {
          let input = await s(Buffer.from(imgs[i], "base64"))
            .resize(440, 440, { kernel: "nearest" })
            .png()
            .toBuffer();
          parts[i].push({ input, left: parts[i].length * 444, top: i * 444 });
        }
      }
      await s({ create: { width: parts[0].length * 444, height: 888, channels: 3, background: "#70829b" } })
        .composite(parts.flat())
        .png()
        .toFile(dir + "compare-" + w + "-" + dpr + ".png");
      console.log(w, dpr);
      await page.close();
    }
});
