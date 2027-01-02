import { type Container, DOMAdapter, Texture } from "pixi.js";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { GameEvent, GameState, ProjectileState, RenderFrame } from "../contract/types";
import { bodyEdge, Launch } from "./launch";
import { PartAtlas } from "./partAtlas";
import { Ball, Dart, Shots } from "./shots";
import { MAX_WATER, WaterFx } from "./waterFx";

// 滤镜只为查显卡精度建一次画布，单测不画图。
beforeAll(() => DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as never }));

const data = JSON.parse(readFileSync("public/assets/whales/whales.json", "utf8"));
const atlas = new PartAtlas(data, Texture.WHITE.source);

export const flying = (id: number, vx: number, vy: number, o: Partial<ProjectileState> = {}) =>
  ({ id, kind: "whale", faction: "player", x: 600, y: 380, prevX: 600, prevY: 380, vx, vy, radius: 10, tier: 1, returning: false, ...o }) as ProjectileState;

function world(projectiles: ProjectileState[]) {
  const shots = new Shots(atlas, { whale: (a) => new Dart(a), boomerang: (a) => new Ball(a) });
  const fx = new WaterFx(atlas, shots);
  const state = { runId: 1, phase: "playing", projectiles, enemies: [] as unknown[] };
  const show = (deltaMs: number, events: GameEvent[] = [], alpha = 1) => {
    const frame = { state: state as unknown as GameState, events, alpha, deltaMs } as RenderFrame;
    shots.update(frame, 600, 380);
    fx.play(frame, 600, 380);
  };
  return { shots, fx, state, show };
}
const shape = (root: Container) => {
  const out: number[] = [];
  const walk = (n: Container) => {
    if (!n.visible) return;
    out.push(n.x, n.y, n.rotation, n.scale.x, n.scale.y);
    n.children.forEach(walk);
  };
  walk(root);
  return JSON.stringify(out);
};
/** 引擎固定 60 步，画面按 hz 刷新并插值。 */
function fly(hz: number, seconds: number, angle: number, each: (at: { x: number; y: number }, real: number) => void) {
  const p = flying(7, Math.cos(angle) * 430, Math.sin(angle) * 430);
  const { shots, show } = world([p]);
  let done = 0;
  for (let i = 0; i <= seconds * hz; i++) {
    const at = (i * 60) / hz;
    while (done < Math.floor(at + 1e-6)) {
      [p.prevX, p.prevY] = [p.x, p.y];
      p.x += p.vx / 60;
      p.y += p.vy / 60;
      done++;
    }
    const alpha = Math.max(0, at - done);
    show(i ? 1000 / hz : 0, [], alpha);
    const x = p.prevX + (p.x - p.prevX) * alpha,
      y = p.prevY + (p.y - p.prevY) * alpha;
    each(shots.live.get(7)!.view, Math.hypot(x - 600, y - 380));
  }
  return shots.live.get(7)!;
}

describe("弹丸出手", () => {
  it.each([0, 45, 90, 135, 180, 225, 270, 315])("朝 %i° 出手始终在身体外，不倒退，追上后和真实位置重合", (deg) => {
    const angle = (deg * Math.PI) / 180,
      edge = bodyEdge(angle);
    for (const hz of [60, 120, 180]) {
      let last = 0,
        joined = 0,
        frame = 0;
      fly(hz, 0.4, angle, (at, real) => {
        const shown = Math.hypot(at.x - 600, at.y - 380);
        expect(shown).toBeGreaterThan(edge * 0.88 - 0.1);
        expect(shown).toBeGreaterThan(last - 1e-6);
        last = shown;
        if (!joined && Math.abs(shown - real) < 0.5) joined = (frame * 1000) / hz;
        if (joined) expect(shown).toBeCloseTo(real, 0);
        frame++;
      });
      expect(joined).toBeGreaterThan(0);
      expect(joined).toBeLessThan(185);
    }
  });

  it("漏掉开头、已经飞出去的弹丸直接画在真实位置", () => {
    const launch = new Launch();
    launch.begin(200, 60);
    expect(launch.offset(200, 60, 5, 16)).toBe(0);
  });
});

