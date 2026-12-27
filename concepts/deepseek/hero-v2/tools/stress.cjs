const s = require("sharp");
const fs = require("fs");
require("./common.cjs")(async (p) => {
  const page = await p
    .context()
    .browser()
    .newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  let errors = 0;
  page.on("pageerror", (e) => {
    console.log(e);
    errors++;
  });
  page.on("console", (m) => {
    if (m.type() === "error") {
      errors++;
      console.log(m.text().slice(0, 150));
    }
  });
  await page.goto(require("./paths.cjs").preview + "?scene=stress");
  await page.waitForTimeout(1500);
  console.log("initial", (await page.locator("body").innerText()).slice(0, 110));
  const samples = await page.evaluate(
    () =>
      new Promise((resolve) => {
        let t0,
          last,
          data = [];
        function frame(t) {
          if (!t0) t0 = t;
          else data.push(t - last);
          last = t;
          if (t - t0 < 30000) requestAnimationFrame(frame);
          else resolve(data);
        }
        requestAnimationFrame(frame);
      }),
  );
  fs.writeFileSync(require("./paths.cjs").out + "stress.json", JSON.stringify(samples));
  samples.sort((a, b) => a - b);
  console.log(
    "samples",
    samples.length,
    "median",
    samples[Math.floor(samples.length * 0.5)],
    "p95",
    samples[Math.ceil(samples.length * 0.95) - 1],
    "max",
    samples.at(-1),
    "end",
    (await page.locator("body").innerText()).slice(0, 100),
  );
  await page.goto(require("./paths.cjs").preview + "?scene=bullets");
  await page.waitForTimeout(2900);
  await s(await page.screenshot())
    .greyscale()
    .resize(1280)
    .png()
    .toFile(require("./paths.cjs").out + "gray.png");
  console.log("stress errors", errors);
});
