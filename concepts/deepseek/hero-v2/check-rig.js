// 在游戏 Vite 开发服务器同源空页面运行。使用真引擎和 GameDriver，
// 人工指定屏幕刷新时刻，以便逐帧重放。仅检查渲染树，不读取显卡像素。
async function checkRig() {
  const { createRenderer } = await import("/src/render/index.ts");
  const path = performance
    .getEntriesByType("resource")
    .find((e) => e.name.includes("/src/render/heroRig.ts")).name;
  const { HeroRig } = await import(path);
  const { createEngine } = await import("/src/engine/index.ts");
  const { gameContent } = await import("/src/data/index.ts");
  const { GameDriver } = await import("/src/app/driver.ts");
  const old = HeroRig.prototype.update;
  let rig;
  HeroRig.prototype.update = function (...args) {
    rig = this;
    return old.apply(this, args);
  };
  const el = document.createElement("div");
  el.style.cssText = "width:1200px;height:760px";
  document.body.append(el);
  const renderer = createRenderer();
  await renderer.mount(el);
  const results = [];
  let seed = 789;
  function rand() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function visible(node) {
    for (let n = node; n; n = n.parent) {
      if (!n.visible || !n.renderable) return 0;
    }
    for (let n = node; n; n = n.parent) if (n.alpha !== 1) throw Error("半透明部件 " + n.label);
    return 1;
  }
  function count(...parts) {
    return parts.reduce((sum, p) => sum + visible(p), 0);
  }
  function point(mesh, i) {
    const v = mesh.geometry.positions;
    const p = mesh.worldTransform.apply({ x: v[i * 2], y: v[i * 2 + 1] });
    return [p.x, p.y].map((x) => +x.toFixed(4));
  }
  try {
    for (const [hz, frames, random] of [
      [60, 1800, true],
      [60, 330, false],
      [120, 330, false],
    ]) {
      let tick = 0,
        x = 1,
        y = 0,
        turns = 0,
        shots = 0,
        dashes = 0,
        checks = 0,
        flip = 1;
      const samples = [];
      const engine = createEngine(gameContent);
      const driver = new GameDriver({
        engine,
        takeInput() {
          tick++;
          if (!random) {
            x = 0.28;
            y = tick % 100 < 50 ? 1 : -1;
          } else if (tick % 3 === 0) {
            x = tick % 180 < 60 ? (tick % 6 ? 1 : -1) : Math.floor(rand() * 3) - 1;
            y = Math.floor(rand() * 3) - 1;
          }
          return { moveX: x, moveY: y, dash: random && tick % 125 === 3, pointer: null };
        },
        onFrame(frame) {
          renderer.render(frame);
          if (!checks && frame.deltaMs === 0) return;
          if (!["playing", "wave_sweep", "shop"].includes(frame.state.phase))
            throw Error("中断 " + tick + " " + frame.state.phase);
          checks++;
          const n = rig.nodes,
            r = rig.running,
            m = rig.motion;
          if (m.flip !== flip) turns++;
          flip = m.flip;
          if (m.shotAge === 0) shots++;
          const dash = Number(m.pose === "dash");
          dashes += dash;
          const slide = visible(rig.slide);
          const body = count(n.torso, r.dress) + slide;
          const hands = count(n.arm_l, n.arm_l_fist, n.arm_r, ...r.arms) + 2 * slide;
          const legs = count(n.leg_l, n.leg_r, n.leg_sit, rig.sitR, ...r.legs) + 2 * slide;
          const head = count(n.head, rig.face) + slide;
          if (
            body !== 1 ||
            hands !== 2 ||
            legs !== 2 ||
            head !== 1 ||
            Math.abs(rig.body.scale.x) < (0.85 * 110) / 1222
          )
            throw Error(JSON.stringify({ tick, body, hands, legs, head }));
          if (!random && checks > 30)
            samples.push([
              tick,
              ...point(r.legs[1], 48),
              ...point(r.arms[1], 40),
              ...point(rig.soft.hair_back, 43),
            ]);
        },
      });
      driver.dispatch({
        type: "start_run",
        config: { seed: 0, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: false },
      });
      for (let i = 0; i <= frames; i++) {
        driver.frame((1000 * i) / hz);
        if (engine.getState().phase === "shop") driver.dispatch({ type: "leave_shop" });
      }
      results.push({ hz, checks, turns, shots, dashes, samples });
    }
  } finally {
    HeroRig.prototype.update = old;
    renderer.destroy();
    el.remove();
  }
  return results;
}
