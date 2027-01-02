import { type Container, DOMAdapter, MeshPlane, Texture } from "pixi.js";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { EnemyAction, EnemyState, GameEvent, GamePhase, GameState, RenderFrame } from "../contract/types";
import { BOSS_KILL_MS } from "./bossFx";
import { PartAtlas } from "./partAtlas";
import { STILL, TWIN_DEATH_MS, TWIN_LEAVE_MS, TWIN_RISE_MS, TWIN_SHAPES, TwinRig } from "./twinRig";
import { FIRST_FALL, Twins } from "./twins";

const read = (name: string) => JSON.parse(readFileSync(`public/assets/${name}.json`, "utf8"));
const art = read("bosses/gemini"),
  fxArt = read("boss-fx/boss-fx");
const STEP = 1000 / 60;
const atlas = (data: unknown) => new PartAtlas(data as never, Texture.WHITE.source);

beforeAll(() => DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as never }));

const event = (type: string, e: EnemyState) => ({ type, id: e.id, enemyId: e.enemyId, x: e.x, y: e.y }) as unknown as GameEvent;

function world({ fresh = false, fx = true, gap = 400, hp = 100 } = {}) {
  const twin = (bossIndex: number, x: number) =>
    ({
      id: 9 + bossIndex, enemyId: "gemini_twin", x, y: 570, prevX: x, prevY: 570, radius: 26, hp, maxHp: 100, bossIndex,
      action: "move", actionTicks: 0, shotCooldownTicks: 200, dirX: 0, dirY: 0, dashSpeed: 0,
    }) as unknown as EnemyState;
  const gold = twin(0, 900 - gap / 2),
    pink = twin(1, 900 + gap / 2);
  const twins = new Twins(atlas(art), fx ? atlas(fxArt) : null);
  const state = { runId: 1, phase: "playing" as GamePhase, enemies: [gold, pink], player: { radius: 12 } };
  const hero = { x: 900, y: 900 };
  const show = (deltaMs = STEP, events: GameEvent[] = [], alpha = 1) =>
    twins.update({ state: state as unknown as GameState, events, alpha, deltaMs } as RenderFrame, hero.x, hero.y);
  const run = (ms: number) => {
    for (let t = 0; t < ms - 1e-6; t += STEP) show();
  };
  /** 两只互相看着对方。 */
  const act = (action: EnemyAction, degrees = 0) => {
    const x = Math.cos((degrees * Math.PI) / 180),
      y = Math.sin((degrees * Math.PI) / 180);
    const on = action === "aim" || action === "dash";
    Object.assign(gold, { action, dirX: on ? x : 0, dirY: on ? y : 0 });
    Object.assign(pink, { action, dirX: on ? -x : 0, dirY: on ? -y : 0 });
  };
  const step = (dx: number, dy = 0) => {
    for (const [e, side] of [[gold, 1], [pink, -1]] as const) Object.assign(e, { prevX: e.x, prevY: e.y, x: e.x + dx * side, y: e.y + dy * side });
    show();
  };
  const kill = (e: EnemyState) => {
    state.enemies = state.enemies.filter((v) => v !== e);
    show(0, [event("enemy_killed", e)]);
  };
  show(0, fresh ? [event("enemy_spawned", gold), event("enemy_spawned", pink)] : []);
  return { twins, gold, pink, state, hero, show, run, act, step, kill, fx: twins.fx!, a: twins.seats[0].rig, b: twins.seats[1].rig };
}
const shape = (root: Container) => {
  const out: number[] = [];
  const walk = (n: Container) => {
    if (!n.visible) return;
    out.push(n.x, n.y, n.rotation, n.scale.x, n.scale.y);
    if (n instanceof MeshPlane) out.push(...n.geometry.positions);
    n.children.forEach(walk);
  };
  walk(root);
  return out;
};
const count = (root: Container): number => 1 + root.children.reduce((n, c) => n + count(c as Container), 0);
const pools = (t: Twins) => [t.fx!.low, t.fx!.near, t.fx!.top, t.bits];

