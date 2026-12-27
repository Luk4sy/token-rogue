// 仅在本地浏览器里试装 UI 的可选配置，不修改 UI 工作区。
require("../deepseek/hero-v2/tools/common.cjs")(async (p, url) => {
  await p.route("**/PageBackdrop.tsx*", async (r) => {
    const response = await r.fetch();
    const body = (await response.text()).replace(
      /TITLE_DYNAMIC_LAYERS\s*=\s*\[\]/,
      'TITLE_DYNAMIC_LAYERS = [{kind:"hair",file:"title_hair.webp",transformOrigin:"35% 33%"},{kind:"fx",file:"title_fx.webp"}]',
    );
    await r.fulfill({ response, body });
  });
  await p.goto(url);
  const hair = p.locator('[src$="title_hair.webp"]');
  await hair.waitFor({ timeout: 4500 });
  await p.waitForTimeout(1200);
  for (const deg of [-1, 1]) {
    await hair.evaluate((el, d) => {
      el.style.animation = "none";
      el.style.transform = "rotate(" + d + "deg)";
    }, deg);
    await p.screenshot({ path: ".cache/hero-v2/layers" + deg + ".png" });
  }
});
