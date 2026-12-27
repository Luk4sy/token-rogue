const fs = require("fs"),
  dir = "concepts/surge/",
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
      function part(key, x, y, a = 0, sx = 1, sy = sx, alpha = 1, tint = null) {
        const { left, top, w, h, pivot, x: u, y: v } = surge.parts[key];
        at(
          x,
          y,
          a,
          () => {
            c.globalAlpha *= alpha;
            c.drawImage(tints[tint] || tex, left, top, w, h, (u - pivot[0]) / 8, (v - pivot[1]) / 8, w / 4, h / 4);
          },
          sx,
          sy,
        );
      }
      function tier(key, i, x, y, a = 0) {
        part(key + "_rim", x, y, a, 1, 1, 1, data.tiers[i].tint);
        part(key, x, y, a);
      }
      function stream(i, x, y) {
        const { wakeLength, bubbles } = data.tiers[i];
        if (wakeLength) draw("wake", x, y, 0, wakeLength / 52, 0.7, 0.85);
        for (let j = 0; j < bubbles; j++) draw("bubble", x - 11 - 14 * j, y + [-6, 6, -3][j], 0, 0.54);
      }
      function turret(i, x, y, a = 0) {
        part("landing", x, y + 10, 0, 1, 1, 0.55);
        tier("base", i, x, y);
        tier("barrel", i, x, y + 8, a);
        if (i === 3) part("crown", x, y - 16, -9);
      }
      function orb(i, x, y, a = 0) {
        at(x, y, a, () => {
          stream(i, -6, 0);
          if (i === 3) for (const j of [2, 1]) part("orb", -j * 12, 0, 0, 1 - j * 0.21, 1 - j * 0.21, 0.87);
          part("orb", 0, 0);
        });
      }
      function beam(i, x, y, X, Y) {
        const length = Math.hypot(X - x, Y - y),
          angle = (Math.atan2(Y - y, X - x) * 180) / Math.PI;
        at(x, y, angle, () => {
          const cap = Math.min(32, length / 2),
            middle = length - 2 * cap;
          const line = (scale, tint = null, alpha = 1) => {
            part("tip", 0, 0, 0, cap / 32, scale, alpha, tint);
            if (middle > 0) part("blade", cap, 0, 0, middle / 16, scale, alpha, tint);
            part("tip", length, 0, 0, -cap / 32, scale, alpha, tint);
          };
          line(i === 3 ? 0.96 : 1.04, data.tiers[i].tint, i === 3 ? 0.68 : 0.9);
          line(i === 3 ? 0.78 : 0.7, null, 1);
        });
        tier("gem", i, x, y);
        if (i === 3) {
          draw("star", x - 6, y - 9);
          draw("star", X - 26, Y - 9, 0, 0.82);
        }
      }
      paint({ c, draw, shot, spirit, mob, part, tier, stream, turret, orb, beam });
      result[name] = el.toDataURL().split(",")[1];
    }
    const tex = new Image();
    tex.src = "/assets/surge/surge.png";
    await tex.decode();
    const surge = await (await fetch("/assets/surge/surge.json")).json(),
      tints = {};
    for (const { tint } of data.tiers) {
      const layer = document.createElement("canvas");
      layer.width = tex.width;
      layer.height = tex.height;
      const pen = layer.getContext("2d");
      pen.drawImage(tex, 0, 0);
      pen.globalCompositeOperation = "source-in";
      pen.fillStyle = tint;
      pen.fillRect(0, 0, layer.width, layer.height);
      tints[tint] = layer;
    }
    const radius = gameContent.weapons.think_ray.tiers[3].explosion.radius;
    sheet("radius", 320, 198, 4, ({ c, part }) => {
      const show = (key, x, y, r) => {
        part(key, x, y);
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.strokeStyle = "#a5ff50";
        c.lineWidth = 0.55;
        c.stroke();
      };
      c.font = "6px monospace";
      c.textAlign = "center";
      c.fillStyle = "#c6f7ff";
      c.fillText("burst 560 x 560 px", 86, 172);
      c.fillText("center (280,280)   edge r=280 px", 86, 183);
      c.fillText("orb 56 x 56 px", 238, 117);
      c.fillText("center (28,28)   edge r=28 px", 238, 128);
      show("burst", 86, 86, radius);
      for (let i = 0; i < 4; i++) show("orb", 187 + 34 * i, 86, rad("mini_turret", i));
    });
    sheet("parts-4x", 388, 304, 4, ({ part, beam, turret, orb }) => {
      part("burst", 81, 82);
      part("hoop", 191, 37);
      part("gem", 244, 35);
      part("flash", 282, 35);
      part("tip", 318, 35);
      part("blade", 359, 35);
      beam(1, 180, 84, 367, 84);
      part("base", 190, 128);
      part("barrel", 232, 128);
      part("crown", 288, 129);
      part("orb", 336, 130);
      part("drop", 365, 130);
      part("pool", 63, 192);
      part("column", 155, 221);
      part("crest", 252, 209);
      part("stream", 342, 193);
      part("impact", 40, 261);
      part("spray", 99, 260);
      part("landing", 173, 262);
      turret(3, 252, 261);
      orb(3, 365, 263);
    });
    const markers = state.spawnMarkers,
      warning = state.telegraphs,
      bullets = state.projectiles;
    for (const key of ["tiers", "dense", "hit", "level", "merge"]) {
      const dense = key === "dense",
        gallery = key === "tiers";
      state.telegraphs = dense ? warning : [];
      state.spawnMarkers = dense ? markers : [];
      state.projectiles = gallery ? bullets.slice(0, 5) : bullets;
      sheet(key, 1200, 760, 2, ({ c, draw, shot, spirit, mob, part, tier, stream, turret, orb, beam }) => {
        const render = () => {
          r.render({ state, events: [], alpha: 1, deltaMs: 0 });
          c.drawImage(canvas, 0, 0, 1200, 760);
        };
        render();
        if (gallery) {
          for (let i = 0; i < 4; i++) {
            const x = 124 + 254 * i,
              y = 186;
            if (i === 3) part("burst", x + 168, y, 0, 1, 1, 0.57);
            stream(i, x - 7, y);
            beam(i, x, y, x + 168, y);
            mob("bug", x + 168, y);
            part("hoop", x + 168, y, 0, 1, 1, 0.82);
            turret(i, x, 558, -9);
            orb(i, x + 121, 547, -9);
            part("spray", x + 179, 539, 0, 0.48, 0.48, 0.88);
            mob("slime", x + 202, 534);
          }
        } else {
          for (const [k, x, y] of [
            ["bug", 420, 272],
            ["slime", 913, 354],
            ["turret", 287, 226],
            ["bug", 267, 483],
            ["bug", 641, 181],
            ["bug", 750, 570],
            ["slime", 412, 558],
            ["turret", 989, 208],
            ["bug", 732, 289],
            ["bug", 779, 594],
            ["slime", 194, 369],
          ])
            mob(k, x, y);
          if (dense) {
            part("burst", 420, 272, 0, 1, 1, 0.53);
            beam(3, 607, 332, 420, 272);
            mob("bug", 420, 272);
            part("hoop", 420, 272, 0, 1, 1, 0.86);
            turret(3, 720, 397, -13);
            orb(3, 827, 378, -13);
            orb(3, 870, 368, -13);
            shot("whale_gun", 3, 636, 228, -78);
            shot("boom_whale", 2, 352, 438, 164);
            draw("jet", 623, 319, -78, 0.59);
          } else if (key === "hit") {
            part("impact", 567, 383, -14);
            part("spray", 543, 353, 188);
            part("spray", 575, 420, 130, 0.7);
            part("drop", 550, 404, 202);
          } else if (key === "level") {
            part("pool", 600, 437, 0, 1.18, 1, 0.92);
            part("column", 600, 438, 0, 1.06, 0.52, 0.86);
            part("crest", 600, 418, 0, 1, 0.8, 0.96);
            for (const [x, y, s] of [
              [545, 377, 0.84],
              [555, 398, 0.58],
              [644, 396, 0.88],
              [648, 346, 0.6],
              [562, 332, 0.42],
              [656, 378, 0.46],
            ])
              draw("bubble", x, y, 0, s);
          } else {
            spirit(773, 361, 0.3);
            const x = 674,
              y = 312;
            part("stream", x - 14, y, -34);
            part("stream", x + 14, y, 146);
            part("flash", x, y, 0, 1.68, 1.68, 0.49, data.tiers[3].tint);
            tier("gem", 3, x, y);
            draw("star", x + 7, y - 8);
          }
        }
        for (const { x, y, radius } of state.projectiles) {
          c.save();
          c.beginPath();
          c.arc(x, y, radius + 0.8, 0, Math.PI * 2);
          c.clip();
          c.drawImage(canvas, 0, 0, 1200, 760);
          c.restore();
        }
      });
    }
    return result;
  });
  for (const [key, data] of Object.entries(result)) {
    const file = dir + key,
      img = sharp(Buffer.from(data, "base64"));
    if (!["parts-4x", "radius"].includes(key)) {
      img.resize(1200);
      await img
        .clone()
        .greyscale()
        .toFile(file + "-gray.png");
    }
    await img.toFile(file + ".png");
  }
});