describe("双子的姿势", () => {
  for (const [index, name] of [[0, "gold"], [1, "pink"]] as const)
    for (const pose of ["stand", "glide", "fire", "aim"] as const)
      it(`${name} ${pose} 每一件都落在图集给的位置`, () => {
        const { figure } = new TwinRig(atlas(art), index);
        figure.shape = { ...TWIN_SHAPES[pose] };
        figure.look(pose === "aim" ? "focus" : null);
        for (const curl of figure.wild) curl.node.visible = false;
        figure.pose(STILL);
        const drawn = (figure.view.children as Container[]).filter((c) => c.visible);
        const want = art.poses[`${name}_${pose}`] as [string, number, number, number, boolean, number, number][];
        expect(drawn).toHaveLength(want.length);
        want.forEach(([part, x, y, deg, mirrored, wide, tall], i) => {
          const s = drawn[i]!;
          const label = `${part} ${i}`;
          expect(Math.abs(s.x - (x - 627) / 8), label).toBeLessThan(0.3);
          expect(Math.abs(s.y - (y - 627) / 8), label).toBeLessThan(0.3);
          expect(Math.cos(s.rotation - (deg * Math.PI) / 180), label).toBeGreaterThan(0.9995);
          expect(s.scale.x, label).toBeCloseTo(0.25 * wide * (mirrored ? -1 : 1), 2);
          expect(s.scale.y, label).toBeCloseTo(0.25 * tall, 2);
        });
      });

  it("颜色只看编号：紫粉有袖口星、金色没有，死一只后另一只不变", () => {
    const w = world();
    const textures = (rig: TwinRig) => rig.figure.view.children.map((c) => (c as unknown as { texture: Texture }).texture);
    const before = textures(w.b);
    expect(before.length).toBe(textures(w.a).length + 2);
    w.kill(w.gold);
    w.run(800);
    expect(w.a.view.visible).toBe(false);
    expect(textures(w.b)).toEqual(before);
    expect(w.twins.seats[1].live).toBe(w.pink);
    expect(w.b.index).toBe(1);
  });

  it("换位时脸朝前、背朝上，星刃收在身后", () => {
    for (let deg = 0; deg < 360; deg += 30) {
      const w = world();
      w.act("dash", deg);
      w.run(60);
      for (const [rig, side] of [[w.a, 1], [w.b, -1]] as const) {
        const dx = side * Math.cos((deg * Math.PI) / 180),
          dy = side * Math.sin((deg * Math.PI) / 180);
        const body = rig.leap.view.parent!;
        const world = (x: number, y: number) => {
          const c = Math.cos(body.rotation),
            s = Math.sin(body.rotation),
            px = x * body.scale.x,
            py = y * body.scale.y;
          return { x: px * c - py * s, y: px * s + py * c };
        };
        // 图朝左，前方是局部的 -x
        const front = world(-1, 0),
          back = world(0, -1);
        expect(front.x * dx + front.y * dy).toBeGreaterThan(0.95);
        if (Math.abs(dx) > 0.1) expect(back.y).toBeLessThan(0);
        for (const blade of rig.leap.blades) {
          const at = world(blade.node.x, blade.node.y);
          expect(at.x * dx + at.y * dy).toBeLessThan(-60);
        }
      }
    }
  });

  it("两只重合时换位方向为零，也不会翻倒", () => {
    const w = world({ gap: 0 });
    w.act("dash");
    for (const e of [w.gold, w.pink]) Object.assign(e, { dirX: 0, dirY: 0 });
    w.run(60);
    for (const rig of [w.a, w.b]) expect(rig.leap.view.parent!.rotation).toBe(0);
  });
});

