import { type Container, DOMAdapter, MeshPlane, Texture } from "pixi.js";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { EnemyState, GameEvent, GameState, RenderFrame } from "../contract/types";
import { MobAtlas, type MobId } from "./mobAtlas";
import { KILL_MS, MAX_PIECES, WATERLINE } from "./mobFx";
import { Bug, type Mob, Mobs, paddle, RISE_MS, Slime, Turret } from "./mobs";

const data = JSON.parse(readFileSync("public/assets/mobs/mobs.json", "utf8"));
const RADIUS: Record<MobId, number> = { popup_bug: 15, fat_slime: 24, ad_turret: 18 };
const SPEED: Record<MobId, number> = { popup_bug: 96, fat_slime: 64, ad_turret: 46 };
const KINDS = ["popup_bug", "fat_slime", "ad_turret"] as const;

beforeAll(() => DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as never }));

const enemy = (id: number, enemyId: MobId, x = 300, y = 300) =>
  ({ id, enemyId, x, y, prevX: x, prevY: y, radius: RADIUS[enemyId], action: "move", shotCooldownTicks: 60 }) as unknown as EnemyState;
const killed = (e: EnemyState) => ({ type: "enemy_killed", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y }) as GameEvent;
const hit = (e: EnemyState) =>
  ({ type: "enemy_hit", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y, damage: 1, crit: false }) as unknown as GameEvent;

function world(enemies: EnemyState[]) {
  const mobs = new Mobs(new MobAtlas(data, Texture.WHITE.source));
  const state = { runId: 1, phase: "playing", enemies, projectiles: [] };
  const show = (deltaMs: number, events: GameEvent[] = [], alpha = 1, player = [900, 300]) =>
    mobs.update({ state: state as unknown as GameState, events, alpha, deltaMs } as RenderFrame, player[0]!, player[1]!);
  return { mobs, state, show };
}
const shape = (root: Container) => {
  const out: unknown[] = [];
  const walk = (n: Container) => {
    if (!n.visible) return;
    out.push(n.x, n.y, n.rotation, n.scale.x, n.scale.y);
    if (n instanceof MeshPlane) out.push(...n.geometry.positions);
    n.children.forEach(walk);
  };
  walk(root);
  return JSON.stringify(out);
};
/** 引擎固定 60 步，画面按 hz 刷新并插值。 */
function walk(kind: MobId, hz: number, seconds: number, each?: (mob: Mob) => void) {
  const e = enemy(5, kind);
  const { mobs, show } = world([e]);
  let done = 0;
  for (let i = 0; i <= seconds * hz; i++) {
    const at = (i * 60) / hz;
    while (done < Math.floor(at + 1e-6)) {
      e.prevX = e.x;
      e.x += SPEED[kind] / 60;
      done++;
    }
    show(i ? 1000 / hz : 0, [], Math.max(0, at - done));
    each?.(mobs.live.get(5)!);
  }
  return mobs.live.get(5)!;
}

describe("杂兵移动", () => {
  it("划水一圈首尾相接", () => {
    for (let i = 0; i < 500; i++) expect(Math.abs(paddle((i + 1) / 500).away - paddle(i / 500).away)).toBeLessThan(0.02);
  });

  it.each(KINDS)("%s 在 60、120、180Hz 下步子和朝向一致，每次刷新都是新姿势", (kind) => {
    const ends = [60, 120, 180].map((hz) => {
      let last = "",
        same = 0;
      const mob = walk(kind, hz, 1.5, (m) => {
        const now = shape(m.view);
        if (now === last) same++;
        last = now;
      });
      expect(same).toBe(0);
      return mob;
    });
    for (const m of ends.slice(1)) {
      expect(Math.abs(m.gait - ends[0]!.gait)).toBeLessThan(0.05);
      expect(Math.abs(m.dirX - ends[0]!.dirX)).toBeLessThan(0.03);
      expect(m.clock).toBeCloseTo(ends[0]!.clock, 3);
    }
  });

  it("同时出场的虫相位各不相同", () => {
    const { mobs, show } = world(Array.from({ length: 30 }, (_, i) => enemy(i + 1, "popup_bug", 100 + i * 30)));
    show(16);
    const phases = [...mobs.live.values()].map((m) => m.gait - Math.floor(m.gait)).sort((a, b) => a - b);
    for (let i = 1; i < phases.length; i++) expect(phases[i]! - phases[i - 1]!).toBeGreaterThan(0.01);
  });

  it("史莱姆怎么变形底边都贴地", () => {
    const e = enemy(1, "fat_slime");
    const { mobs, show } = world([e]);
    for (let i = 0; i < 120; i++) {
      e.prevX = e.x;
      e.x += 1;
      show(1000 / 60, i % 25 === 0 ? [hit(e)] : [], 1, i > 60 ? [e.x + 50, 300] : [900, 300]);
      const mesh = Object.values((mobs.live.get(1) as Slime).faces).find((m) => m.visible)!;
      const bottom = mesh.geometry.positions.slice(-18).filter((_, k) => k % 2);
      for (const y of bottom) expect(y).toBeCloseTo(WATERLINE.fat_slime, 4);
    }
  });
});

