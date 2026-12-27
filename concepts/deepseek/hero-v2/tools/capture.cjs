const fs = require("fs"),
  cp = require("child_process"),
  ff = require("@ffmpeg-installer/ffmpeg").path;
const out = require("./paths.cjs").out;
const encode = (a) => cp.execFileSync(ff, ["-y", "-loglevel", "error", ...a]);
require("./common.cjs")(async (p, url) => {
  await p.route("**/preview-rig", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<body style="margin:0"><div style="width:2400px;height:1520px"></div></body>',
    }),
  );
  await p.goto(url + "preview-rig");
  await p.evaluate(async () => {
    const { createRenderer } = await import("/src/render/index.ts"),
      { createEngine } = await import("/src/engine/index.ts"),
      { gameContent } = await import("/src/data/index.ts");
    const e = createEngine(gameContent);
    e.dispatch({
      type: "start_run",
      config: { seed: 0, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true },
    });
    const r = createRenderer();
    await r.mount(document.querySelector("div"));
    const canvas = document.querySelector("canvas");
    const c = document.createElement("canvas");
    c.width = 720;
    c.height = 480;
    const ctx = c.getContext("2d");
    let id = 0,
      s;
    window.snap = (name, frame) => {
      if (!frame) {
        s = structuredClone(e.getState());
        s.runId = ++id;
        s.player.facingX = -1;
        s.player.invulnTicks = 0;
        s.weapons = [];
      }
      const q = s.player,
        events = [],
        f = frame;
      const mix = name === "preview" || name === "next" || name === "side-run" || name === "unified";
      if (mix) {
        q.moving = f > 22 && f < 235;
        q.facingX = f < 99 ? -1 : 1;
      } else q.moving = name.startsWith("run");
      if (name === "orbit" || mix)
        s.weapons = ["whale_gun", "think_ray", "boom_whale", "mini_turret", "whale_gun", "think_ray"].map(
          (weaponId, i) => ({ weaponId, tier: (i % 4) + 1, slot: i }),
        );
      if (
        (mix && [124, 154, 184, 214].includes(f)) ||
        (["fire", "run-fire", "orbit"].includes(name) && f % 30 === 13)
      )
        events.push({
          type: "weapon_fired",
          weaponId: "whale_gun",
          slot: 0,
          tier: 1,
          x: q.x,
          y: q.y,
          targetX: q.x + (!mix ? -140 : f === 214 ? -140 : f === 124 ? 140 : 0),
          targetY: q.y + (f === 154 ? -140 : f === 184 ? 140 : 0),
        });
      if (mix) {
        for (const e of events)
          s.projectiles.push({
            id: f,
            kind: "whale",
            sourceWeapon: "whale_gun",
            faction: "player",
            x: q.x,
            y: q.y,
            prevX: q.x,
            prevY: q.y,
            vx: (e.targetX - e.x) * 3.6,
            vy: (e.targetY - e.y) * 3.6,
            tier: 1,
            radius: 10,
          });
        for (const shot of s.projectiles) {
          shot.x += shot.vx / 60;
          shot.y += shot.vy / 60;
        }
      }
      if (name === "hit" && f === 16) {
        events.push({ type: "player_hit", damage: 9, hp: 71, x: q.x, y: q.y });
        q.knockbackDirX = 1;
        q.invulnTicks = 39;
      }
      if (q.invulnTicks) q.invulnTicks--;
      if (mix && f >= 65 && f <= 78) {
        q.dashTicks = Math.max(0, 76 - f);
        q.dashDirX = -1;
        q.dashDirY = 0;
      }
      if (name === "dash") {
        q.dashTicks = f >= 12 && f < 23 ? 23 - f : 0;
        q.dashDirX = -1;
        q.dashDirY = 0;
      }
      if (name === "celebrate" && f === 10) events.push({ type: "level_gained", level: 2 });
      if (name === "death" && f >= 12) s.phase = "gameover";
      if (name === "victory" && f >= 10) {
        s.phase = "wave_sweep";
        s.wave.wave = 5;
      }
      if (mix || name === "dash" || q.moving) {
        q.prevX = q.x;
        q.x += q.dashTicks ? -7 : q.moving ? q.facingX * 3.666667 : 0;
      }
      if (name === "poise") {
        q.facingX = f >= 100 ? 1 : -1;
        q.moving = (f >= 26 && f < 62) || (f >= 120 && f < 156);
        q.prevX = q.x;
        q.x += q.moving ? q.facingX * 3.66 : 0;
      }
      if (name === "glide") {
        const t = f % 42;
        if (!t) {
          q.x = 600;
          q.y = 380;
        }
        const a = (Math.floor(f / 42) * Math.PI) / 4;
        q.dashTicks = t >= 12 && t < 23 ? 23 - t : 0;
        q.facingX = q.dashDirX = Math.cos(a);
        q.dashDirY = Math.sin(a);
        q.moving = t < 31;
        q.prevX = q.x;
        q.prevY = q.y;
        const v = q.dashTicks ? 8 : q.moving ? 3.6 : 0;
        q.x += v * q.dashDirX;
        q.y += v * q.dashDirY;
      }
      r.render({ state: s, alpha: 1, deltaMs: 1000 / 60, events });
      ctx.drawImage(
        canvas,
        Math.round(
          (name.startsWith("run") || ["poise", "glide"].includes(name)
            ? q.x
            : mix
              ? 605 + (q.x - 605) * 0.83
              : 600) * 2,
        ) - 360,
        name === "glide" ? Math.round(q.y * 2) - 280 : 475,
        720,
        480,
        0,
        0,
        720,
        480,
      );
      return c.toDataURL("image/png").split(",")[1];
    };
  });
  for (let name of process.argv.slice(2)) {
    if (!/^[a-z-]+$/.test(name)) throw Error("无效片段名");
    const total =
      {
        poise: 200,
        glide: 336,
        calm: 156,
        unified: 300,
        "side-run": 300,
        next: 300,
        preview: 300,
        idle: 270,
        dash: 48,
        death: 70,
        orbit: 180,
        victory: 108,
      }[name] || 90;
    const dir = require("./paths.cjs").out + name + "/";
    fs.mkdirSync(dir, { recursive: true });
    for (let f = 0; f < total; f++)
      fs.writeFileSync(
        dir + f + ".png",
        Buffer.from(await p.evaluate(([n, f]) => snap(n, f), [name, f]), "base64"),
      );
    const path = out + name;
    encode([
      "-framerate",
      "60",
      "-i",
      dir + "%d.png",
      "-frames:v",
      String(total),
      "-pix_fmt",
      "yuv420p",
      "-c:v",
      "libx264",
      "-crf",
      "15",
      path + ".mp4",
    ]);
    if (name === "preview" || name === "next" || name === "side-run" || name === "unified")
      encode([
        "-i",
        path + ".mp4",
        "-vf",
        "fps=24,scale=540:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse",
        path + ".gif",
      ]);
    console.log(name, total);
  }
});