describe("双子的动作", () => {
  it("抱着袖子出水，0.25 秒站稳并甩开", () => {
    const w = world({ fresh: true });
    expect(w.a.rising).toBe(true);
    expect(w.a.figure.shape).toEqual(TWIN_SHAPES.aim);
    w.run(TWIN_RISE_MS + 1);
    expect(w.a.rising).toBe(false);
    expect(w.a.figure.shape.dy).toBeLessThan(2);
    expect(world().a.rising).toBe(false);
  });

  it("只有倒计时进了 18 tick 且在移动时才举手，星光先空心后实心", () => {
    const w = world();
    const { glow } = w.twins.seats[0];
    const fxTextures = (w.twins as unknown as { fxArt: PartAtlas }).fxArt.textures;
    w.gold.shotCooldownTicks = 19;
    w.show();
    expect(w.a.windup).toBe(0);
    expect(glow!.visible).toBe(false);
    for (let t = 18; t > 0; t--) {
      w.gold.shotCooldownTicks = t;
      w.show();
      expect(glow!.visible).toBe(true);
      expect(glow!.texture).toBe(fxTextures[t > 9 ? "gather" : "focus"]);
      expect(glow!.alpha).toBeLessThanOrEqual(0.9);
    }
    expect(w.a.figure.shape.armL).toBeGreaterThan(125);
    expect(w.b.windup).toBe(0);
    w.gold.shotCooldownTicks = 264;
    w.show(STEP, [event("enemy_fired", w.gold)]);
    expect(glow!.visible).toBe(false);
    expect(w.fx.near.active).toHaveLength(1);
    w.run(70);
    expect(w.fx.near.active).toHaveLength(0);
    w.gold.shotCooldownTicks = 10;
    w.act("aim");
    w.show();
    expect(glow!.visible).toBe(false);
  });

  it("预备时搭档死了会愣 0.2 秒，飞扑正常做完不会愣", () => {
    const w = world();
    w.act("aim");
    w.run(300);
    w.act("move");
    w.kill(w.gold);
    expect(w.b.dazed).toBeGreaterThan(0);
    w.run(220);
    expect(w.b.dazed).toBe(0);
    const ok = world();
    for (const action of ["aim", "dash", "move"] as const) {
      ok.act(action);
      ok.run(100);
      expect(ok.a.dazed).toBe(0);
    }
  });

  it("过半血当帧换裂星刃和裂发饰，只崩一次，另一只不受影响", () => {
    const w = world();
    w.gold.hp = 50;
    w.show();
    expect([w.a.half, w.b.half]).toEqual([true, false]);
    expect(w.twins.bits.active).toHaveLength(3);
    w.show();
    expect(w.twins.bits.active).toHaveLength(3);
    expect(w.a.leap.pin.node.visible).toBe(true);
    expect(w.a.figure.wild.every((c) => c.node.visible)).toBe(true);
  });

  it("连续挨打每 0.15 秒最多抖一次", () => {
    const w = world();
    let kicks = 0,
      last = 0;
    for (let i = 0; i < 60; i++) {
      w.show(STEP, [event("enemy_hit", w.gold), event("enemy_hit", w.gold)]);
      const ms = (w.a as unknown as { hurtMs: number }).hurtMs;
      if (ms > last) kicks++;
      last = ms;
    }
    expect(kicks).toBeGreaterThan(3);
    expect(kicks).toBeLessThanOrEqual(7);
    expect(w.b.jolt.value).toBe(0);
  });

  it("60、120、180Hz 飘同样远，动作相同", () => {
    const at = (hz: number) => {
      const w = world();
      for (let i = 1; i <= hz; i++) {
        w.gold.x = w.gold.prevX = 700 + (78 * i) / hz;
        w.show(1000 / hz);
      }
      return shape(w.a.view);
    };
    const [a, b, c] = [at(60), at(120), at(180)];
    for (const other of [b!, c!]) other.forEach((v, i) => expect(Math.abs(v - a![i]!)).toBeLessThan(0.6));
  });

  it("暂停时一动不动", () => {
    const w = world({ fresh: true });
    w.run(120);
    w.state.phase = "paused";
    const all = () => [w.twins.view, w.fx.low.view, w.fx.near.view].map(shape);
    const before = all();
    for (let i = 0; i < 20; i++) w.show(40);
    expect(all()).toEqual(before);
  });
});