describe("小鲸鱼", () => {
  it("60、120、180Hz 每次刷新都是新姿势，同一时刻姿势一致", () => {
    const ends = [60, 120, 180].map((hz) => {
      const p = flying(3, 430, 0);
      const { shots, show } = world([p]);
      let last = "";
      for (let i = 0; i <= hz / 2; i++) {
        show(i ? 1000 / hz : 0);
        const now = shape(shots.live.get(3)!.view);
        expect(now).not.toBe(last);
        last = now;
      }
      return JSON.parse(last) as number[];
    });
    for (const end of ends.slice(1)) end.forEach((v, i) => expect(v).toBeCloseTo(ends[0]![i]!, 4));
  });

  it("暂停时一动不动", () => {
    const { shots, state, show } = world([flying(3, 430, 0)]);
    for (let i = 0; i < 9; i++) show(16);
    const before = shape(shots.view);
    state.phase = "paused";
    for (let i = 0; i < 5; i++) show(16);
    expect(shape(shots.view)).toBe(before);
  });

  it("反复重开，对象数量不增长，水花清空", () => {
    const { shots, fx, state, show } = world([]);
    let size = 0;
    for (let run = 1; run <= 30; run++) {
      state.runId = run;
      state.projectiles = Array.from({ length: 40 }, (_, i) => flying(run * 100 + i, 430, 0));
      show(16, [{ type: "run_started", runId: run }]);
      expect(fx.active).toHaveLength(0);
      show(16, [{ type: "weapon_fired", weaponId: "whale_gun", tier: 1, slot: 0, x: 600, y: 380, targetX: 700, targetY: 380 }]);
      expect(fx.active.length).toBeGreaterThan(0);
      size ||= shots.size;
      expect(shots.size).toBe(size);
      expect(shots.view.children.length).toBe(40);
    }
    expect(fx.view.children.length).toBe(MAX_WATER);
  });
});

describe("同屏子弹多时友方弹丸变淡", () => {
  const crowd = (n: number) => [flying(1, 430, 0, { tier: 4 }), flying(2, 430, 0, { kind: "boomerang", tier: 4 }), ...Array.from({ length: n - 2 }, (_, i) => flying(100 + i, 1, 0, { faction: "enemy", kind: "enemy_orb" }))];
  const settle = (show: (ms: number) => void) => {
    for (let i = 0; i < 20; i++) show(16);
  };

  it("25 颗不变，超过 25 颗降到 0.72，降回来后恢复", () => {
    const { shots, state, show } = world(crowd(25));
    settle(show);
    expect(shots.opacity).toBe(1);
    state.projectiles = crowd(26);
    settle(show);
    expect(shots.opacity).toBeCloseTo(0.72, 5);
    state.projectiles = crowd(25);
    settle(show);
    expect(shots.opacity).toBe(1);
  });

  it("整只先合成再变淡，里面的零件都不透明；重开立刻恢复", () => {
    const { shots, state, show } = world(crowd(40));
    settle(show);
    const solid = (n: Container) => {
      expect(n.alpha).toBe(1);
      n.children.forEach(solid);
    };
    solid(shots.view);
    expect(shots.view.filters).toHaveLength(1);
    expect(shots.view.filters![0]!.enabled).toBe(true);
    state.runId = 2;
    state.projectiles = [];
    show(0, [{ type: "run_started", runId: 2 }]);
    expect(shots.opacity).toBe(1);
    expect(shots.view.filters![0]!.enabled).toBe(false);
  });
});

describe("回旋大肥鱼", () => {
  const spin = (hz: number) => {
    const p = flying(5, 380, 0, { kind: "boomerang", radius: 30, tier: 4 });
    const { shots, fx, show } = world([p]);
    const hit = { type: "enemy_hit", id: 1, enemyId: "popup_bug", x: 620, y: 380, damage: 1, crit: false, weaponId: "boom_whale", tier: 4 } as GameEvent;
    let rings = 0;
    for (let i = 0; i <= hz; i++) {
      if (i === hz / 2) {
        p.returning = true;
        p.vx = -460;
      }
      const strike = i === hz / 4 || i === (hz * 3) / 4;
      const before = fx.active.length;
      show(i ? 1000 / hz : 0, strike ? [hit] : []);
      if (strike) rings += Number(fx.active.length > before);
    }
    return { rings, end: JSON.parse(shape(shots.live.get(5)!.view)) as number[] };
  };
  it("去回各拍出一圈水环，60、120、180Hz 转到同一角度", () => {
    const [a, b, c] = [60, 120, 180].map(spin);
    expect(a!.rings).toBe(2);
    for (const other of [b!, c!]) other.end.forEach((v, i) => expect(Math.abs(v - a!.end[i]!)).toBeLessThan(0.12));
  });
});

