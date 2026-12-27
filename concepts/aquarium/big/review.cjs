const fs = require("fs"),
  s = require("../../deepseek/hero-v2/tools/node_modules/sharp"),
  dir = "concepts/aquarium/big/";
const gd = "concepts/bosses/girls/";
async function actors() {
  const entries = [];
  for (const [name, left, top, width] of [
    ["grok", 0, 512, 484],
    ["grok", 460, 512, 620],
    ["gemini-B", 0, 0, 480],
    ["gemini-B", 0, 512, 480],
    ["gemini-B", 993, 0, 543],
    ["gemini-B", 993, 512, 543],
    ["gemini-B", 480, 0, 510],
  ]) {
    const data = await s(gd + name + "-source.png")
      .extract({ left, top, width, height: 512 })
      .raw()
      .toBuffer();
    for (let i = 0; i < data.length; i += 4) {
      const x = (i / 4) % width,
        y = Math.floor(i / 4 / width);
      if (
        data[i + 3] < 64 ||
        (name === "grok" && (left ? x < 28 && y < 260 : x > 454 && y >= 260))
      )
        data.fill(0, i, i + 4);
    }
    const png = await s(data, { raw: { width, height: 512, channels: 4 } })
      .trim({ threshold: 15 })
      .modulate({ brightness: name === "grok" ? 0.89 : 1 })
      .png()
      .toBuffer();
    entries.push("data:image/png;base64," + png.toString("base64"));
  }
  return entries;
}
require("../../deepseek/hero-v2/tools/common.cjs")(async (p, url) => {
  // Only the proof page suppresses the old single-screen background.
  await p.route("**/src/render/stage.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/background: (0x050a14|330260),/i, "backgroundAlpha: 0,")
      .replace(
        /floorLayer = new Aquarium\(textures.aquarium\);/,
        "floorLayer = new Aquarium(textures.aquarium); floorLayer.visible=false;",
      );
    if (
      !body.includes("backgroundAlpha: 0") ||
      !body.includes("floorLayer.visible=false")
    )
      throw Error("未屏蔽旧底图");
    await route.fulfill({ response, body });
  });
  await p.route("**/fx-check", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<body style="margin:0"><div style="width:1200px;height:804px"></div></body>',
    }),
  );
  await p.addInitScript(() =>
    Object.defineProperty(window, "devicePixelRatio", { value: 2 }),
  );
  await p.goto(url + "fx-check");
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
        config: {
          seed: 0,
          lastWave: 5,
          shopAfterLastWave: false,
          levelUpEnabled: false,
        },
      });
      const state = structuredClone(engine.getState());
      Object.assign(state, {
        enemies: [],
        weapons: [],
        spawnMarkers: [],
        pickups: [],
        projectiles: [],
        telegraphs: [],
      });
      const body = (x, y, id) => ({ x, y, prevX: x, prevY: y, id });
      for (const [x, y] of [
        [231, 350],
        [325, 233],
        [346, 419],
        [572, 230],
        [768, 184],
        [672, 460],
        [547, 405],
        [932, 229],
        [958, 432],
        [340, 561],
        [863, 628],
        [671, 588],
      ])
        state.projectiles.push({
          ...body(x, y, 500 + state.projectiles.length),
          faction: "enemy",
          radius: 7,
          kind: "enemy_orb",
        });
      for (const [x, y] of [
        [325, 467],
        [348, 182],
        [583, 287],
        [686, 284],
        [1011, 348],
        [533, 497],
        [758, 521],
        [647, 248],
        [370, 600],
        [525, 622],
        [912, 146],
        [266, 245],
        [595, 474],
        [537, 402],
      ])
        state.pickups.push({
          ...body(x, y, 600 + state.pickups.length),
          kind: state.pickups.length % 2 ? "xp" : "gold",
          value: 1,
          attracted: false,
          radius: 0,
        });
      const load = async (src) => {
        const i = new Image();
        i.src = src;
        await i.decode();
        return i;
      };
      const [atlas, ma, splash, ring, ...cast] = await Promise.all(
        [
          "/assets/boss-fx/boss-fx.png",
          "/assets/mobs/mobs.png",
          "/assets/water/splash.png",
          "/assets/water/ring.png",
          ...sources,
        ].map(load),
      );
      const get = async (k) =>
        (await fetch("/assets/" + k + "/" + k + ".json")).json();
      const { parts, border, groups } = await get("boss-fx"),
        m = await get("mobs");
      const game = document.querySelector("canvas"),
        sheet = document.createElement("canvas"),
        c = sheet.getContext("2d"),
        result = {};
      function start(w, h, zoom) {
        sheet.width = w * zoom;
        sheet.height = h * zoom;
        c.scale(zoom, zoom);
        c.fillStyle = "#0a2339";
        c.fillRect(0, 0, w, h);
      }
      function end(k) {
        result[k] = sheet.toDataURL().split(",")[1];
      }
      function art(
        key,
        x,
        y,
        w,
        h,
        a = 1,
        angle = 0,
        flip = false,
        invert = false,
      ) {
        const f = parts[key],
          img = f
            ? atlas
            : key === "splash"
              ? splash
              : key === "ring"
                ? ring
                : cast[key];
        const ax = f ? (f.pivot[0] - f.x) / (2 * f.w) : 0.5,
          ay = f ? (f.pivot[1] - f.y) / (2 * f.h) : 0.5;
        c.save();
        c.translate(x, y);
        c.rotate((angle * Math.PI) / 180);
        c.scale(flip ? -1 : 1, invert ? -1 : 1);
        c.globalAlpha = a;
        c.drawImage(
          img,
          f?.left || 0,
          f?.top || 0,
          f?.w || img.width,
          f?.h || img.height,
          -w * ax,
          -h * ay,
          w,
          h,
        );
        c.restore();
      }
      function mob(key, x, y) {
        for (const [part, px, py, a = 0, flip] of m.poses[key + "_move"]) {
          const { left, top, w, h, x: u, y: v, pivot } = m.parts[part];
          c.save();
          c.translate(x + (px - 384) / 8, y + (py - 384) / 8);
          c.rotate((a * Math.PI) / 180);
          if (flip) c.scale(-1, 1);
          c.drawImage(
            ma,
            left,
            top,
            w,
            h,
            (u - pivot[0]) / 8,
            (v - pivot[1]) / 8,
            w / 4,
            h / 4,
          );
          c.restore();
        }
      }
      const path = "/assets/aquarium/big/",
        layout = await (await fetch(path + "layout.json")).json();
      const tiles = {};
      await Promise.all(
        [
          ...new Set([
            "arrow",
            "edge",
            "floor",
            ...layout.marks.map((v) => v[0]),
            ...layout.walls.map((v) => v[0]),
          ]),
        ].map(async (key) => (tiles[key] = await load(path + key + ".webp"))),
      );
      const world = document.createElement("canvas");
      world.width = 3600;
      world.height = 2280;
      const g = world.getContext("2d");
      g.scale(2, 2);
      g.save();
      g.translate(52, 68);
      g.fillStyle = g.createPattern(tiles.floor, "repeat");
      g.fillRect(0, 0, 1696, 1024);
      g.restore();
      for (const [n, x, y, w, h, alpha] of layout.marks) {
        g.globalAlpha = alpha;
        g.drawImage(tiles[n], x - w / 2, y - h / 2, w, h);
      }
      g.globalAlpha = 1;
      for (const [n, ...box] of layout.walls) g.drawImage(tiles[n], ...box);
      result.world = world.toDataURL().split(",")[1];
      function tinted(key, color) {
        const a = document.createElement("canvas"),
          im = tiles[key];
        a.width = im.width;
        a.height = im.height;
        const d = a.getContext("2d");
        d.drawImage(im, 0, 0);
        d.globalCompositeOperation = "multiply";
        d.fillStyle = color;
        d.fillRect(0, 0, a.width, a.height);
        d.globalCompositeOperation = "destination-in";
        d.drawImage(im, 0, 0);
        return a;
      }
      const cameras = {
        dash: [0, 0],
        swap: [600, 0],
        spawn: [0, 380],
        kill: [600, 380],
        stars: [300, 190],
      };
      function drawMap(k, twin, full = false) {
        const [u, v] = full ? [0, 0] : cameras[k];
        c.save();
        c.translate(-u, -v);
        c.drawImage(world, 0, 0, 1800, 1140);
        for (const [key, x, y, w, h, rot] of layout.lights)
          art(
            key === "tank"
              ? key
              : key + "_" + (twin ? (x < 900 ? "yellow" : "orchid") : "amber"),
            x,
            y,
            w,
            h,
            1,
            rot,
          );
        c.restore();
        if (full) return;
        for (const [x, y, a, w] of [
          [0, 0, 0, 1200],
          [1200, 0, 90, 760],
          [1200, 760, 180, 1200],
          [0, 760, -90, 760],
        ]) {
          c.save();
          c.translate(x, y);
          c.rotate((a * Math.PI) / 180);
          c.beginPath();
          c.moveTo(0, 0);
          c.lineTo(w, 0);
          c.lineTo(w - 40, 40);
          c.lineTo(40, 40);
          c.closePath();
          c.clip();
          c.globalAlpha = layout.edge.alpha;
          c.drawImage(
            tinted(
              "edge",
              !twin ? "#ffad47" : a === 90 || a === 180 ? "#e879f9" : "#fbbf24",
            ),
            0,
            0,
            w,
            40,
          );
          c.restore();
        }
      }
      start(1200, 760, 2);
      drawMap("stars", true);
      for (const [x, y, a, color] of [
        [28, 311, 180, "#fbbf24"],
        [1172, 489, 0, "#e879f9"],
      ]) {
        c.save();
        c.translate(x, y);
        c.rotate((a * Math.PI) / 180);
        c.drawImage(tinted("arrow", color), -12, -8.5, 24, 17);
        c.restore();
      }
      end("arrows");
      start(1200, 760, 2);
      drawMap("dash", false);
      c.drawImage(tinted("arrow", "#ff4d6d"), 1160, 417, 24, 17);
      end("queen");
      for (const k of ["dash", "swap", "stars", "spawn", "kill"]) {
        const twin = ["swap", "stars"].includes(k),
          lane = ["swap", "dash"].includes(k);
        state.telegraphs = lane
          ? [
              {
                id: 125,
                ownerId: 124,
                kind: twin ? "gemini_swap" : "grok_dash",
                x1: twin ? 224 : 988,
                y1: 521,
                x2: twin ? 972 : 237,
                y2: 521,
                width: twin ? 52 : 60,
                ticksLeft: 20,
                ticksTotal: 48,
              },
            ]
          : [];
        r.render({ state, events: [], alpha: 1, deltaMs: 16 });
        start(1200, 760, 2);
        function base() {
          c.drawImage(
            game,
            0,
            (game.height * 44) / 804,
            game.width,
            (game.height * 760) / 804,
            0,
            0,
            1200,
            760,
          );
        }
        c.clearRect(0, 0, 1200, 760);
        base();
        if (k === "dash") {
          for (const side of [-1, 1])
            for (let n = 0; n < 5; n++) {
              const h = [18, 18, 16, 12, 8][n];
              art(
                ["wall", "wall", "break", "break", "mist"][n],
                648 + n * 72,
                521 + side * 28,
                86,
                h,
                [0.98, 0.9, 0.74, 0.56, 0.35][n],
                0,
                true,
                side > 0,
              );
            }
          art(1, 595, 521, 168, 98);
        }
        if (k === "swap") {
          for (const j of [0, 1]) {
            const dx = j ? 1 : -1,
              x = j ? 761 : 434;
            for (let n = 0; n < 3; n++)
              art(
                (j ? "magenta" : "gold") + (n ? "_fade" : ""),
                x + dx * (68 + n * 59),
                521,
                83,
                20 - 3 * n,
                [0.82, 0.59, 0.35][n],
                0,
                !!j,
              );
            art(4 + j, x, 521, 121, 90, 1, 0, true);
          }
        }
        if (k === "stars") {
          art(6, 312, 326, 112, 148);
          art(3, 884, 316, 102, 148);
        }
        if (k === "spawn") {
          art("puddle", 800, 423, 245, 45, 0.69);
          art("rear", 800, 415, 253, 98, 0.89);
          art(0, 800, 382, 146, 155);
          art("front", 800, 435, 221, 37, 0.9);
        }
        if (k === "kill") {
          art("ring", 822, 408, 315, 101, 0.59);
          art(0, 818, 337, 146, 155, 0.38);
          art("splash", 821, 370, 265, 148, 0.76);
          art("frame_l", 745, 283, 90, 88, 0.9, -21);
          art("frame_r", 917, 268, 86, 85, 0.91, 29);
          for (let n = 0; n < 12; n++) {
            const a = n * 2.4;
            art(
              n % 3 ? "rain" : "glass",
              824 + Math.cos(a) * (150 + n * 4),
              337 + Math.sin(a) * 133,
              24 + n,
              22 + n,
              0.75,
              n * 37,
            );
          }
        }
        if (lane) {
          const rad = twin ? 26 : 30;
          c.save();
          c.beginPath();
          for (const sign of [-1, 1])
            c.rect(261, 521 + sign * rad - 1.75, 680, 3.5);
          c.clip();
          base();
          c.restore();
          for (const x of twin ? [434, 761] : [581]) {
            c.strokeStyle = twin
              ? x === 434
                ? "#fbbf24"
                : "#e879f9"
              : "#ff4d6d";
            c.lineWidth = 2;
            c.beginPath();
            c.arc(x, 521, rad, 0, Math.PI * 2);
            c.stroke();
          }
        }
        for (const [id, x, y] of [
          ["bug", 372, 299],
          ["bug", 666, 163],
          ["slime", 284, 451],
          ["bug", 528, 234],
          ["bug", 887, 487],
          ["turret", 966, 573],
          ["bug", 598, 606],
          ["bug", 701, 358],
        ])
          mob(id, x, y);
        c.save();
        c.beginPath();
        for (const b of state.projectiles) {
          c.moveTo(b.x + 11, b.y);
          c.arc(b.x, b.y, 11, 0, Math.PI * 2);
        }
        c.clip();
        base();
        c.restore();
        if (k === "stars") {
          const { radius, count, spreadDeg } =
            gameContent.enemies.gemini_twin.shot;
          for (let i = 0; i < count; i++) {
            const a =
              ((i - (count - 1) / 2) * spreadDeg * Math.PI) / 180 - 0.16;
            const x = 335 + 165 * Math.cos(a),
              y = 321 - 165 * Math.sin(a);
            c.save();
            c.beginPath();
            c.arc(x, y, 16, 0, Math.PI * 2);
            c.clip();
            c.restore();
            art("star", x, y, radius * 2, radius * 2);
          }
        }

        const actors = document.createElement("canvas");
        actors.width = 2400;
        actors.height = 1520;
        actors.getContext("2d").drawImage(sheet, 0, 0);
        start(1800, 1140, 2);
        drawMap(k, twin, true);
        const [u, v] = cameras[k];
        c.drawImage(actors, u, v, 1200, 760);
        result[k + "-world"] = sheet
          .toDataURL("image/webp", 0.95)
          .split(",")[1];
        start(1200, 760, 2);
        drawMap(k, twin);
        c.drawImage(actors, 0, 0, 1200, 760);
        end(k);
      }
      return result;
    },
    await actors(),
  );
  for (const [key, v] of Object.entries(result)) {
    if (key.endsWith("-world")) {
      fs.writeFileSync(dir + key + ".webp", Buffer.from(v, "base64"));
      continue;
    }
    const img = s(Buffer.from(v, "base64"));
    await img.toFile(dir + key + ".png");
    if (key !== "world")
      await img
        .clone()
        .grayscale()
        .toFile(dir + key + "-gray.png");
  }
});
