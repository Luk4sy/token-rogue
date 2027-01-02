import { type Container, DOMAdapter, Texture } from "pixi.js";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { GameEvent, GameState, RenderFrame } from "../contract/types";
import { Confluence } from "./confluence";
import { Fountain } from "./fountain";
import { PartAtlas } from "./partAtlas";
import { Pieces } from "./pieces";
import { Orb } from "./orb";
import { Pods } from "./pods";
import { Ray, RAY_MS } from "./ray";
import { Shots } from "./shots";
import { Spirit } from "./spirit";
import { SurgeFx } from "./surgeFx";

beforeAll(() => DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as never }));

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
    const fx = new SurgeFx(surge, new Shots(whales, {}));
    fx.play(frameOf({}, 16, [{ type: "explosion", x: 500, y: 300, radius: 70 }]), 600, 380);
    for (let i = 0; i < 12; i++) {
      const [burst] = fx.low.active;
      // 子图里圆边离中心 280 像素。
      expect(280 * burst!.sprite.scale.x).toBeCloseTo(70, 5);
      fx.play(frameOf({}, 16), 600, 380);
    }
  });
});

describe("气泡炮台", () => {
  const turret = (id: number, tier = 4, o = {}) => ({ id, slot: 0, tier, x: 400, y: 300, prevX: 400, prevY: 300, ticksLeft: 300, aimX: 1, aimY: 0, ...o });
  const make = () => new Pods(surge, whales, new Pieces(surge, 32), new Pieces(whales, 64));

  it("炮管跟着最近的怪转，开火那一刻对准真实方向，60、120、180Hz 一致", () => {
    const ends = [60, 120, 180].map((hz) => {
      const pods = make();
      const state = { turrets: [turret(1)], enemies: [{ x: 400, y: 100 }] };
      for (let i = 0; i <= hz / 2; i++) {
        const t = i / hz;
        state.enemies[0]!.x = 400 + 300 * t;
        pods.update(frameOf(state, i ? 1000 / hz : 0));
      }
      return pods.live.get(1)!.aim;
    });
    expect(ends[0]).toBeCloseTo(Math.atan2(-200, 150), 0);
    expect(Math.abs(ends[1]! - ends[0]!)).toBeLessThan(0.03);
    expect(Math.abs(ends[2]! - ends[0]!)).toBeLessThan(0.03);
    const pods = make();
    pods.update(frameOf({ turrets: [turret(1, 4, { aimX: 0, aimY: 1 })] }, 16, [{ type: "turret_fired", turretId: 1, x: 400, y: 300 }]));
    expect(pods.live.get(1)!.aim).toBeCloseTo(Math.PI / 2, 5);
  });

  it("反复放置和重开，对象数量不增长", () => {
    const pods = make();
    for (let run = 1; run <= 30; run++) {
      pods.update(frameOf({ runId: run, turrets: Array.from({ length: 12 }, (_, i) => turret(run * 100 + i)) }, 16, [{ type: "run_started", runId: run }]));
      pods.update(frameOf({ runId: run, turrets: [] }, 16));
      expect(pods.size).toBe(12);
      expect(pods.live.size).toBe(0);
    }
  });

  it("水弹从炮口出来，追上后和真实位置重合，圆边等于真实半径", () => {
    const shots = new Shots(whales, { turret_shot: (a) => new Orb(a, surge) });
    const p = { id: 9, kind: "turret_shot", faction: "player", x: 400, y: 300, prevX: 400, prevY: 300, vx: 420, vy: 0, radius: 7, tier: 4, returning: false };
    for (let i = 0; i < 20; i++) {
      shots.update(frameOf({ projectiles: [p] }, 1000 / 60), 100, 100);
      const { x, y } = shots.live.get(9)!.view;
      expect(x).toBeGreaterThanOrEqual(400 + 20 * 0.88 - 0.01);
      if (i > 6) expect([x, y]).toEqual([p.x, 300]);
      p.prevX = p.x;
      p.x += 7;
    }
    expect(28 * 0.25 * shots.live.get(9)!.view.scale.x).toBeCloseTo(7, 5);
  });
});

