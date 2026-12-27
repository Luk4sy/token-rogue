const fs = require("fs"),
  dir = "concepts/bosses/girls/",
  sharp = require("../../deepseek/hero-v2/tools/node_modules/sharp");
require("../../deepseek/hero-v2/tools/common.cjs")(async (p, url) => {
  await p.route("**/mob-check", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<body style="margin:0"><div style="width:1200px;height:760px"></div></body>',
    }),
  );
  await p.addInitScript(() =>
    Object.defineProperty(window, "devicePixelRatio", { value: 2 }),
  );
  await p.goto(url + "mob-check");
  p.on("console", (msg) => {
    if (msg.text().includes("holes") || msg.text().includes("lane"))
      console.log(msg.text());
  });
  const result = await p.evaluate(
    async (sources) => {
      const { createRenderer } = await import("/src/render/index.ts"),
        { createFakeEngine } = await import("/src/app/fake/FakeEngine.ts"),
        { gameContent } = await import("/src/data/index.ts");
      const { computeViewport } = await import("/src/render/viewport.ts");
      const viewport = computeViewport(1200, 760);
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
      state.enemies = [];
      state.pickups = [];
      state.projectiles = [];
      state.weapons = [];
      state.spawnMarkers = [
        {
          id: 123,
          enemyId: "popup_bug",
          x: 366,
          y: 429,
          ticksLeft: 21,
          ticksTotal: 48,
        },
      ];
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
        [905, 218],
        [678, 255],
        [681, 344],
        [521, 362],
        [475, 333],
        [300, 198],
        [604, 595],
        [288, 493],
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
      const { parts, poses } = await (
        await fetch("/assets/mobs/mobs.json")
      ).json();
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
          c.drawImage(
            atlas,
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
      for (const twin of [false, true]) {
        const name = twin ? "gemini" : "grok",
          rad = gameContent.enemies[twin ? "gemini_twin" : "grok_elite"].radius;
        const sprite = (i, row, col) =>
          imgs[(twin ? 6 + i * 6 + row * 3 : i * 3) + col];
        sheet.width = 2160;
        sheet.height = twin ? 1260 : 1090;
        for (let i = 0; i < 2; i++) {
          const x = i * 1080,
            mid = x + 540;
          const grad = c.createRadialGradient(mid, 300, 30, mid, 420, 770);
          grad.addColorStop(0, "#214566");
          grad.addColorStop(1, "#07172e");
          c.fillStyle = grad;
          c.fillRect(x, 0, 1080, sheet.height);
          c.fillStyle = "#1a3550";
          c.fillRect(x, 675, 1080, 2);
          c.fillStyle = "#b1ecff";
          c.font = "italic 900 58px Arial";
          c.fillText(i ? "B" : "A", x + 36, 73);
          if (!twin) {
            draw(sprite(i, 0, 0), mid, 340, 780, 613);
            draw(sprite(i, 0, 1), x + 338, 885, 620, 360);
            draw(sprite(i, 0, 2), x + 884, 885, 341, 351);
          } else
            for (let j = 0; j < 2; j++) {
              draw(
                sprite(i, j, 0),
                x + 293 + 494 * j,
                348,
                491,
                591,
                j === 1 && !i,
              );
              draw(
                sprite(i, j, 1),
                x + 157 + 285 * j,
                966,
                276,
                408,
                j === 1 && !i,
              );
              draw(
                sprite(i, j, 2),
                x + 830,
                828 + 272 * j,
                431,
                248,
                i ? j === 1 : j === 0,
              );
            }
        }
        c.fillStyle = "#4386aa";
        c.fillRect(1079, 0, 2, sheet.height);
        result[name] = sheet.toDataURL().split(",")[1];
        for (let i = 0; i < 2; i++) {
          sheet.width = 2400;
          sheet.height = 1520;
          c.scale(2, 2);
          Object.assign(state.telegraphs[0], {
            kind: twin ? "gemini_swap" : "grok_dash",
            x1: 264,
            y1: 536,
            x2: 927,
            y2: 536,
            width: 2 * rad,
          });
          r.render({ state, events: [], alpha: 1, deltaMs: 16 });
          c.drawImage(canvas, 0, 0, 1200, 760);
          const laneY =
            viewport.offsetY + viewport.scale * state.telegraphs[0].y1;
          console.log("lane", laneY);
          for (const [x, y] of [
            [400, 213],
            [941, 235],
            [485, 435],
            [793, 639],
            [913, 409],
            [642, 250],
          ])
            mob("bug", x, y);
          for (let j = 0; j < (twin ? 2 : 1); j++) {
            const color = twin ? (j ? "#e879f9" : "#fbbf24") : "#ff4d6d";
            function circle(x, y) {
              c.beginPath();
              c.arc(x, y, rad, 0, Math.PI * 2);
              c.lineWidth = 2;
              c.strokeStyle = color;
              c.stroke();
            }
            const img = sprite(i, j, 0);
            const w = twin ? (i ? 102 : 95) : i ? 146 : 129,
              h = twin ? (i ? 148 : 131) : 155;
            const x = twin ? (j ? 809 : 390) : 796,
              y = 396;
            const offset = twin ? 0 : i ? -10.5 : -13.5;
            const tmp = document.createElement("canvas");
            tmp.width = 400;
            tmp.height = 400;
            const t = tmp.getContext("2d");
            t.scale(2, 2);
            t.translate(100 + offset, 145);
            if (twin && j && !i) t.scale(-1, 1);
            t.drawImage(img, -w / 2, (twin ? 40 : i ? 40 : 38) - h, w, h);
            let holes = 0;
            const pixels = t.getImageData(0, 0, 400, 400).data;
            for (let a = -rad * 2; a < rad * 2; a++)
              for (let b = -rad * 2; b < rad * 2; b++)
                if (
                  Math.hypot(a + 0.5, b + 0.5) <= rad * 2 &&
                  pixels[((b + 290) * 400 + 200 + a) * 4 + 3] < 128
                )
                  holes++;
            console.log("holes", name, i, j, holes);
            if (holes) throw Error("判定未覆盖");
            c.drawImage(tmp, x - 100, y - 145, 200, 200);
            circle(x, y);
            const rush = sprite(i, j, twin ? 2 : 1),
              rh = twin ? 90 : 98,
              rw = (rush.width * rh) / rush.height;
            const dx = twin && !j ? 430 : 751,
              sign = twin && !j ? 1 : -1;
            draw(
              rush,
              dx + sign * (rad + 38 - rw / 2),
              laneY,
              rw,
              rh,
              twin && (i ? j === 1 : j === 0),
            );
            circle(dx, laneY);
          }
          result[name + "-" + (i ? "B" : "A")] = sheet
            .toDataURL()
            .split(",")[1];
        }
      }
      return result;
    },
    await load(),
  );
  for (const [key, str] of Object.entries(result)) {
    const img = sharp(Buffer.from(str, "base64"));
    if (key.includes("-"))
      await img
        .clone()
        .greyscale()
        .toFile(dir + key + "-gray.png");
    await img.toFile(dir + key + ".png");
  }
});
async function load() {
  const imgs = [];
  for (const [key, xs] of [
    ["grok", [0, 455, 1087, 1536]],
    ["gemini-A", [0, 470, 921, 1536]],
    ["gemini-B", [0, 480, 993, 1536]],
  ]) {
    for (let j = 0; j < 2; j++)
      for (let k = 0; k < 3; k++) {
        const left = xs[k],
          width = xs[k + 1] - left + (key === "grok" && j && k === 0 ? 35 : 0);
        const data = await sharp(dir + key + "-source.png")
          .extract({ left, top: j * 512, width, height: 512 })
          .raw()
          .toBuffer();
        for (let y = 0; y < 512; y++)
          for (let x = 0; x < width; x++) {
            const b = (y * width + x) * 4;
            if (
              data[b + 3] < 64 ||
              (key === "grok" &&
                j &&
                ((k === 0 &&
                  ((y > 264 && x >= 455) || (x >= 478 && y >= 256))) ||
                  (k === 1 && x < 30 && y < 260)))
            )
              data.fill(0, b, b + 4);
          }
        let body = await sharp(data, {
          raw: { width, height: 512, channels: 4 },
        })
          .trim({ threshold: 15 })
          .modulate({ brightness: key === "grok" ? 0.89 : 1 })
          .extend({
            top: 4,
            bottom: 4,
            left: 4,
            right: 4,
            background: "#00000000",
          })
          .png()
          .toBuffer();
        if (key === "gemini-B" && k === 2) {
          // 扑击时收束星刃，移到身后。保持纵向包围盒不变，避免人物随配件缩小。
          const { width: bw, height: bh } = await sharp(body).metadata();
          const blades = await sharp(dir + "stream-blades.png")
            .extract({ left: 130, top: j ? 532 : 54, width: 1262, height: 447 })
            .resize(245, 138, { fit: "fill" })
            .modulate({ brightness: 0.75 })
            .flop(Boolean(j))
            .png()
            .toBuffer();
          body = await sharp({
            create: {
              width: bw + 118,
              height: bh,
              channels: 4,
              background: "#00000000",
            },
          })
            .composite([
              {
                input: blades,
                left: j ? 0 : bw - 127,
                top: Math.round(bh * 0.4),
              },
              { input: body, left: j ? 118 : 0, top: 0 },
            ])
            .png()
            .toBuffer();
        }
        const rim = await sharp(body)
          .extractChannel(3)
          .erode(3)
          .raw()
          .toBuffer({ resolveWithObject: true });
        const { width: w, height: h } = rim.info;
        const png = await sharp(
          await sharp({
            create: { width: w, height: h, channels: 3, background: "#ffe0a1" },
          })
            .joinChannel(rim.data, {
              raw: { width: w, height: h, channels: 1 },
            })
            .png()
            .toBuffer(),
        )
          .composite([{ input: body }])
          .png()
          .toBuffer();
        imgs.push("data:image/png;base64," + png.toString("base64"));
      }
  }
  return imgs;
}