describe("杂兵反应", () => {
  it("80 像素内换近身表情，走远后换回", () => {
    const e = enemy(1, "popup_bug");
    const { mobs, show } = world([e]);
    show(16, [], 1, [381, 300]);
    expect(mobs.live.get(1)!.near).toBe(false);
    show(16, [], 1, [379, 300]);
    expect(mobs.live.get(1)!.near).toBe(true);
    show(16, [], 1, [395, 300]);
    expect(mobs.live.get(1)!.near).toBe(false);
  });

  it.each(KINDS)("%s 受击时画面有反应，但整体位置仍是引擎的位置", (kind) => {
    const a = enemy(1, kind),
      { mobs, show } = world([a]),
      calm = world([enemy(1, kind)]);
    for (let i = 0; i < 60; i++) {
      show(16);
      calm.show(16);
    };
    show(16, [hit(a)]);
    calm.show(16);
    expect(shape(mobs.view)).not.toBe(shape(calm.mobs.view));
    for (let i = 0; i < 30; i++) {
      show(16);
      expect([mobs.live.get(1)!.view.x, mobs.live.get(1)!.view.y]).toEqual([300, 300]);
    }
  });

  it("出水从水下升起，按时站稳", () => {
    const { mobs, show } = world([enemy(1, "popup_bug")]);
    show(0);
    expect(mobs.live.get(1)!.view.y).toBeGreaterThan(300 + 25);
    for (let t = 0; t < RISE_MS; t += 10) show(10);
    show(10);
    expect(mobs.live.get(1)!.view.y).toBe(300);
  });

  it("炮台冷却剩 18 步才亮口，出手后坐再弹回，朝向等于红球方向", () => {
    const e = enemy(1, "ad_turret");
    const { mobs, state, show } = world([e]);
    for (let i = 0; i < 40; i++) show(1000 / 60);
    const t = mobs.live.get(1) as Turret;
    const lit = () => t.horn.texture.frame.y === data.parts.horn_lit.top;
    e.shotCooldownTicks = 19;
    show(1000 / 60);
    expect(lit()).toBe(false);
    for (let c = 18; c > 0; c--) {
      e.shotCooldownTicks = c;
      show(1000 / 60);
      expect(lit()).toBe(true);
    }
    e.shotCooldownTicks = 120;
    const angle = 0.4;
    state.projectiles = [
      { faction: "enemy", kind: "enemy_orb", x: 300, y: 300, vx: 200 * Math.cos(angle), vy: 200 * Math.sin(angle) },
    ] as never;
    show(1000 / 60, [{ type: "enemy_fired", id: 1, enemyId: "ad_turret", x: 300, y: 300 }]);
    expect(t.aim).toBeCloseTo(angle, 6);
    const back: number[] = [];
    for (let i = 0; i < 30; i++) {
      back.push(t.recoil.value);
      show(1000 / 60);
    }
    expect(Math.max(...back)).toBeGreaterThan(0.6);
    expect(Math.min(...back)).toBeLessThan(0);
    expect(Math.abs(back.at(-1)!)).toBeLessThan(0.1);
  });

  it("暂停时一动不动", () => {
    const { mobs, state, show } = world(KINDS.map((k, i) => enemy(i + 1, k)));
    for (let i = 0; i < 20; i++) show(16);
    const before = shape(mobs.view);
    state.phase = "paused";
    for (let i = 0; i < 10; i++) show(16);
    expect(shape(mobs.view)).toBe(before);
  });
});