describe("受伤", () => {
  it.each([[1, 0], [0, 1], [-0.7, 0.7]])("撞击星在挨打的一侧，离开判定点，不用圆环", (kx, ky) => {
    const fx = new SurgeFx(surge, new Shots(whales, {}));
    fx.play(frameOf({ player: { knockbackDirX: kx, knockbackDirY: ky, facingX: 1 } }, 16, [{ type: "player_hit", damage: 8, hp: 9, x: 600, y: 380 }]), 600, 380);
    const star = fx.active.at(-1)!;
    expect(star.sprite.texture).toBe(surge.textures.impact);
    const dx = star.sprite.x - 600,
      dy = star.sprite.y - 380;
    expect(dx * kx + dy * ky).toBeLessThan(-25);
    expect(Math.hypot(dx, dy)).toBeGreaterThan(28);
  });
});

describe("升级水柱", () => {
  const up = [{ type: "level_gained", level: 2 }] as GameEvent[];
  it("事件当帧就播，跑动也跟着，0.5 秒内收完，暂停停住，重开清掉", () => {
    const fountain = new Fountain(surge, new Pieces(whales, 64));
    fountain.update(frameOf({}, 16, up), 600, 380);
    expect(fountain.back.visible).toBe(true);
    let ms = 0;
    for (; fountain.playing && ms < 900; ms += 10) {
      fountain.update(frameOf({}, 10), 600 + ms, 380);
      if (fountain.playing) expect(fountain.back.x).toBe(600 + ms);
      if (ms === 100) for (let i = 0; i < 60; i++) fountain.update(frameOf({ phase: "paused" }, 16), 700, 380);
    }
    expect(ms).toBeLessThanOrEqual(500);
    fountain.update(frameOf({}, 16, up), 600, 380);
    fountain.update(frameOf({ runId: 2 }, 0, [{ type: "run_started", runId: 2 }]), 600, 380);
    expect(fountain.back.visible).toBe(false);
  });
});

describe("合成汇流", () => {
  const merged = (tier: number, slot: number, weaponId = "whale_gun") => ({ type: "weapon_merged", weaponId, tier, slot, fromSlot: 5 }) as GameEvent;
  const weapons = [{ weaponId: "whale_gun", tier: 2 }, { weaponId: "think_ray", tier: 4 }, null, null, null, null];
  const base = { weapons, telegraphs: [], player: { x: 600, y: 380, facingX: 1 } };
  const at = (slot: number) => ({ x: slot * 100, y: 50 });

  it("商店里不播，开波后只播最高阶那一把，0.5 秒内结束，之后不再播", () => {
    const spirit = new Spirit(whales);
    const flow = new Confluence(surge, whales, spirit);
    flow.update(frameOf({ ...base, phase: "shop" }, 16, [merged(4, 1, "think_ray"), merged(2, 0)]), at);
    expect(flow.playing).toBe(false);
    flow.update(frameOf(base, 16, [{ type: "wave_started", wave: 2 }]), at);
    expect(flow.view.visible).toBe(true);
    expect(flow.view.x).toBe(100);
    let ms = 0;
    for (; flow.playing && ms < 900; ms += 10) flow.update(frameOf(base, 10), at);
    expect(ms).toBeLessThanOrEqual(500);
    // 红武追加过一条鲸影，限频内不会再出第二条。
    expect(spirit.call(0, 0, 0, false)).toBe(false);
    flow.update(frameOf(base, 16, [{ type: "wave_started", wave: 3 }]), at);
    expect(flow.playing).toBe(false);
  });

  it("新武器已经卖掉就不播，重开清掉待播的", () => {
    const flow = new Confluence(surge, whales, new Spirit(whales));
    flow.update(frameOf({ ...base, phase: "shop" }, 16, [merged(3, 2, "boom_whale")]), at);
    flow.update(frameOf(base, 16), at);
    expect(flow.playing).toBe(false);
    flow.update(frameOf({ ...base, phase: "shop" }, 16, [merged(4, 1, "think_ray")]), at);
    flow.update(frameOf({ ...base, runId: 2 }, 16, [{ type: "run_started", runId: 2 }]), at);
    expect(flow.playing).toBe(false);
  });
});

