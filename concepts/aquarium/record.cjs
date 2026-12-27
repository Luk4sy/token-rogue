const modules = "../deepseek/hero-v2/tools/";
const fs = require("fs"),
  cp = require("child_process"),
  ff = require(modules + "node_modules/@ffmpeg-installer/ffmpeg").path;
const out = "concepts/aquarium/review/";
require(modules + "common.cjs")(async (p, url) => {
  await p.route("**/art-check", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<body style="margin:0"><div style="width:1200px;height:760px"></div></body>',
    }),
  );
  await p.goto(url + "art-check");
  await p.evaluate(async () => {
    const { createRenderer } = await import("/src/render/index.ts"),
      { createEngine } = await import("/src/engine/index.ts"),
      { gameContent } = await import("/src/data/index.ts"),
      { GameDriver } = await import("/src/app/driver.ts"),
      { createFakeEngine } = await import("/src/app/fake/FakeEngine.ts"),
      { WALKABLE } = await import("/src/contract/types.ts");
    const r = createRenderer();
    await r.mount(document.querySelector("div"));
    const canvas = document.querySelector("canvas");
    let driver, engine, edge, frames, active;
    window.start = (name, total) => {
      frames = total;
      active = name;
      engine =
        name === "combat" ? createEngine(gameContent) : createFakeEngine(name === "edges" ? "mobs" : "bullets");
      driver = new GameDriver({
        engine,
        takeInput() {
          const t = engine.getState().tick;
          return {
            moveX: Math.cos(t * 0.024),
            moveY: Math.sin(t * 0.024),
            pointer: null,
            dash: t === 180 || t === 460,
          };
        },
        onFrame(f) {
          r.render(f);
        },
      });
      driver.dispatch({
        type: "start_run",
        config: { seed: 0, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: false },
      });
      edge = structuredClone(engine.getState());
      if (name === "edges") {
        edge.enemies = edge.enemies.slice(0, 3);
        edge.weapons = [];
        edge.spawnMarkers = [];
        edge.pickups = [];
        edge.runId = 98;
      }
    };
    window.step = (i) => {
      if (active === "edges") {
        const { minX: l, maxX: rgt, minY: t, maxY: b } = WALKABLE;
        const w = rgt - l,
          h = b - t,
          len = 2 * w + 2 * h;
        const place = (o, d) => {
          let s = ((i * len) / (frames - 1) + d) % len;
          o.prevX = o.x;
          o.prevY = o.y;
          if (s < w) {
            o.x = l + s;
            o.y = t;
          } else if (s < w + h) {
            o.x = rgt;
            o.y = t + s - w;
          } else if (s < 2 * w + h) {
            o.x = rgt - (s - w - h);
            o.y = b;
          } else {
            o.x = l;
            o.y = b - (s - 2 * w - h);
          }
          if (!i) {
            o.prevX = o.x;
            o.prevY = o.y;
          }
        };
        place(edge.player, 0);
        edge.enemies.forEach((en, i) => place(en, 150 * (i + 1)));
        edge.player.moving = true;
        edge.player.facingX = Math.sign(edge.player.x - edge.player.prevX);
        r.render({ state: edge, events: [], alpha: 1, deltaMs: 1000 / 60 });
      } else {
        driver.frame((i * 1000) / 60);
        if (engine.getState().phase !== "playing") throw Error(engine.getState().phase);
      }
      return canvas.toDataURL("image/jpeg", 0.94).split(",")[1];
    };
  });
  for (const [name, total] of [
    ["edges", 540],
    ["bullets", 240],
    ["combat", 660],
  ]) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(name)) continue;
    await p.evaluate(([name, n]) => start(name, n), [name, total]);
    const enc = cp.spawn(
      ff,
      [
        "-loglevel",
        "error",
        "-y",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-framerate",
        "60",
        "-i",
        "-",
        "-c:v",
        "libx264",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        out + name + ".mp4",
      ],
      { stdio: ["pipe", "inherit", "inherit"] },
    );
    const done = new Promise((resolve, reject) =>
      enc.on("exit", (c) => (c ? reject(Error("ffmpeg " + c)) : resolve())),
    );
    for (let f = 0; f < total; f++) {
      const jpg = Buffer.from(await p.evaluate((i) => step(i), f), "base64");
      if (!enc.stdin.write(jpg)) await new Promise((res) => enc.stdin.once("drain", res));
      if (f === 0 || f === 129 || f === 270 || f === 400 || f === total - 1)
        fs.writeFileSync(".cache/hero-v2/" + name + f + ".jpg", jpg);
    }
    enc.stdin.end();
    await done;
    console.log(name, total);
  }
});
