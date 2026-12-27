const s = require("../../deepseek/hero-v2/tools/node_modules/sharp"),
  fs = require("fs"),
  dir = "concepts/bosses/gemini/",
  out = "game/public/assets/bosses/";
fs.mkdirSync(dir + "poses", { recursive: true });
const sprites = require("../../../game/public/assets/bosses/gemini.json");
require("../../deepseek/hero-v2/tools/common.cjs")(async (p, url) => {
  await p.route("**/gemini-check", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<body style="margin:0"><div style="width:1200px;height:804px"></div></body>',
    }),
  );
  await p.addInitScript(() =>
    Object.defineProperty(window, "devicePixelRatio", { value: 2 }),
  );
  await p.goto(url + "gemini-check");
  p.on("console", (m) => {
    if (m.text().startsWith("size")) console.log(m.text());
  });
  const raw = await s("concepts/bosses/girls/gemini-B-source.png")
    .extract({ left: 0, top: 0, width: 495, height: 1024 })
    .raw()
    .toBuffer();
  const results = await p.evaluate(
    async ({ parts, poses, original }) => {
      const load = async (src) => {
        const a = new Image();
        a.src = src;
        await a.decode();
        return a;
      };
      const atlas = await load("/assets/bosses/gemini.png"),
        ref = await load(original);
      const image = (w, h) =>
        Object.assign(document.createElement("canvas"), {
          width: w,
          height: h,
        });
      const result = {};
      const save = (k, a) => (result[k] = a.toDataURL().split(",")[1]);
      function paint(c, [key, x, y, a, mirror, sx, sy]) {
        const t = parts[key],
          b = parts[t.mirrorOf] || t;
        c.save();
        c.translate((x - 627) / 2, (y - 627) / 2);
        c.rotate((a * Math.PI) / 180);
        c.scale((!!t.mirrorOf !== mirror ? -1 : 1) * sx, sy);
        c.drawImage(
          atlas,
          b.left,
          b.top,
          b.w,
          b.h,
          (b.x - b.pivot[0]) / 2,
          (b.y - b.pivot[1]) / 2,
          b.w,
          b.h,
        );
        c.restore();
      }
      const figures = {};
      for (const [k, pose] of Object.entries(poses)) {
        const stage = image(1400, 1090),
          c = stage.getContext("2d");
        c.translate(700, 640);
        pose.forEach((v) => paint(c, v));
        const pix = c.getImageData(0, 0, 1400, 1090).data;
        const lost = {};
        if (k.endsWith("_stand")) {
          const m = image(1400, 1090),
            d = m.getContext("2d");
          d.translate(700, 640);
          pose
            .filter(([q]) => !q.includes("blade"))
            .forEach((v) => paint(d, v));
          const bits = d.getImageData(0, 0, 1400, 1090).data;
          let min = 1400,
            max = 0,
            top = 1090;
          for (let i = 3; i < bits.length; i += 4)
            if (bits[i] >= 128) {
              let x = (i >> 2) % 1400;
              min = Math.min(x, min);
              max = Math.max(x, max);
              top = Math.min(top, Math.floor(i / 5600));
            }
          if (max - min + 1 > 380 || Math.abs(800 - top - 500) > 12)
            throw Error("站姿尺寸");
          console.log("size body", k, (max - min + 1) / 4, (800 - top) / 4);
        }
        let x0 = 1400,
          y0 = 1090,
          x1 = 0,
          y1 = 0,
          holes = 0;
        for (let n = 3; n < pix.length; n += 4) {
          const x = (n >> 2) % 1400,
            y = Math.floor(n / 5600);
          if (pix[n] < 128) {
            if ((x - 700) ** 2 + (y - 640) ** 2 < 104 ** 2) {
              holes++;
              const a = Math.floor((y - 640) / 20);
              lost[a] = (lost[a] || 0) + 1;
            }
            continue;
          }
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
        if (!k.endsWith("_kneel") && holes) throw Error(k + " 判定圈");
        if (k.endsWith("_aim") && y1 - y0 + 1 > 460) throw Error(k + " 超高");
        if (k.endsWith("_dash") && (x0 < 436 || y0 < 456 || y1 > 824))
          throw Error(k + " 越界");
        console.log(
          "size",
          k,
          (x1 - x0 + 1) / 4,
          (y1 - y0 + 1) / 4,
          (x0 - 700) / 4,
          (y0 - 640) / 4,
          (y1 - 640) / 4,
          holes,
          JSON.stringify(lost),
        );
        if (!k.includes("limits")) {
          const closeup = image(x1 - x0 + 41, y1 - y0 + 41);
          closeup.getContext("2d").drawImage(stage, 20 - x0, 20 - y0);
          save("poses/" + k, closeup);
        }
        figures[k] = { stage, x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
      }
      function bg(w, h) {
        const a = image(w, h),
          c = a.getContext("2d");
        c.fillStyle = "#113450";
        c.fillRect(0, 0, w, h);
        return [a, c];
      }
      function grid(title, list, n, w, h) {
        const [a, c] = bg(w * n, Math.ceil(list.length / n) * h);
        list.forEach((key, i) => {
          const mid = ((i % n) + 0.5) * w,
            y = (Math.floor(i / n) + 0.5) * h;
          if (key.startsWith("B")) {
            c.drawImage(
              ref,
              0,
              key === "B0" ? 0 : 512,
              495,
              512,
              mid - 277,
              y - 287,
              554,
              574,
            );
            return;
          }
          const f = figures[key],
            z = Math.min((w - 36) / f.w, (h - 44) / f.h);
          c.save();
          if (title === "comparison" && key === "pink_stand") {
            c.translate(mid * 2, 0);
            c.scale(-1, 1);
          }
          c.drawImage(
            f.stage,
            f.x0,
            f.y0,
            f.w,
            f.h,
            mid - (f.w * z) / 2,
            y - (f.h * z) / 2,
            f.w * z,
            f.h * z,
          );
          c.restore();
        });
        save(title, a);
      }

      const pairs = (names) =>
        ["gold", "pink"].flatMap((n) => names.map((t) => n + "_" + t));
      grid(
        "assembled",
        pairs([
          "stand",
          "glide",
          "fire",
          "aim",
          "dash",
          "cancel",
          "hurt",
          "half",
          "kneel",
        ]),
        3,
        600,
        640,
      );
      grid("comparison", ["B0", "gold_stand", "B1", "pink_stand"], 2, 620, 640);
      grid("limits", pairs(["limits", "limits_back"]), 2, 630, 640);
      const [flat, c] = bg(
        2100,
        Math.ceil(Object.keys(parts).length / 6) * 366,
      );
      Object.entries(parts).forEach(([k, t], i) => {
        const b = parts[t.mirrorOf] || t;
        const z = Math.min(322 / b.w, 290 / b.h, 3),
          x = ((i % 6) + 0.5) * 350,
          y = Math.floor(i / 6) * 366 + 159;
        c.save();
        c.translate(x, y);
        if (t.mirrorOf) c.scale(-1, 1);
        c.drawImage(
          atlas,
          b.left,
          b.top,
          b.w,
          b.h,
          (-b.w * z) / 2,
          (-b.h * z) / 2,
          b.w * z,
          b.h * z,
        );
        c.restore();
        c.fillStyle = "#c3e7ff";
        c.textAlign = "center";
        c.font = "21px monospace";
        c.fillText(k, x, y + 171);
      });
      save("parts", flat);
      const { createRenderer } = await import("/src/render/index.ts"),
        { createFakeEngine } = await import("/src/app/fake/FakeEngine.ts");
      const renderer = createRenderer();
      await renderer.mount(document.querySelector("div"));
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
        projectiles: [],
        pickups: [],
        weapons: [],
        spawnMarkers: [],
        telegraphs: [
          {
            id: 101,
            ownerId: 20,
            kind: "gemini_swap",
            x1: 175,
            y1: 561,
            x2: 1025,
            y2: 561,
            width: 52,
            ticksLeft: 22,
            ticksTotal: 48,
          },
        ],
      });
      for (const [x, y] of [
        [466, 330],
        [527, 406],
        [678, 385],
        [705, 348],
        [740, 297],
        [787, 429],
        [444, 241],
        [641, 509],
      ])
        state.projectiles.push({
          x,
          y,
          prevX: x,
          prevY: y,
          kind: "enemy_orb",
          radius: 7,
          id: 500 + state.projectiles.length,
          faction: "enemy",
        });
      renderer.render({ state, events: [], alpha: 1, deltaMs: 16 });
      const game = document.querySelector("canvas");
      for (const shadow of [false, true]) {
        const [a, c] = bg(2400, 1520);
        if (!shadow) c.drawImage(game, 0, 44 * 2, 2400, 1520, 0, 0, 2400, 1520);
        else {
          c.fillStyle = "#edf2fa";
          c.fillRect(0, 0, 2400, 1520);
        }
        c.scale(2, 2);
        for (const [k, x, y] of [
          ["gold_glide", 195, 244],
          ["pink_fire", 448, 244],
          ["gold_aim", 766, 244],
          ["pink_aim", 997, 244],
          ["gold_dash", 367, 561],
          ["pink_dash", 833, 561],
        ]) {
          const { stage } = figures[k],
            m = image(stage.width, stage.height),
            mc = m.getContext("2d");
          mc.drawImage(stage, 0, 0);
          mc.globalCompositeOperation = "source-in";
          mc.fillStyle = shadow ? "black" : "#ffdba4";
          mc.fillRect(0, 0, m.width, m.height);
          function layer(tex, u = 0, v = 0) {
            c.save();
            c.translate(x, y);
            if (k.startsWith("gold")) c.scale(-1, 1);
            c.drawImage(tex, -175 + u, -160 + v, 350, 272.5);
            c.restore();
          }
          if (!shadow) {
            for (let q = 0; q < 16; q++)
              layer(
                m,
                Math.cos((q * Math.PI) / 8) * 0.8,
                Math.sin((q * Math.PI) / 8) * 0.8,
              );
            layer(stage);
          } else layer(m);
          if (!shadow) {
            c.strokeStyle = "#ff4d6d";
            c.lineWidth = 2;
            c.beginPath();
            c.arc(x, y, 26, 0, 2 * Math.PI);
            c.stroke();
          }
        }
        save(shadow ? "silhouette" : "battle", a);
      }
      return result;
    },
    {
      ...sprites,
      original:
        "data:image/png;base64," +
        (
          await s(raw, { raw: { width: 495, height: 1024, channels: 4 } })
            .png()
            .toBuffer()
        ).toString("base64"),
    },
  );
  for (const [key, str] of Object.entries(results))
    await s(Buffer.from(str, "base64"))
      .png()
      .toFile(dir + key + ".png");
  await s(dir + "battle.png")
    .greyscale()
    .toFile(dir + "battle-gray.png");
});