describe("双子的特效", () => {
  it("换位水痕各用自己的颜色，不伸出长条，0.3 秒内消失", () => {
    for (const deg of [0, 50, 90, 180, 250]) {
      const w = world({ gap: 0 });
      const c = Math.cos((deg * Math.PI) / 180),
        s = Math.sin((deg * Math.PI) / 180);
      // 金从起点冲到终点，紫反过来
      Object.assign(w.gold, { x: 900 - 200 * c, y: 570 - 200 * s, prevX: 900 - 200 * c, prevY: 570 - 200 * s });
      Object.assign(w.pink, { x: 900 + 200 * c, y: 570 + 200 * s, prevX: 900 + 200 * c, prevY: 570 + 200 * s });
      w.show();
      const wake = vi.spyOn(w.fx, "wake");
      w.act("dash", deg);
      for (let i = 0; i < 21; i++) w.step((c * 400) / 21, (s * 400) / 21);
      expect(new Set(wake.mock.calls.map((v) => v[4]))).toEqual(new Set([0, 1]));
      expect(wake.mock.calls.length).toBeGreaterThanOrEqual(10);
      for (const [x, y] of wake.mock.calls) {
        const along = (x - 900) * c + (y - 570) * s;
        expect(Math.abs(along) + 41.5).toBeLessThanOrEqual(200 + 26);
        expect(Math.abs((x - 900) * s - (y - 570) * c)).toBeLessThan(0.01);
      }
      w.act("move");
      w.run(300);
      expect(w.fx.low.active).toHaveLength(0);
    }
  });

  it("最远的换位也放得下整条水痕，不会顶掉前面的", () => {
    const w = world({ gap: 1200 });
    w.act("dash");
    const wake = vi.spyOn(w.fx, "wake");
    for (let i = 0; i < 21; i++) w.step(1200 / 21);
    expect(wake.mock.calls.length * 2).toBeLessThanOrEqual(96);
  });

  it("先倒的一只约六成规模，后倒的用整套，1 秒内全部散完", () => {
    const w = world();
    const burst = vi.spyOn(w.fx, "burst");
    w.kill(w.pink);
    expect(burst.mock.lastCall![2]).toBe(FIRST_FALL);
    expect(w.b.mode).toBe("kneel");
    w.run(TWIN_DEATH_MS + STEP);
    expect(w.b.view.visible).toBe(false);
    expect(w.a.view.visible).toBe(true);
    w.kill(w.gold);
    expect(burst.mock.lastCall![2]).toBe(1);
    w.run(BOSS_KILL_MS + STEP);
    for (const p of pools(w.twins)) expect(p.active).toHaveLength(0);
    expect(w.a.view.visible).toBe(false);
  });

  it("波末撤走只原地变淡，不播击杀", () => {
    const w = world();
    w.state.enemies = [];
    w.show();
    expect(w.fx.top.active).toHaveLength(0);
    expect(w.a.view.visible && w.b.view.visible).toBe(true);
    w.run(TWIN_LEAVE_MS + STEP);
    expect(w.a.view.visible || w.b.view.visible).toBe(false);
  });

  it("重开当场清空，打多少轮对象数都不变", () => {
    const w = world({ fresh: true });
    const { twins } = w;
    const roots = [twins.view, twins.rings, twins.glows, ...pools(twins).map((p) => p.view)];
    const total = () => roots.reduce((n, r) => n + count(r), 0);
    const before = total();
    for (let round = 0; round < 8; round++) {
      for (const action of ["move", "aim", "dash", "move"] as const) {
        w.act(action);
        for (let i = 0; i < 20; i++) w.step(action === "dash" ? 15 : 0);
      }
      w.kill(w.gold);
      w.state.runId++;
      w.show(0, [{ type: "run_started", runId: w.state.runId }]);
      expect(w.a.view.visible).toBe(false);
      for (const p of pools(twins)) expect(p.active).toHaveLength(0);
      w.state.enemies = [w.gold, w.pink];
      w.show();
      expect(w.a.view.visible && w.b.view.visible).toBe(true);
      // 新的一局重新从六成算起
      const burst = vi.spyOn(w.fx, "burst");
      w.kill(w.pink);
      expect(burst.mock.lastCall![2]).toBe(FIRST_FALL);
      w.state.runId++;
      w.state.enemies = [w.gold, w.pink];
      w.show(0, [{ type: "run_started", runId: w.state.runId }]);
    }
    expect(total()).toBe(before);
  });

  it("公用特效缺图时人照画，不报错", () => {
    const w = world({ fx: false, fresh: true });
    for (const action of ["aim", "dash", "move"] as const) {
      w.act(action);
      for (let i = 0; i < 20; i++) w.step(action === "dash" ? 15 : 0);
    }
    w.gold.shotCooldownTicks = 5;
    w.show(STEP, [event("enemy_fired", w.pink)]);
    w.kill(w.gold);
    expect(w.a.view.visible).toBe(true);
  });
});