describe("v8 分支与炮管", () => {
  it("六紫同帧 18 束不截断，移动后起点仍在世界坐标，分支更细，重开清零", () => {
    const ray = new Ray(surge, whales, new Pieces(whales, 128));
    const events = ([0, 1, 2, 3, 4, 5] as const).map((slot): GameEvent => ({
      type: "weapon_fired",
      slot,
      weaponId: "think_ray",
      tier: 3,
      x: 600,
      y: 380,
      targetX: 900,
      targetY: 380,
      volley: {
        slot,
        volleyId: slot + 1,
        tick: 1,
        weaponId: "think_ray",
        tier: 3,
        targetId: 7,
        shots: [
          { kind: "ray", shotIndex: 0, x: 600, y: 380, targetX: 900, targetY: 380, vx: 0, vy: 0 },
          { kind: "ray", shotIndex: 1, x: 900, y: 380, targetX: 900, targetY: 450, vx: 0, vy: 0 },
          { kind: "ray", shotIndex: 2, x: 900, y: 380, targetX: 970, targetY: 380, vx: 0, vy: 0 },
        ],
      },
    }));
    ray.update(frameOf({}, 16, events), { x: 610, y: 335 }, 600, 380);
    ray.update(frameOf({}, 40), { x: 680, y: 335 }, 670, 380);
    expect(ray.active).toBe(18);
    const [main, side] = ray.beams.children;
    expect(main!.position).toMatchObject({ x: 600, y: 380 });
    expect(side!.position).toMatchObject({ x: 900, y: 380 });
    expect(side!.rotation).toBeCloseTo(Math.PI / 2);
    expect(side!.children[5]!.x).toBeCloseTo(70);
    expect(side!.children[5]!.scale.y).toBeLessThan(main!.children[5]!.scale.y);
    ray.update(frameOf({ runId: 2 }, 16, [...events, { type: "run_started", runId: 2 }]), { x: 600, y: 335 }, 600, 380);
    expect(ray.active).toBe(0);
  });

  it("双塔各认塔号和槽，蓝塔交替闪，橙塔三管独立朝向，部署不冒充射击", () => {
    const pods = new Pods(surge, whales, new Pieces(surge, 32), new Pieces(whales, 64));
    const turrets = [2, 4].map((tier, i) => ({
      id: 80 + i,
      slot: i,
      tier,
      x: 400 + i * 56,
      y: 300,
      prevX: 400 + i * 56,
      prevY: 300,
      aimX: 1,
      aimY: 0,
      ticksLeft: 300,
      barrelIndex: 0,
    }));
    const state = { turrets, weaponMounts: [] };
    const fire = (slot: 0 | 1, offsets: number[]): GameEvent => ({
      type: "turret_fired",
      turretId: 80 + slot,
      x: 400 + slot * 56,
      y: 300,
      volley: {
        slot,
        volleyId: slot + 1,
        turretId: 80 + slot,
        tick: 7,
        tier: slot ? 4 : 2,
        weaponId: "mini_turret",
        targetId: 8,
        shots: offsets.map((v, i) => ({
          shotIndex: i,
          kind: "projectile",
          projectileId: 201 + i,
          x: 400 + slot * 56,
          y: 300 + v,
          vx: 400,
          vy: v * 20,
        })),
      },
    });
    pods.update(frameOf(state, 16));
    const blue = pods.live.get(80)!,
      gold = pods.live.get(81)!;
    const flashes = () => blue.barrels.map((b) => b.flash.visible);
    expect(blue.barrels.filter((b) => b.tube.visible)).toHaveLength(2);
    expect(flashes()).toEqual([false, false, false]);
    pods.update(frameOf(state, 16, [fire(0, [-4]), fire(1, [0, -5, 5])]));
    expect([blue.view.x, gold.view.x]).toEqual([400, 456]);
    expect(flashes()).toEqual([true, false, false]);
    expect(gold.barrels.map((b) => b.tube.rotation)).toEqual([0, Math.atan2(-100, 400), Math.atan2(100, 400)]);
    expect(gold.barrels.every((b) => b.flash.visible)).toBe(true);
    for (let i = 0; i < 4; i++) pods.update(frameOf(state, 40));
    pods.update(frameOf(state, 16, [fire(0, [4])]));
    expect(flashes()).toEqual([false, true, false]);
    pods.update(frameOf({ ...state, runId: 2 }, 16, [fire(0, [-4]), { type: "run_started", runId: 2 }]));
    expect([...pods.live.values()].every((p) => p.barrels.every((b) => !b.flash.visible))).toBe(true);
  });
});
