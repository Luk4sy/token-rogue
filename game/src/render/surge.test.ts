import { type Container, Texture } from "pixi.js";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GameEvent, GameState, RenderFrame } from "../contract/types";
import { PartAtlas } from "./partAtlas";
import { Pieces } from "./pieces";
import { Ray, RAY_MS } from "./ray";
import { SurgeFx } from "./surgeFx";

const load = (name: string) =>
  new PartAtlas(JSON.parse(readFileSync(`public/assets/${name}/${name}.json`, "utf8")), Texture.WHITE.source);
const whales = load("whales"),
  surge = load("surge");
const frameOf = (state: object, deltaMs: number, events: GameEvent[] = []) =>
  ({ state: { runId: 1, phase: "playing", enemies: [], ...state } as unknown as GameState, events, alpha: 1, deltaMs }) as RenderFrame;

describe("深度思考射线", () => {
  const fired = (tier: number, targetX = 900, targetY = 300) =>
    ({ type: "weapon_fired", weaponId: "think_ray", tier, slot: 0, x: 600, y: 380, targetX, targetY }) as GameEvent;
  const make = () => {
    const bits = new Pieces(whales, 64);
    return { bits, ray: new Ray(surge, whales, bits) };
  };

  it("刀头落在目标上，一闪而过，暂停时停住，重开清掉", () => {
    const { ray } = make();
    const brow = { x: 606, y: 335 };
    const at = (ms: number, events: GameEvent[] = [], state = {}) => ray.update(frameOf(state, ms, events), brow, 600, 380);
    at(16, [fired(4)]);
    at(50);
    const beam = ray.beams.children[0]!;
    const far = beam.children[5]!.x;
    expect(beam.x + Math.cos(beam.rotation) * far).toBeCloseTo(900, 3);
    expect(beam.y + Math.sin(beam.rotation) * far).toBeCloseTo(300, 3);
    at(500, [], { phase: "paused" });
    expect(ray.active).toBe(1);
    at(0, [{ type: "run_started", runId: 2 }], { runId: 2 });
    expect(ray.active).toBe(0);
    at(16, [fired(1)], { runId: 2 });
    for (let t = 0; t <= RAY_MS; t += 20) at(20, [], { runId: 2 });
    expect(beam.visible).toBe(false);
    expect(ray.active).toBe(0);
  });

  it("贴身的目标刀也不会画反", () => {
    const { ray } = make();
    ray.update(frameOf({}, 16, [fired(2, 612, 340)]), { x: 606, y: 335 }, 600, 380);
    ray.update(frameOf({}, 40), { x: 606, y: 335 }, 600, 380);
    const [near, mid, far] = ray.beams.children[0]!.children as [Container, Container, Container];
    expect(near.scale.x).toBeGreaterThanOrEqual(0);
    expect(mid.scale.x).toBeGreaterThanOrEqual(0);
    expect(far.x).toBeGreaterThanOrEqual(near.x);
  });

  it("水尾、气泡、金星按品阶递增", () => {
    const counts = [1, 2, 3, 4].map((tier) => {
      const { ray, bits } = make();
      ray.update(frameOf({}, 16, [fired(tier)]), { x: 606, y: 335 }, 600, 380);
      return bits.active.length;
    });
    expect(counts).toEqual([0, 1, 4, 6]);
  });
});

describe("水爆", () => {
  it("圆边从头到尾等于事件里的半径", () => {
    const fx = new SurgeFx(surge);
    fx.play(frameOf({}, 16, [{ type: "explosion", x: 500, y: 300, radius: 70 }]), 600, 380);
    for (let i = 0; i < 12; i++) {
      const [burst] = fx.low.active;
      // 子图里圆边离中心 280 像素。
      expect(280 * burst!.sprite.scale.x).toBeCloseTo(70, 5);
      fx.play(frameOf({}, 16), 600, 380);
    }
  });
});
