const dir = "concepts/pages/endings/review/";
require("../../deepseek/hero-v2/tools/common.cjs")(async (p, url) => {
  for (const width of [1280, 1920]) {
    await p.setViewportSize({ width, height: (width * 9) / 16 });
    for (const [scene, images] of Object.entries({
      shop: ["shop_bg"],
      levelup: ["shop_bg"],
      victory: ["victory_confetti", "victory_water", "victory_bg"],
      gameover: ["gameover_whale", "gameover_bg"],
    })) {
      await p.goto(url + "?scene=" + scene);
      const card = p.locator(".ui-shop-inner,.ui-levelup-shell,.ui-result-card");
      await card.waitFor();
      const box = await card.boundingBox();
      await p.evaluate(async (names) => {
        const node = document.querySelector(".ui-overlay,.ui-shop");
        const urls = names.map((n) => "/assets/pages/" + n + ".webp");
        await Promise.all(
          urls.map(async (path) => {
            const img = new Image();
            img.src = path;
            await img.decode();
          }),
        );
        node.style.background = urls.map((u) => "url(" + u + ") center / cover no-repeat").join(",");
      }, images);
      if (JSON.stringify(box) !== JSON.stringify(await card.boundingBox())) throw Error("卡片移动");
      console.log(scene, width, box);
      await p.waitForTimeout(250);
      await p.screenshot({ path: dir + scene + width + ".png" });
    }
  }
  await p.goto(url);
  await p.waitForTimeout(800);
  for (const a of [-1, 0, 1]) {
    await p.evaluate(async (d) => {
      let img = document.querySelector("#hair-preview");
      if (!img) {
        img = document.createElement("img");
        img.id = "hair-preview";
        img.src = "/assets/pages/title_hair.webp";
        await img.decode();
        img.style.cssText =
          "position:fixed;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none;transform-origin:35% 33%;z-index:99";
        document.body.append(img);
      }
      img.style.transform = "rotate(" + d + "deg)";
    }, a);
    await p.screenshot({ path: dir + "locks" + a + ".png", clip: { x: 595, y: 215, width: 374, height: 372 } });
  }
});
