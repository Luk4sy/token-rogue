// @vitest-environment jsdom
import { Texture } from "pixi.js";
import { describe, expect, it } from "vitest";
import type { RenderFrame } from "../contract/types";
import { FxSystem } from "./fxState";
import { PartAtlas } from "./partAtlas";
import { BeadTails, FootRings, MAX_RINGS, MAX_TAILS, sweepArc, TAIL_LENGTH } from "./smallWater";

const part = (w: number, h: number) => ({ x: 0, y: 0, w, h, left: 0, top: 0, pivot: [w, h] as [number, number] });
const atlas = new PartAtlas({ parts: { ring: part(256, 92), wake: part(208, 36) }, poses: {} }, Texture.WHITE.source);

const frame = ({ ms = 1000 / 60, phase = "playing", runId = 1, moving = true, dashTicks = 0, restart = false } = {}) =>
  ({ state: { phase, runId, player: { moving, dashTicks } }, events: restart ? [{ type: "run_started", runId }] : [], deltaMs: ms, alpha: 1 }) as unknown as RenderFrame;

/** 每秒四步，跑 sec 秒，返回出现过的水环位置。 */
function run(feet: FootRings, sec: number, fps = 60) {
  const seen = new Set<number>();
  let most = 0;
  for (let i = 1; i <= sec * fps; i++) {
    const t = i / fps;
    feet.update(frame({ ms: 1000 / fps }), { stride: 2 * t + 0.01, flip: 1 }, 220 * t, 100);
    for (const p of feet.rings.active) seen.add(Math.round(p.x));
    most = Math.max(most, feet.rings.active.length);
  }
  return { seen, most };
}

describe("脚下小水环", () => {
  it("每落一脚出一个，留在原地，同时最多几个，数量固定", () => {
    const feet = new FootRings(atlas);
    const { seen, most } = run(feet, 5);
    expect(seen.size).toBeGreaterThanOrEqual(19);
    expect(seen.size).toBeLessThanOrEqual(21);
    expect(most).toBeLessThanOrEqual(3);
    expect(feet.rings.view.children).toHaveLength(MAX_RINGS);
  });

  it("60、120、180 帧每秒出的个数一样", () => {
    const counts = [60, 120, 180].map((fps) => run(new FootRings(atlas), 4.9, fps).seen.size);
    expect(new Set(counts).size).toBe(1);
  });

  it("站着、冲刺、不在战斗里都不出；转身时步态来回跳也不连着出", () => {
    for (const still of [{ moving: false }, { dashTicks: 5 }, { phase: "shop" }]) {
      const feet = new FootRings(atlas);
      for (let i = 0; i < 60; i++) feet.update(frame(still), { stride: i / 10, flip: 1 }, 0, 0);
      expect(feet.rings.active).toHaveLength(0);
    }
    const feet = new FootRings(atlas);
    for (let i = 0; i < 6; i++) feet.update(frame(), { stride: i % 2, flip: 1 }, 0, 0);
    expect(feet.rings.active).toHaveLength(1);
  });

  it("暂停冻结，重开清零", () => {
    const feet = new FootRings(atlas);
    run(feet, 1);
    const look = () => feet.rings.view.children.map((s) => [s.visible, s.x, s.scale.x, s.alpha]);
    const before = look();
    for (let i = 0; i < 30; i++) feet.update(frame({ phase: "paused" }), { stride: 9 + i, flip: 1 }, 0, 0);
    expect(look()).toEqual(before);
    feet.update(frame({ restart: true, moving: false }), { stride: 0, flip: 1 }, 0, 0);
    expect(feet.rings.active).toHaveLength(0);
    run(feet, 1);
    feet.update(frame({ runId: 2, moving: false }), { stride: 0, flip: 1 }, 0, 0);
    expect(feet.rings.active).toHaveLength(0);
  });

  it("有水环图时不再撒圆点，缺图时照旧撒", () => {
    const dots = (simple: boolean) => {
      const fx = new FxSystem();
      fx.simpleSteps = simple;
      const player = { x: 0, y: 0, moving: true, dashTicks: 0, facingX: 1 };
      for (let i = 0; i < 20; i++)
        fx.update({ state: { phase: "playing", runId: 1, enemies: [], player }, events: [], deltaMs: 16, alpha: 1 } as unknown as RenderFrame, 0, 0);
      return fx.particles.filter((p) => p.active).length;
    };
    expect(dots(true)).toBeGreaterThan(0);
    expect(dots(false)).toBe(0);
  });
});

describe("吸豆水尾", () => {
  const draw = (tails: BeadTails, n: number, dx = 7.7, dy = 0) => {
    tails.begin();
    for (let i = 0; i < n; i++) tails.add(i * 10, 50, dx, dy);
    tails.end();
    return tails.view.children.filter((t) => t.visible);
  };

  it("拖在运动方向后面，极短；几乎不动的不画", () => {
    const [tail] = draw(new BeadTails(atlas), 1, 0, 7.7);
    expect(tail!.rotation).toBeCloseTo(Math.PI / 2);
    expect((tail as unknown as { width: number }).width).toBeLessThanOrEqual(TAIL_LENGTH);
    expect(draw(new BeadTails(atlas), 5, 0.1, 0)).toHaveLength(0);
    const fast = draw(new BeadTails(atlas), 1, 60, 0)[0] as unknown as { width: number };
    expect(fast.width).toBeCloseTo(TAIL_LENGTH);
  });

  it("豆子再多也只有这么多条，而且加起来不会更亮；没有豆子就全部收起", () => {
    const tails = new BeadTails(atlas);
    const total = (n: number) => draw(tails, n).reduce((sum, t) => sum + t.alpha, 0);
    const some = total(14);
    expect(total(30)).toBeCloseTo(some);
    expect(total(500)).toBeCloseTo(some);
    expect(draw(tails, 500)).toHaveLength(MAX_TAILS);
    expect(tails.view.children).toHaveLength(MAX_TAILS);
    expect(draw(tails, 0)).toHaveLength(0);
  });

  it("波末弧线两头贴着直线，中间最弯 42", () => {
    expect(sweepArc(1, 500)).toBeCloseTo(0);
    expect(sweepArc(0, 500)).toBeCloseTo(0);
    expect(sweepArc(0.5, 500)).toBeCloseTo(42);
    expect(sweepArc(0.5, 50)).toBeCloseTo(11);
  });
});
