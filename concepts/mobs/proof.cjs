const fs = require("fs"),
  dir = "concepts/mobs/",
  sharp = require("../deepseek/hero-v2/tools/node_modules/sharp");
require("../deepseek/hero-v2/tools/common.cjs")(async (p, url) => {
  await p.route("**/mob-check", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<body style="margin:0"><div style="width:1200px;height:760px"></div></body>',
    }),
  );
  await p.goto(url + "mob-check");
  const result = await p.evaluate(async () => {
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
      [836, 423],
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
    function sheet(name, w, h, scale, paint, bg = true) {
      const el = document.createElement("canvas");
      el.width = w * scale;
      el.height = h * scale;
      const c = el.getContext("2d");
      c.scale(scale, scale);
      if (bg) {
        c.fillStyle = "#0b253c";
        c.fillRect(0, 0, w, h);
      }
      function draw(key, x, y, a = 0, flip = false) {
        c.save();
        c.translate(x, y);
        c.rotate((a * Math.PI) / 180);
        if (flip) c.scale(-1, 1);
        const { left, top, w, h, pivot, x: u, y: v } = parts[key];
        c.drawImage(atlas, left, top, w, h, (u - pivot[0]) / 8, (v - pivot[1]) / 8, w / 4, h / 4);
        c.restore();
      }
      function pose(key, x, y, angle = 0) {
        for (const [part, px, py, a = 0, flip] of poses[key])
          draw(part, x + (px - 384) / 8, y + (py - 384) / 8, a + (part.startsWith("horn") ? angle : 0), flip);
      }
      paint(c, pose, draw);
      result[name] = el.toDataURL().split(",")[1];
    }
    const types = ["bug", "slime", "turret"],
      states = ["move", "near", "hit", "death"];
    for (const key in poses) sheet("poses/" + key, 96, 96, 4, (_, pose) => pose(key, 48, 48), false);
    sheet("check-4x", 320, 240, 4, (_, pose) =>
      types.forEach((m, j) => states.forEach((s, i) => pose(m + "_" + s, 40 + i * 80, 40 + j * 80))),
    );
    sheet("effects-4x", 240, 80, 4, (c, pose, draw) => {
      pose("slime_move", 40, 36);
      draw("foam", 40, 53);
      draw("spray", 64, 36);
      draw("drop", 15, 38, 0, true);
      pose("turret_near", 110, 40);
      draw("sound", 134, 37);
      pose("bug_death", 200, 40);
    });
    sheet("radius", 234, 78, 4, (c, pose) =>
      types.forEach((m, i) => {
        const radius = gameContent.enemies[["popup_bug", "fat_slime", "ad_turret"][i]].radius;
        pose(m + "_move", 39 + i * 78, 39);
        c.beginPath();
        c.arc(39 + i * 78, 39, radius, 0, Math.PI * 2);
        c.lineWidth = 0.55;
        c.strokeStyle = "#64ffd9";
        c.stroke();
      }),
    );
    for (const mode of ["battle", "swarm", "burst"])
      sheet(mode, 1200, 760, 3, (c, pose, draw) => {
        r.render({ state, events: [], alpha: 1, deltaMs: 16 });
        c.drawImage(canvas, 0, 0, 1200, 760);
        const list = [
          [0, 193, 172],
          [2, 305, 234],
          [0, 461, 186],
          [1, 575, 138],
          [0, 751, 170],
          [2, 972, 213],
          [0, 1031, 351],
          [1, 749, 397],
          [0, 691, 420],
          [0, 506, 417],
          [1, 212, 361],
          [0, 413, 280],
          [2, 224, 615],
          [1, 430, 568],
          [0, 684, 622],
          [0, 967, 649],
        ];

        if (mode === "swarm") {
          list.length = 0;
          for (const y of [160, 244, 325, 395, 605])
            for (const x of [155, 246, 427, 718, 793, 1040])
              list.push([0, x + Math.round(16 * Math.sin(x + y)), y + Math.round(21 * Math.cos(x + y))]);
        }
        for (const [i, x, y] of list) {
          c.save();
          c.globalAlpha = 0.18;
          draw("foam", x, y + [10, 19, 13][i]);
          c.restore();
          const a = (Math.atan2(380 - y, 600 - x) * 180) / Math.PI;
          const near = x === 972 || x === 691;
          pose(types[i] + (near ? "_near" : "_move"), x, y, a);
          if (x === 972)
            draw("sound", x + 24 * Math.cos((a * Math.PI) / 180), y - 3 + 24 * Math.sin((a * Math.PI) / 180), a);
        }

        if (mode !== "swarm") pose("bug_death", 851, 414);
        if (mode === "burst")
          for (const [i, x, y] of [
            [0, 476, 316],
            [1, 511, 378],
            [2, 354, 549],
            [0, 589, 521],
            [0, 336, 198],
            [0, 913, 589],
            [1, 863, 275],
            [1, 711, 334],
            [0, 786, 300],
          ])
            pose(types[i] + "_death", x, y);
        // 示意图将敌弹实边放回最上层，取自实际渲染画布。
        for (const { x, y, radius } of state.projectiles) {
          c.save();
          c.beginPath();
          c.arc(x, y, radius + 0.4, 0, Math.PI * 2);
          c.clip();
          c.drawImage(canvas, 0, 0, 1200, 760);
          c.restore();
        }
      });
    return result;
  });
  for (const key of ["battle", "burst", "swarm"])
    result[key] = (await sharp(Buffer.from(result[key], "base64")).resize(1200).png().toBuffer()).toString(
      "base64",
    );
  for (const [name, data] of Object.entries(result))
    fs.writeFileSync(dir + name + ".png", Buffer.from(data, "base64"));
  await sharp(dir + "swarm.png")
    .greyscale()
    .toFile(dir + "swarm-gray.png");
  await sharp(dir + "battle.png")
    .greyscale()
    .toFile(dir + "battle-gray.png");
});
