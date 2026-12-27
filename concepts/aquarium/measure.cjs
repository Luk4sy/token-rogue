require("../deepseek/hero-v2/tools/common.cjs")(async (p, url) => {
  await p.route("**/meter", (r) => r.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await p.goto(url + "meter");
  console.log(
    await p.evaluate(async () => {
      const src = "/src/render/aquarium.ts";
      const { loadAquarium, Aquarium, panels } = await import(src);
      const { Application } = await import((await (await fetch(src)).text()).match(/from "([^"]*pixi[^"]*)"/)[1]);
      const app = new Application();
      await app.init({ width: 1200, height: 760, autoStart: false, preference: "webgl" });
      const layer = app.stage.addChild(new Aquarium(await loadAquarium("/assets/")));
      const [l, t, w, h] = panels.floor;
      const ctx = document.createElement("canvas");
      ctx.width = w;
      ctx.height = h;
      const c = ctx.getContext("2d", { willReadFrequently: true });
      const sample = () => {
        app.render();
        c.drawImage(app.canvas, -l, -t);
        const data = c.getImageData(0, 0, w, h).data;
        return Float32Array.from(
          { length: w * h },
          (_, i) => (0.2126 * data[4 * i] + 0.7152 * data[4 * i + 1] + 0.0722 * data[4 * i + 2]) / 2.55,
        );
      };
      const waves = layer.children.slice(5);
      waves.forEach((s) => (s.visible = false));
      const base = sample();
      waves.forEach((s) => (s.visible = true));
      const pts = [
        [227, 184],
        [927, 172],
        [304, 481],
        [742, 538],
      ];
      let peak = 0,
        mean = 0;
      const readings = pts.map(() => 0);
      for (let j = 0; j <= 600; j++) {
        layer.update({ state: { phase: "playing", runId: 1 }, events: [], deltaMs: 50 });
        if (j % 20) continue;
        const a = sample();
        let sum = 0;
        for (let i = 0; i < a.length; i++) {
          sum += a[i];
          peak = Math.max(peak, a[i] - base[i]);
        }
        mean = Math.max(mean, sum / a.length);
        pts.forEach(([x, y], n) => {
          let v = 0;
          for (let i = -32; i < 32; i++) for (let k = -32; k < 32; k++) v += a[(y - t + i) * w + x - l + k];
          readings[n] = Math.max(readings[n], v / 4096);
        });
      }
      app.destroy(true, { children: true });
      return { pts, readings, peak, mean };
    }),
  );
});