describe("两只叠在一起", () => {
  it("完全重合时图左右错开、判定圈不动，分开后和换位时不错", () => {
    const w = world({ gap: 0 });
    w.hero.y = 620;
    w.run(600);
    expect(w.b.view.x - w.a.view.x).toBeGreaterThan(20);
    expect(w.twins.rings.children.map((r) => r.x)).toEqual([900, 900]);
    w.act("dash");
    w.show();
    w.show();
    expect([w.a.view.x, w.b.view.x]).toEqual([900, 900]);
    const far = world({ gap: 100 });
    far.run(300);
    expect(far.a.view.x).toBe(850);
  });

  it("站得低的在前，高低差很小时不来回换", () => {
    const w = world({ gap: 30 });
    const front = () => w.twins.view.children[1];
    w.gold.y = w.gold.prevY = 590;
    w.show();
    expect(front()).toBe(w.a.view);
    w.gold.y = w.gold.prevY = 566;
    w.show();
    expect(front()).toBe(w.a.view);
    w.gold.y = w.gold.prevY = 550;
    w.show();
    expect(front()).toBe(w.b.view);
  });

  it("判定圈各自独立亮，换位时一直亮", () => {
    const w = world();
    w.hero.x = 700 + 26 + 12 + 39;
    w.hero.y = 570;
    w.run(100);
    expect(w.twins.seats.map((s) => s.lit)).toEqual([1, 0]);
    w.hero.y = 1000;
    w.run(300);
    expect(w.twins.seats.map((s) => s.ring.visible)).toEqual([false, false]);
    w.act("dash");
    w.run(100);
    expect(w.twins.seats.map((s) => s.lit)).toEqual([1, 1]);
  });
});

it("仅凭快照恢复聚能、成神与半血歇菜，暂停冻结，重开清除切态脉冲", () => {
  const { gold, pink, state, show, a, b, twins } = world({ hp: 50 });
  const phase = twins.seats[0].phase.view;
  gold.phaseCharging = true;
  show();
  expect(phase.visible).toBe(true);
  gold.phaseCharging = false;
  gold.bossPhase = "god";
  pink.invulnerable = true;
  show();
  expect(phase.getLocalBounds().width).toBeGreaterThan(150);
  expect(twins.seats[1].phase.view.visible).toBe(true);
  expect(a.half).toBe(true);
  gold.bossPhase = "burnout";
  gold.shotCooldownTicks = 5;
  pink.invulnerable = false;
  pink.damageTakenMul = 1.5;
  show(0);
  expect(a.windup).toBe(0);
  expect(a.half && a.figure.tired && b.figure.tired).toBe(true);
  expect(a.figure.blades[0]!.node.alpha).toBeLessThan(1);
  expect(phase.getLocalBounds().maxY).toBeLessThan(-60);
  gold.bossPhase = "normal";
  show(0, [{ type: "boss_phase_changed", enemyId: "gemini_twin", from: "burnout", to: "normal",
    durationSec: 3, damageTakenMul: 1 }]);
  const width = phase.getLocalBounds().width;
  expect(width).toBeGreaterThan(0);
  state.phase = "paused";
  show(50);
  expect(phase.getLocalBounds().width).toBe(width);
  state.runId++;
  state.phase = "playing";
  show();
  expect(phase.visible).toBe(false);
  expect(a.figure.blades[0]!.node.alpha).toBe(1);
});

it("成神期金扇与紫环按两只存活区分，单只回退扇形，歇菜不再预射", () => {
  const { twins, gold, pink, show, kill } = world();
  const fan = vi.spyOn(twins.seats[0].phase, "volley");
  const ring = vi.spyOn(twins.seats[1].phase, "volley");
  gold.bossPhase = pink.bossPhase = "god";
  gold.shotCooldownTicks = pink.shotCooldownTicks = 6;
  pink.ringRotationStep = 2;
  show();
  expect(fan).toHaveBeenCalledWith(gold, true, expect.any(Number), false);
  expect(ring).toHaveBeenCalledWith(pink, true, expect.any(Number), false);
  kill(gold);
  expect(ring).toHaveBeenLastCalledWith(pink, false, expect.any(Number), false);
  pink.bossPhase = "burnout";
  ring.mockClear();
  show();
  expect(ring).not.toHaveBeenCalled();
});
