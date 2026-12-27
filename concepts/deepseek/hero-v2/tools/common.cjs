const { chromium } = require("playwright"),
  fs = require("fs");
module.exports = async function (run) {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: false,
    args: [
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      "--no-first-run",
      "--window-size=1300,850",
    ],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    let errors = 0;
    page.on("pageerror", (e) => {
      errors++;
      console.log("ERROR", e.message);
    });
    page.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") {
        if (m.type() === "error") errors++;
        console.log(m.type(), m.text().slice(0, 450));
      }
    });
    console.log(browser.version());
    await run(page, require("./paths.cjs").dev);
    console.log("errors", errors);
  } finally {
    await browser.close();
  }
};
