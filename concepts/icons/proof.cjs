// 仅在独立的 Chrome 预览页试装，不改游戏代码。
require("../deepseek/hero-v2/tools/common.cjs")(async (p, url) => {
  for (const scene of ["shop", "levelup", "battle"]) {
    await p.goto(url + "?scene=" + scene);
    await p
      .locator(
        {
          shop: ".ui-shop-inner",
          levelup: ".ui-levelup-shell",
          battle: ".ui-hud",
        }[scene],
      )
      .first()
      .waitFor();
    await p.waitForTimeout(900);
    console.log(
      scene,
      await p.evaluate(async (scene) => {
        const { parts, mapping } = await (
          await fetch("/assets/icons/icons.json")
        ).json();
        const sprite = new Image();
        sprite.src = "/assets/icons/icons.png";
        await sprite.decode();
        const { gameContent } = await import("/src/data/index.ts");
        const ids = {};
        for (const entry of [
          ...Object.values(gameContent.weapons),
          ...Object.values(gameContent.items),
          ...gameContent.upgrades,
        ])
          if (!parts[entry.id || mapping[entry.stat]]) throw Error(entry.name);
        for (const v of Object.values(gameContent).flatMap((x) =>
          Object.values(x),
        ))
          if (v?.icon) ids[v.name] = v.id || mapping[v.stat];
        const used = [];
        function icon(id, d) {
          const { left, top, w } = parts[id],
            f = d / w;
          const el = document.createElement("span");
          el.style.cssText =
            "display:inline-block;vertical-align:middle;flex:none;width:" +
            d +
            "px;height:" +
            d +
            "px;background:url(" +
            sprite.src +
            ") " +
            -left * f +
            "px " +
            -top * f +
            "px/" +
            512 * f +
            "px no-repeat";
          el.ariaHidden = "true";
          used.push(id);
          return el;
        }
        if (scene !== "battle") {
          const bg = new Image();
          bg.src = "/assets/pages/shop_bg.webp";
          await bg.decode();
          document.querySelector(".ui-shop,.ui-overlay").style.background =
            "url(" + bg.src + ") center/cover";
        }
        for (const [kind, size] of [
          ["card", 28],
          ["slot", 24],
          ["upgrade", 40],
        ]) {
          for (const e of document.querySelectorAll(".ui-" + kind + "-icon")) {
            const name = e
              .closest(".ui-card,.ui-slot,.ui-upgrade-card")
              .querySelector(".ui-" + kind + "-name").textContent;
            e.replaceChildren(icon(ids[name], size));
          }
        }
        const tree = document.createTreeWalker(
          document.body,
          NodeFilter.SHOW_TEXT,
        );
        const changes = [];
        while (tree.nextNode())
          if (/[💰🔊🔇⏸]/u.test(tree.currentNode.data))
            changes.push(tree.currentNode);
        for (const t of changes) {
          const match = t.data.match(/[💰🔊🔇⏸]/u),
            id = {
              "💰": "gold",
              "🔊": "sound_on",
              "🔇": "sound_off",
              "⏸": "pause",
            }[match[0]];
          t.replaceWith(
            t.data.slice(0, match.index),
            icon(id, 22),
            t.data.slice(match.index + match[0].length),
          );
        }
        if (scene === "battle") {
          document
            .querySelector("[data-testid=hud-level]")
            .prepend(icon("xp", 20));
          document
            .querySelector(".ui-meter-label")
            .replaceChildren(icon("token_hp", 22));
        }
        return used;
      }, scene),
    );
    await p.screenshot({ path: "concepts/icons/" + scene + ".png" });
  }
});
