require("./common.cjs")(async (p) => {
  await p.goto(require("./paths.cjs").preview + "?seed=0&panel=1");
  await p.getByText("开始战斗", { exact: true }).click();
  await p.keyboard.down("d");
  await p.waitForTimeout(650);
  await p.keyboard.up("d");
  await p.keyboard.down("a");
  await p.waitForTimeout(200);
  await p.keyboard.press("Space");
  await p.waitForTimeout(50);
  await p.screenshot({ path: require("./paths.cjs").out + "dash-live.png" });
  await p.waitForTimeout(400);
  await p.keyboard.up("a");
  await p.waitForTimeout(3300);
  console.log((await p.locator("body").innerText()).slice(-750));
  await p.screenshot({ path: require("./paths.cjs").out + "play-live.png" });
});