describe("杂兵离场", () => {
  it("60 只怪反复重开 30 次，对象数量不增长", () => {
    const { mobs, state, show } = world([]);
    const sizes = new Set<number>();
    for (let run = 1; run <= 30; run++) {
      state.runId = run;
      state.enemies = Array.from({ length: 60 }, (_, i) => enemy(run * 100 + i, KINDS[i % 3]!, 100 + i * 15));
      show(16, [{ type: "run_started", runId: run } as GameEvent]);
      show(16, state.enemies.slice(0, 10).map(killed));
      sizes.add(mobs.size);
      state.enemies = [];
      show(16);
    }
    expect([...sizes]).toEqual([60]);
    expect(mobs.fx.view.children).toHaveLength(MAX_PIECES);
  });

  it.each(["playing", "wave_sweep"])("%s 无击杀离场，只有清波才淡出", (phase) => {
    const { mobs, state, show } = world([enemy(1, "popup_bug")]);
    show(16);
    state.enemies = [];
    state.phase = phase;
    show(16);
    expect(mobs.view.children[0]!.visible).toBe(phase === "wave_sweep");
    expect(mobs.live.size).toBe(0);
    expect(mobs.fx.active.some((p) => p.sprite.texture.frame.y === data.parts.burst.top)).toBe(false);
    for (let i = 0; i < 40; i++) show(16);
    expect(mobs.size).toBe(1);
  });
});

describe("击杀与开火特效", () => {
  const named = (mobs: Mobs, test: RegExp) =>
    mobs.fx.active.filter((p) =>
      Object.entries(data.parts as Record<string, { left: number; top: number }>).some(
        ([name, r]) => test.test(name) && r.left === p.sprite.texture.frame.x && r.top === p.sprite.texture.frame.y,
      ),
    ).length;

  it.each([
    ["popup_bug", 6],
    ["fat_slime", 2],
    ["ad_turret", 2],
  ] as const)("%s 碎成 %i 块弹窗碎片，0.35 秒内消失", (kind, shards) => {
    const e = enemy(1, kind);
    const { mobs, state, show } = world([e]);
    for (let i = 0; i < 60; i++) show(16);
    state.enemies = [];
    show(0, [killed(e)]);
    expect(named(mobs, /^shard/)).toBe(shards);
    expect(named(mobs, /^burst$/)).toBe(1);
    expect(mobs.live.size).toBe(0);
    for (let t = 0; t < KILL_MS; t += 10) show(10);
    expect(mobs.fx.active).toHaveLength(0);
  });

  it("碎片轨迹与刷新率无关", () => {
    const spots = [60, 120, 180].map((hz) => {
      const e = enemy(3, "popup_bug");
      const { mobs, state, show } = world([e]);
      state.enemies = [];
      show(0, [killed(e)]);
      for (let i = 0; i < hz / 5; i++) show(1000 / hz);
      return mobs.fx.active.map((p) => [p.sprite.x, p.sprite.y]).flat();
    });
    for (const list of spots.slice(1)) list.forEach((v, i) => expect(v).toBeCloseTo(spots[0]![i]!, 3));
  });

  it("重开后没有残留碎片", () => {
    const e = enemy(1, "ad_turret");
    const { mobs, state, show } = world([e]);
    show(16, [killed(e)]);
    state.runId = 2;
    state.enemies = [];
    show(16);
    expect(mobs.fx.active).toHaveLength(0);
  });

  it("虫有六条腿，炮台有三条腿", () => {
    const atlas = new MobAtlas(data, Texture.WHITE.source);
    expect(new Bug(atlas).legs).toHaveLength(6);
    expect(new Turret(atlas).legs).toHaveLength(3);
  });
});
