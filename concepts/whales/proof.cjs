const fs = require("fs"),
  dir = "concepts/whales/",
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
    const whale = new Image();
    whale.src = "/assets/whales/whales.png";
    await whale.decode();
    const data = await (await fetch("/assets/whales/whales.json")).json();
    const colors = {};
    for (const tint of [...data.tiers.map((t) => t.tint), "#b8fbff"]) {
      const sheet = document.createElement("canvas");
      sheet.width = whale.width;
      sheet.height = whale.height;
      const pen = sheet.getContext("2d");
      pen.drawImage(whale, 0, 0);
      pen.globalCompositeOperation = "source-in";
      pen.fillStyle = tint;
      pen.fillRect(0, 0, sheet.width, sheet.height);
      colors[tint] = sheet;
    }
    const gun = "whale_gun",
      boom = "boom_whale";
    const rad = (k, i) => gameContent.weapons[k].tiers[i].projectileRadius;
    function sheet(name, width, height, scale, paint) {
      const el = document.createElement("canvas");
      el.width = width * scale;
      el.height = height * scale;
      const c = el.getContext("2d");
      c.scale(scale, scale);
      c.fillStyle = "#0b253c";
      c.fillRect(0, 0, width, height);
      function at(x, y, a, fx, sx = 1, sy = sx) {
        c.save();
        c.translate(x, y);
        c.rotate((a * Math.PI) / 180);
        c.scale(sx, sy);
        fx();
        c.restore();
      }
      function draw(key, x, y, a = 0, sx = 1, sy = sx, alpha = 1, tint = null, mob = false) {
        const { left, top, w, h, pivot, x: u, y: v } = (mob ? parts : data.parts)[key];
        at(
          x,
          y,
          a,
          () => {
            c.globalAlpha *= alpha;
            c.drawImage(
              mob ? atlas : colors[tint] || whale,
              left,
              top,
              w,
              h,
              (u - pivot[0]) / 8,
              (v - pivot[1]) / 8,
              w / 4,
              h / 4,
            );
          },
          sx,
          sy,
        );
      }
      function mob(k, x, y) {
        for (const [p, u, v, a = 0, f] of poses[k + "_move"])
          draw(p, x + (u - 384) / 8, y + (v - 384) / 8, a, f ? -1 : 1, 1, 1, null, true);
      }
      function pose(key, tint, extra = 0) {
        for (const [p, u, v, a = 0] of data.poses[key]) {
          const name = p + (tint ? "_rim" : ""),
            part = data.parts[name];
          draw(name, (u - 1024) / 8, (v - 1024) / 8, a, 1 + extra / part.w, 1 + extra / part.h, 1, tint);
        }
      }
      function shot(key, i, x, y, a = 0, back = false, effects = true) {
        const r = rad(key, i),
          s = r / rad(key, 3),
          { tint, bubbles, stars, wakeLength } = data.tiers[i];
        at(
          x,
          y,
          a,
          () => {
            const moving = key === gun,
              trail = moving ? 16 : 45;
            if (effects) {
              if (wakeLength) {
                draw("wake", -trail, 0, 0, wakeLength / 52, 0.84, 0.85);
                for (let j = 0; j < bubbles; j++)
                  draw("bubble", -trail - 13 - 14 * j, [-7, 7, -4][j], 0, [0.85, 0.6, 0.52][j]);
              } else draw("impact", -trail, 3, 170, 0.34, 0.29, 0.76);
              if (!moving) {
                draw(back ? "dashes" : "arc", -29, 0, -14, 1.18, 1.48, 0.74);
                if (i === 3 && back) draw("vortex", 1, 0, 0, 1.55, 1.55, 0.62);
              }
            }
            if (back) pose(key, "#b8fbff", 12);
            pose(key, tint);
            pose(key);
            if (effects && stars) {
              draw("star", -r * 0.68, -r * 0.87, 0, 1.16);
              draw("star", -r * 1.25, -r * 0.24, 0, 0.65);
            }
          },
          s,
        );
      }
      function spirit(x, y, opacity = 1) {
        // 先合成整鲸再统一降透明度，避免关节处叠深。
        const sub = document.createElement("canvas");
        sub.width = 900;
        sub.height = 360;
        const ctx = sub.getContext("2d");
        ctx.scale(4, 4);
        for (const [p, u, v] of data.poses.spirit) {
          const { left, top, w, h, pivot, x: a, y: b } = data.parts[p];
          ctx.drawImage(
            whale,
            left,
            top,
            w,
            h,
            112 + (u - 1024 + a - pivot[0]) / 8,
            45 + (v - 1024 + b - pivot[1]) / 8,
            w / 4,
            h / 4,
          );
        }
        c.save();
        c.globalAlpha = opacity;
        if (opacity < 1) c.globalCompositeOperation = "lighter";
        c.drawImage(sub, x - 112, y - 45, 225, 90);
        c.restore();
      }
      paint({ c, draw, pose, shot, spirit, mob });
      result[name] = el.toDataURL().split(",")[1];
    }
    sheet("radius", 400, 152, 4, ({ c, shot }) => {
      for (let i = 0; i < 4; i++)
        for (const [key, y] of [
          [gun, 32],
          [boom, 103],
        ]) {
          const x = 54 + i * 98;
          shot(key, i, x, y, 0, false, false);
          c.beginPath();
          c.arc(x, y, rad(key, i), 0, Math.PI * 2);
          c.lineWidth = 0.5;
          c.strokeStyle = "#aaff91";
          c.stroke();
        }
    });
    sheet("parts-4x", 392, 316, 4, ({ draw, spirit, shot }) => {
      spirit(119, 41);
      shot(gun, 3, 262, 40, 0, false, false);
      shot(boom, 3, 336, 40, 0, false, false);
      draw("spirit", 76, 119);
      draw("stock", 221, 120);
      draw("fluke", 287, 117);
      draw("pectoral", 368, 104);
      draw("dart", 27, 188);
      draw("dart_tail", 71, 188);
      draw("dart_fin", 98, 188);
      draw("ball", 151, 184);
      draw("ball_tail", 220, 184);
      draw("star", 245, 182);
      draw("bubble", 268, 182);
      draw("wake", 343, 183);
      draw("jet", 352, 183);
      draw("arc", 31, 260);
      draw("dashes", 81, 260);
      draw("ring", 144, 260);
      draw("vortex", 212, 260);
      draw("impact", 258, 267);
      for (let i = 0; i < 3; i++) {
        draw("spike_" + (i + 1), 305, 238 + 15 * i);
        draw("line", 259 + 24 * i, 287);
      }
      for (let i = 0; i < 4; i++)
        draw("dart_rim", 345 + 26 * (i % 2), 243 + 29 * (i >> 1), 0, 0.74, 0.74, 1, data.tiers[i].tint);
    });
    for (const dense of [true, false]) {
      if (!dense) {
        state.telegraphs = [];
        state.spawnMarkers = [];
        state.projectiles = state.projectiles.slice(0, 5);
      }
      sheet(dense ? "dense" : "tiers", 1200, 760, 3, ({ c, shot, mob, spirit, draw }) => {
        r.render({ state, events: [], alpha: 1, deltaMs: 16 });
        c.drawImage(canvas, 0, 0, 1200, 760);
        if (dense) {
          for (const [m, x, y] of [
            ["bug", 287, 231],
            ["turret", 293, 487],
            ["slime", 374, 559],
            ["bug", 473, 117],
            ["slime", 873, 345],
            ["bug", 834, 217],
            ["turret", 994, 229],
            ["bug", 780, 594],
            ["bug", 421, 276],
            ["bug", 918, 393],
            ["slime", 595, 609],
            ["bug", 742, 162],
          ])
            mob(m, x, y);
          for (const [x, y] of [
            [402, 181],
            [518, 196],
            [721, 241],
            [802, 335],
            [497, 530],
            [375, 337],
          ]) {
            const a = Math.atan2(y - 380, x - 600);
            shot(gun, 3, x, y, (a * 180) / Math.PI);
            draw("jet", 600 + 52 * Math.cos(a), 380 + 52 * Math.sin(a), (a * 180) / Math.PI, 0.7, 0.7, 0.67);
          }
        } else {
          spirit(776, 364, 0.3);
          mob("bug", 817, 357);
          mob("slime", 731, 385);
          for (let i = 0; i < 4; i++) {
            const x = 217 + i * 249;
            shot(gun, i, x, 165);
            shot(boom, i, x, 499);
            shot(boom, i, x, 614, 180, true);
          }
          draw("impact", 1046, 176);
          draw("ring", 1045, 498, 0, 1, 1, 0.7);
          draw("ring", 880, 616, 0, 0.85, 0.85, 0.7);
          draw("jet", 643, 378, 0, 1, 1, 0.9);
          for (let i = 0; i < 3; i++) {
            const a = -1.1 + 0.46 * i;
            draw("spike_" + (i + 1), 1041 + 14 * Math.cos(a), 157 + 14 * Math.sin(a), (a * 180) / Math.PI);
          }
          draw("star", 1042, 150);
        }
        for (const { x, y, radius } of state.projectiles) {
          c.save();
          c.beginPath();
          c.arc(x, y, radius + 1, 0, Math.PI * 2);
          c.clip();
          c.drawImage(canvas, 0, 0, 1200, 760);
          c.restore();
        }
      });
    }
    return result;
  });
  for (const [key, data] of Object.entries(result)) {
    const file = dir + key;
    const img = sharp(Buffer.from(data, "base64"));
    if (["tiers", "dense"].includes(key)) {
      img.resize(1200);
      await img
        .clone()
        .greyscale()
        .toFile(file + "-gray.png");
    }
    await img.toFile(file + ".png");
  }
});