describe("v8 逐弹渲染", () => {
  it("一蓝五白同帧七粒，蓝弹相同轴向、不同偏置，不因同轮合并", () => {
    const list = ([0, 1, 2, 3, 4, 5] as const).flatMap((slot) =>
      (slot === 3 ? [-6, 6] : [0]).map((dy, shotIndex) =>
        flying(slot * 2 + shotIndex, 430, 0, {
          tier: slot === 3 ? 2 : 1,
          y: 380 + dy,
          prevY: 380 + dy,
          shot: { slot, volleyId: slot + 11, shotIndex },
        }),
      ),
    );
    const { shots, show } = world(list);
    show(16);
    expect(shots.live.size).toBe(7);
    expect([shots.live.get(6)!.view.y, shots.live.get(7)!.view.y]).toEqual([374, 386]);
  });

  it("六橙三十颗同帧同点，按槽、轮、弹号找命中方向，离场只保留一帧", () => {
    const list = Array.from({ length: 30 }, (_, i) => {
      const a = i * 0.19;
      return flying(i + 1, Math.cos(a) * 430, Math.sin(a) * 430, {
        tier: 4,
        radius: 14,
        shot: { slot: Math.floor(i / 5) as 0 | 1 | 2 | 3 | 4 | 5, volleyId: 11 + Math.floor(i / 5), shotIndex: i % 5 },
      });
    });
    const { shots, state, show } = world(list);
    show(16);
    expect(shots.live.size).toBe(30);
    for (const p of list) {
      expect(shots.live.get(p.id)!.view.position).toMatchObject({ x: 600, y: 380 });
      expect(shots.impact("whale", 600, 380, p.shot)).toBeCloseTo(Math.atan2(p.vy, p.vx));
    }
    state.projectiles = [];
    show(16);
    expect(shots.impact("whale", 600, 380, list[9]!.shot)).toBeCloseTo(1.71);
    show(16);
    expect(shots.impact("whale", 600, 380, list[9]!.shot)).toBeUndefined();
  });

  it("蓝双弹按快照 ±6 平行，回旋交叉只插值真实位置，重开清理身份", () => {
    const list = [-6, 6].map((offset, i) =>
      flying(i + 1, 430, 0, {
        y: 380 + offset,
        prevY: 380 + offset,
        tier: 2,
        shot: { slot: 3, volleyId: 4, shotIndex: i },
      }),
    );
    list.push(
      flying(5, 380, 0, { kind: "boomerang", tier: 4, shot: { slot: 4, volleyId: 5, shotIndex: 0 }, prevY: 372, y: 384 }),
    );
    const { shots, show, state } = world(list);
    show(16, [], 0.5);
    expect([...shots.live.values()].map((p) => p.view.y)).toEqual([374, 386, 378]);
    list[2]!.returning = true;
    list[2]!.vx = -460;
    show(16);
    expect(shots.live.get(5)!.heading).toBeCloseTo(Math.PI);
    state.runId++;
    state.projectiles = [];
    show(16);
    expect(shots.live.size).toBe(0);
    expect(shots.impact("boomerang", 600, 380, list[2]!.shot)).toBeUndefined();
  });

  it("贴脸瞬时命中没有实体快照时按 volley 找方向，不补弹，不串到重开的同号弹", () => {
    const { shots, show } = world([]);
    const ref = { slot: 2, volleyId: 8, shotIndex: 1 } as const;
    const fire: GameEvent = {
      type: "weapon_fired",
      weaponId: "whale_gun",
      tier: 2,
      slot: 2,
      x: 600,
      y: 380,
      targetX: 600,
      targetY: 398,
      volley: {
        weaponId: "whale_gun",
        tier: 2,
        slot: 2,
        volleyId: 8,
        tick: 3,
        targetId: 7,
        shots: [606, 594].map((x, i) => ({
          kind: "projectile",
          shotIndex: i,
          projectileId: 61 + i,
          x,
          y: 380,
          vx: 0,
          vy: 430,
        })),
      },
    };
    show(16, [fire]);
    expect(shots.live.size).toBe(0);
    expect(shots.impact("whale", 600, 398, ref)).toBeCloseTo(Math.PI / 2);
    expect(shots.impact("whale", 600, 398, { ...ref, slot: 0 })).toBeUndefined();
    show(16, [fire, { type: "run_started", runId: 2 }]);
    expect(shots.impact("whale", 600, 398, ref)).toBeUndefined();
  });
});
