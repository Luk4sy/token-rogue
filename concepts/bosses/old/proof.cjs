const fs = require("fs"),
  dir = "concepts/bosses/old/",
  sharp = require("../../deepseek/hero-v2/tools/node_modules/sharp");
require("../../deepseek/hero-v2/tools/common.cjs")(async (p, url) => {
  await p.route("**/mob-check", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<body style="margin:0"><div style="width:1200px;height:760px"></div></body>',
    }),
  );
  await p.goto(url + "mob-check");
  const result = await p.evaluate(
    async (sources) => {
      const { createRenderer } = await import("/src/render/index.ts"),
        { createFakeEngine } = await import("/src/app/fake/FakeEngine.ts"),
        { gameContent } = await import("/src/data/index.ts");
      const r = createRenderer();
      await r.mount(document.querySelector("div"));
      const engine = createFakeEngine("mobs");
      engine.dispatch({
        type: "start_run",
        config: { seed: 0, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: false },
      });
      const state = structuredClone(engine.getState());
      state.enemies = [];
      state.pickups = [];
      state.projectiles = [];
      state.weapons = [];
      state.spawnMarkers = [{ id: 123, enemyId: "popup_bug", x: 366, y: 429, ticksLeft: 21, ticksTotal: 48 }];
      state.telegraphs = [
        {
          id: 125,
          ownerId: 124,
          kind: "grok_dash",
          x1: 990,
          y1: 550,
          x2: 672,
          y2: 465,
          width: 60,
          ticksLeft: 20,
          ticksTotal: 48,
        },
      ];
      for (const [x, y] of [
        [872, 258],
        [774, 302],
        [681, 344],
        [521, 362],
        [475, 333],
        [300, 198],
        [604, 530],
        [330, 551],
        [893, 443],
        [891, 585],
      ])
        state.projectiles.push({
          id: 500 + state.projectiles.length,
          x,
          y,
          prevX: x,
          prevY: y,
          faction: "enemy",
          radius: 7,
          kind: "enemy_orb",
        });
      r.render({ state, events: [], alpha: 1, deltaMs: 16 });
      const canvas = document.querySelector("canvas");
      const atlas = new Image();
      atlas.src = "/assets/mobs/mobs.png";
      await atlas.decode();
      const { parts, poses } = await (await fetch("/assets/mobs/mobs.json")).json();
      const result = {};
      const imgs = await Promise.all(
        sources.map(async (src) => {
          const img = new Image();
          img.src = src;
          await img.decode();
          return img;
        }),
      );
      state.spawnMarkers = [];
      const sheet = document.createElement("canvas"),
        c = sheet.getContext("2d");
      function draw(img, x, y, w, h, flip = false) {
        const ratio = Math.min(w / img.width, h / img.height);
        c.save();
        c.translate(x, y);
        if (flip) c.scale(-1, 1);
        c.drawImage(
          img,
          (-img.width * ratio) / 2,
          (-img.height * ratio) / 2,
          img.width * ratio,
          img.height * ratio,
        );
        c.restore();
      }
      function mob(key, x, y) {
        for (const [part, px, py, a = 0, flip] of poses[key + "_move"]) {
          const { left, top, w, h, x: u, y: v, pivot } = parts[part];
          c.save();
          c.translate(x + (px - 384) / 8, y + (py - 384) / 8);
          c.rotate((a * Math.PI) / 180);
          if (flip) c.scale(-1, 1);
          c.drawImage(atlas, left, top, w, h, (u - pivot[0]) / 8, (v - pivot[1]) / 8, w / 4, h / 4);
          c.restore();
        }
      }
      for (const twin of [false, true]) {
        const name = twin ? "gemini" : "grok",
          rad = gameContent.enemies[twin ? "gemini_twin" : "grok_elite"].radius;
        const sprite = (i, row, col) => imgs[(twin ? 8 + i * 8 + row * 4 : i * 4) + col];
        sheet.width = 1920;
        sheet.height = twin ? 1020 : 850;
        for (let i = 0; i < 2; i++) {
          const x = i * 960,
            mid = x + 480;
          const grad = c.createRadialGradient(mid, 306, 20, mid, 310, 664);
          grad.addColorStop(0, "#185277");
          grad.addColorStop(1, "#07162b");
          c.fillStyle = grad;
          c.fillRect(x, 0, 960, sheet.height);
          c.fillStyle = "#081c32";
          c.fillRect(x, 556, 960, sheet.height - 556);
          c.fillStyle = "#4c879c";
          c.fillRect(x, 554, 960, 2);
          c.fillStyle = "#d7faff";
          c.font = "italic 900 64px Arial";
          c.fillText(i ? "B" : "A", x + 54, 88);
          if (twin) {
            draw(sprite(i, 0, 0), mid - 191, 214, 528, 333);
            draw(sprite(i, 1, 0), mid + 197, 369, 514, 327, true);
          } else draw(sprite(i, 0, 0), mid, 283, 720, 470);
          for (let j = 0; j < 4; j++) {
            const left = x + 129 + 234 * j;
            if (twin) {
              draw(sprite(i, 0, j), left, 673, 214, 177, j === 3 && i === 0);
              draw(sprite(i, 1, j), left, 899, 214, 177, j < 2 || (j === 3 && i === 0));
            } else draw(sprite(i, 0, j), left, 705, 218, 222);
          }
        }
        c.fillStyle = "#4c879c";
        c.fillRect(959, 0, 2, sheet.height);
        result[name] = sheet.toDataURL().split(",")[1];
        for (let i = 0; i < 2; i++) {
          sheet.width = 2400;
          sheet.height = 1520;
          c.scale(2, 2);
          Object.assign(state.telegraphs[0], {
            kind: twin ? "gemini_swap" : "grok_dash",
            x1: twin ? 382 : 850,
            y1: twin ? 456 : 470,
            x2: twin ? 822 : 598,
            y2: twin ? 456 : 470,
            width: 2 * rad,
          });
          r.render({ state, events: [], alpha: 1, deltaMs: 16 });
          c.drawImage(canvas, 0, 0, 1200, 760);
          for (const [k, x, y] of [
            ["bug", 387, 316],
            ["slime", 254, 434],
            ["turret", 941, 252],
            ["bug", 498, 560],
            ["bug", 793, 585],
            ["slime", 675, 196],
            ["bug", 871, 314],
          ])
            mob(k, x, y);
          if (twin) {
            draw(sprite(i, 0, 2), 382, 456, 2 * rad, 2 * rad);
            draw(sprite(i, 1, 2), 822, 456, 2 * rad, 2 * rad);
          } else draw(sprite(i, 0, 1), 850, 470, 2.6 * rad, 2 * rad);
          result[name + "-" + (i ? "B" : "A")] = sheet.toDataURL().split(",")[1];
        }
      }
      return result;
    },
    await load(),
  );
  for (const [key, str] of Object.entries(result)) {
    const img = sharp(Buffer.from(str, "base64"));
    if (key.includes("-")) {
      img.resize(1200);
      await img
        .clone()
        .greyscale()
        .toFile(dir + key + "-gray.png");
    }
    await img.toFile(dir + key + ".png");
  }
});
async function load() {
  const imgs = [];
  for (const [key, xs] of [
    ["rhino", [0, 443, 890, 1346, 1774]],
    ["mantaA", [0, 501, 950, 1246, 1774]],
    ["mantaB", [0, 498, 953, 1274, 1774]],
  ]) {
    for (const top of [0, 444])
      for (let i = 0; i < 4; i++) {
        const left = xs[i],
          width = xs[i + 1] - left;
        const raw = await sharp(dir + key + ".png")
          .extract({ left, top, width, height: 443 })
          .ensureAlpha()
          .raw()
          .toBuffer();
        for (let j = 0; j < raw.length; j += 4) if (raw[j + 3] < 62) raw.fill(0, j, j + 4);
        const png = await sharp(raw, { raw: { width, height: 443, channels: 4 } })
          .trim({ threshold: 12 })
          .png()
          .toBuffer();
        imgs.push("data:image/png;base64," + png.toString("base64"));
      }
  }
  return imgs;
}
