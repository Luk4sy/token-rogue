import { type Container, DOMAdapter, MeshPlane, Texture } from "pixi.js";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { EnemyAction, EnemyState, GameEvent, GamePhase, GameState, RenderFrame } from "../contract/types";
import { BOSS_KILL_MS, BossFx } from "./bossFx";
import { aimHold, DEATH_MS, LEAVE_MS, RISE_MS } from "./grokRig";
import { PartAtlas } from "./partAtlas";
import { overlap, Queen } from "./queen";

const read = (name: string) => JSON.parse(readFileSync(`public/assets/${name}.json`, "utf8"));
const art = read("bosses/grok"),
  fxArt = read("boss-fx/boss-fx");
const STEP = 1000 / 60;

beforeAll(() => DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as never }));

function world({ hp = 100, fresh = false, fx = true } = {}) {
  const e = {
    id: 9, enemyId: "grok_elite", x: 900, y: 570, prevX: 900, prevY: 570, radius: 30, hp, maxHp: 100,
    action: "move", actionTicks: 60, dirX: 0, dirY: 0, dashSpeed: 0, bossIndex: 0,
  } as EnemyState;
  const boss = fx ? new BossFx(new PartAtlas(fxArt, Texture.WHITE.source)) : null;
  const queen = new Queen(new PartAtlas(art, Texture.WHITE.source), boss, null);
  const state = { runId: 1, phase: "playing" as GamePhase, enemies: [e], player: { radius: 14 } };
  const hero = { x: 500, y: 570 };
  const show = (deltaMs = STEP, events: GameEvent[] = [], alpha = 1) =>
    queen.update({ state: state as unknown as GameState, events, alpha, deltaMs } as RenderFrame, hero.x, hero.y);
  const run = (ms: number) => {
    for (let t = 0; t < ms - 1e-6; t += STEP) show();
  };
  const act = (action: EnemyAction, degrees = 180, ticks = 51) => {
    const on = action === "aim" || action === "dash";
    Object.assign(e, { action, actionTicks: ticks, dirX: on ? Math.cos((degrees * Math.PI) / 180) : 0, dirY: on ? Math.sin((degrees * Math.PI) / 180) : 0 });
  };
  /** 走一步并画一帧。 */
  const step = (dx: number, dy = 0) => {
    Object.assign(e, { prevX: e.x, prevY: e.y, x: e.x + dx, y: e.y + dy });
    show();
  };
  show(0, fresh ? [{ type: "enemy_spawned", id: 9, enemyId: "grok_elite", x: 900, y: 570 }] : []);
  return { e, queen, boss: boss!, state, hero, show, run, act, step };
}
const kill = (e: EnemyState) => ({ type: "enemy_killed", id: e.id, enemyId: e.enemyId, x: e.x, y: e.y }) as GameEvent;
const hit = { type: "enemy_hit", id: 9, enemyId: "grok_elite", x: 900, y: 570, damage: 1, crit: false } as unknown as GameEvent;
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

describe("暴走女王的零件", () => {
  it("右翼用左翼的图水平翻转", () => {
    const { rig } = world().queen;
    const { wing_l, wing_r } = rig.standing.bones;
    expect(wing_r.node.texture.frame).toEqual(wing_l.node.texture.frame);
    expect(wing_r.node.anchor.x).toBeCloseTo(wing_l.node.anchor.x);
    expect(Math.sign(wing_r.node.scale.x)).toBe(-Math.sign(wing_l.node.scale.x));
  });

  it("任何动作里斧刃都不压扁，只有斧柄变长短，两件接口对齐", () => {
    const w = world();
    const check = () => {
      const { axe } = w.queen.rig;
      expect(axe.blade.node.scale.x).toBeCloseTo(0.25);
      expect(axe.blade.node.scale.y).toBeCloseTo(0.25);
      expect(axe.shaft.node.scale.x).toBeCloseTo(0.25);
      expect(axe.shaft.node.scale.y).toBeCloseTo(0.25 * axe.at.length);
      const socket = axe.along(-55 * axe.at.length);
      expect(axe.blade.node.x * 4).toBeCloseTo(socket.x);
      expect(axe.blade.node.y * 4).toBeCloseTo(socket.y);
    };
    for (const action of ["move", "aim", "dash", "rest", "move"] as const) {
      w.act(action);
      for (let i = 0; i < 15; i++) {
        w.show();
        check();
      }
    }
    w.state.enemies = [];
    w.show(STEP, [kill(w.e)]);
    for (let i = 0; i < 30; i++) {
      w.show();
      check();
    }
  });

  it("冲锋、硬直、跪坐的斧头和图集给的姿势一致", () => {
    const w = world();
    const at = (pose: string) => art.poses[pose].find((p: unknown[]) => p[0] === "shaft") as [string, number, number, number, boolean, number?, number?];
    const same = (pose: string) => {
      const { shaft } = w.queen.rig.axe;
      const [, x, y, deg, , , tall = 1] = at(pose);
      expect(shaft.node.x).toBeCloseTo((x - 627) / 8, 0);
      expect(shaft.node.y).toBeCloseTo((y - 627) / 8, 0);
      expect(Math.cos(shaft.node.rotation - (deg * Math.PI) / 180)).toBeGreaterThan(0.999);
      expect(shaft.node.scale.y).toBeCloseTo(0.25 * tall, 2);
    };
    w.act("dash");
    w.run(100);
    same("dash");
    w.act("rest");
    w.run(300);
    same("rest");
    w.state.enemies = [];
    w.show(STEP, [kill(w.e)]);
    w.run(480);
    same("kneel");
  });

  it("瞄准时斧柄压在预警中线上，斧刃在前", () => {
    for (let a = 0; a < 360; a += 15) {
      const x = Math.cos((a * Math.PI) / 180),
        y = Math.sin((a * Math.PI) / 180);
      const hold = aimHold(x, y);
      expect(hold.x * y - hold.y * x).toBeCloseTo(0);
      expect(Math.sin((hold.angle * Math.PI) / 180)).toBeCloseTo(x);
      expect(-Math.cos((hold.angle * Math.PI) / 180)).toBeCloseTo(y);
    }
    for (const a of [0, 60, 135, 180, 250, 300]) {
      const w = world();
      w.act("aim", a);
      w.run(600);
      const { x, y } = w.queen.rig.edge;
      const dx = Math.cos((a * Math.PI) / 180),
        dy = Math.sin((a * Math.PI) / 180);
      expect(Math.abs((x - 900) * dy - (y - 570) * dx)).toBeLessThan(2);
      expect((x - 900) * dx + (y - 570) * dy).toBeGreaterThan(45);
    }
  });

  it("冲锋时斧头朝着冲的方向，背始终朝上", () => {
    for (let a = 0; a < 360; a += 45) {
      const w = world();
      w.act("dash", a);
      w.run(80);
      const { edge, crownAt } = w.queen.rig;
      const dx = Math.cos((a * Math.PI) / 180),
        dy = Math.sin((a * Math.PI) / 180);
      const front = (edge.x - 900) * dx + (edge.y - 570) * dy;
      expect(front).toBeGreaterThan(30);
      // 刃心离红条中线不远，加上半个刃宽仍在两侧 20px 以内
      expect(Math.abs((edge.x - 900) * dy - (edge.y - 570) * dx)).toBeLessThan(25);
      if (Math.abs(dx) > 0.1) expect(crownAt.y - ((crownAt.x - 900) * dy) / dx).toBeLessThan(570);
    }
  });
});

describe("暴走女王的动作", () => {
  it("出水 0.25 秒站稳，半路看见的不再出水", () => {
    const w = world({ fresh: true });
    expect(w.queen.rig.rising).toBe(true);
    w.run(RISE_MS + 1);
    expect(w.queen.rig.rising).toBe(false);
    expect(world().queen.rig.rising).toBe(false);
  });

  it("过半血当帧换上缺角王冠和缺口斧头，只崩一次", () => {
    const w = world({ hp: 51 });
    const crown = () => w.queen.rig.standing.bones.crown.node.texture;
    const whole = crown();
    w.show();
    expect(w.queen.rig.half).toBe(false);
    w.e.hp = 50;
    w.show();
    expect(w.queen.rig.half).toBe(true);
    expect(crown()).not.toBe(whole);
    expect(w.queen.rig.standing.bones.mess.node.visible).toBe(true);
    const shards = w.queen.bits.active.length;
    expect(shards).toBe(5);
    w.show();
    expect(w.queen.bits.active).toHaveLength(shards);
    for (const set of [w.queen.rig.rushing, w.queen.rig.resting]) expect(set.mess.node.visible).toBe(true);
  });

  it("连续挨打每 0.15 秒最多抖一次，动作不被打断", () => {
    const w = world();
    w.act("aim");
    let kicks = 0,
      last = 0;
    for (let i = 0; i < 60; i++) {
      w.show(STEP, [hit, hit, hit]);
      const ms = (w.queen.rig as unknown as { hurtMs: number }).hurtMs;
      if (ms > last) kicks++;
      last = ms;
    }
    expect(kicks).toBeGreaterThan(3);
    expect(kicks).toBeLessThanOrEqual(7);
    expect(w.queen.rig.mode).toBe("stand");
    expect(w.queen.rig.axe.at.angle).toBeCloseTo(270, 0);
  });

  it("60、120、180Hz 走同样远，动作相同", () => {
    const at = (hz: number) => {
      const w = world();
      for (let i = 1; i <= hz; i++) {
        w.e.x = w.e.prevX = 900 - (62 * i) / hz;
        w.show(1000 / hz);
      }
      return shape(w.queen.rig.view);
    };
    const [a, b, c] = [at(60), at(120), at(180)];
    for (const other of [b!, c!]) {
      expect(other).toHaveLength(a!.length);
      other.forEach((v, i) => expect(Math.abs(v - a![i]!)).toBeLessThan(0.6));
    }
  });

  it("暂停时一动不动，特效也停住", () => {
    const w = world({ fresh: true });
    w.run(120);
    w.state.phase = "paused";
    const before = [w.queen.view, w.boss.low.view, w.boss.near.view].map(shape);
    for (let i = 0; i < 20; i++) w.show(40);
    expect([w.queen.view, w.boss.low.view, w.boss.near.view].map(shape)).toEqual(before);
  });

  it("战败跪下，1 秒内连人带碎片全部消失；波末撤走只变淡", () => {
    const w = world();
    w.state.enemies = [];
    w.show(0, [kill(w.e)]);
    expect(w.queen.rig.mode).toBe("kneel");
    expect(w.boss.top.active.length).toBeGreaterThan(8);
    w.run(DEATH_MS + STEP);
    expect(w.queen.view.visible).toBe(false);
    w.run(BOSS_KILL_MS - DEATH_MS);
    for (const p of [w.boss.low, w.boss.near, w.boss.top, w.queen.bits]) expect(p.active).toHaveLength(0);

    const gone = world();
    gone.state.enemies = [];
    gone.show();
    expect(gone.queen.rig.dying).toBe(-1);
    expect(gone.boss.top.active).toHaveLength(0);
    expect(gone.queen.view.visible).toBe(true);
    gone.run(LEAVE_MS + STEP);
    expect(gone.queen.view.visible).toBe(false);
  });

  it("重开当场清空，打多少轮对象数都不变", () => {
    const w = world({ fresh: true });
    const roots = [w.queen.view, w.queen.bits.view, w.boss.low.view, w.boss.near.view, w.boss.top.view];
    const total = () => roots.reduce((n, r) => n + count(r), 0);
    const before = total();
    for (let round = 0; round < 8; round++) {
      for (const action of ["move", "aim", "dash", "rest"] as const) {
        w.act(action);
        for (let i = 0; i < 20; i++) w.step(action === "dash" ? -10 : 0);
      }
      w.state.enemies = [];
      w.show(STEP, [kill(w.e)]);
      w.state.runId++;
      w.show(0, [{ type: "run_started", runId: w.state.runId }]);
      expect(w.queen.view.visible || w.queen.ring.visible).toBe(false);
      for (const p of [w.boss.low, w.boss.near, w.boss.top, w.queen.bits]) expect(p.active).toHaveLength(0);
      w.state.enemies = [w.e];
      w.show();
      expect(w.queen.view.visible).toBe(true);
    }
    expect(total()).toBe(before);
  });

  it("公用特效缺图时人照画，不报错", () => {
    const w = world({ fx: false, fresh: true });
    for (const action of ["aim", "dash", "rest", "move"] as const) {
      w.act(action);
      for (let i = 0; i < 20; i++) w.step(action === "dash" ? -10 : 0);
    }
    w.state.enemies = [];
    w.show(STEP, [kill(w.e)]);
    expect(w.queen.view.visible).toBe(true);
  });
});

describe("冲锋和出场的特效", () => {
  it("出场白沫 0.5 秒内收完", () => {
    const w = world({ fresh: true });
    expect(w.boss.low.active.length + w.boss.near.active.length).toBe(3);
    w.run(500);
    expect(w.boss.low.active.length + w.boss.near.active.length).toBe(0);
  });

  it("水墙在路径两侧成对出现，不进判定圈，外沿不超出红条 20px", () => {
    for (const a of [0, 45, 90, 200, 300]) {
      const w = world();
      w.act("dash", a, 25);
      w.show();
      const dx = Math.cos((a * Math.PI) / 180),
        dy = Math.sin((a * Math.PI) / 180);
      const add = vi.spyOn(w.boss, "wall");
      for (let i = 0; i < 24; i++) {
        w.step(dx * 10, dy * 10);
        for (const p of w.boss.near.active) {
          if (!p.sprite.visible) continue;
          const side = Math.abs((p.sprite.x - 900) * dy - (p.sprite.y - 570) * dx);
          expect(side).toBeGreaterThan(25);
          expect(side + 18).toBeLessThan(50);
          const behind = (w.e.x - p.sprite.x) * dx + (w.e.y - p.sprite.y) * dy;
          expect(behind).toBeGreaterThan(50);
        }
      }
      expect(add).toHaveBeenCalledTimes(3);
    }
  });

  it("冲完砸地震一下，裂纹落在斧刃下面", () => {
    const w = world();
    w.act("dash");
    for (let i = 0; i < 25; i++) w.step(-10);
    w.act("rest");
    w.step(0);
    expect(w.queen.slammed).toBe(true);
    const crack = w.boss.low.active[0]!;
    expect(Math.hypot(crack.x - w.queen.rig.edge.x, crack.y - w.queen.rig.edge.y)).toBeLessThan(14);
    w.step(0);
    expect(w.queen.slammed).toBe(false);
  });
});

describe("判定圈", () => {
  it("离得远不显示，贴近或身体图叠到时亮起，冲锋时一直亮", () => {
    const w = world();
    w.run(200);
    expect(w.queen.ring.visible).toBe(false);
    w.hero.x = 900 - 30 - 14 - 41;
    w.hero.y = 570;
    w.run(100);
    expect(w.queen.lit).toBe(1);
    w.hero.x = 500;
    w.run(240);
    expect(w.queen.lit).toBeGreaterThan(0);
    w.run(40);
    expect(w.queen.ring.visible).toBe(false);
    // 主角在头顶后面，两个圈隔着 80px，身体图却叠在一起
    Object.assign(w.hero, { x: 900, y: 570 - 124 });
    w.run(100);
    expect(w.queen.lit).toBe(1);
    Object.assign(w.hero, { x: 500, y: 570 });
    w.run(300);
    w.act("dash");
    w.run(100);
    expect(w.queen.lit).toBe(1);
    expect(w.queen.ring.position).toMatchObject({ x: 900, y: 570 });
  });

  it("只按画面外框相交判断叠没叠到", () => {
    expect(overlap([-10, -10, 10, 10], 0, 0, [-10, -10, 10, 10], 19, 0)).toBe(true);
    expect(overlap([-10, -10, 10, 10], 0, 0, [-10, -10, 10, 10], 21, 0)).toBe(false);
  });
});

it("狂暴独立于半血，折返后举斧重砸，落地只触发一次砸地反馈", () => {
  const { e, queen, boss, show, run, act } = world({ hp: 55 });
  e.grokEnraged = true;
  e.bossSkill = "grok_dash2";
  act("aim", 180, 39);
  run(300);
  expect(queen.rage.getLocalBounds().width).toBeGreaterThan(0);
  expect(queen.rig.half).toBe(false);
  act("dash");
  show();
  e.bossSkill = "grok_slam";
  act("aim", 180, 48);
  run(200);
  expect(queen.rig.edge.y).toBeLessThan(e.y - 80);
  const slam = vi.spyOn(boss, "slam");
  e.bossSkill = null;
  act("rest");
  show(STEP, [{ type: "boss_skill_triggered", skill: "grok_slam", enemyId: "grok_elite",
    ownerId: e.id, x: e.x, y: e.y, count: 8, radius: 135 }]);
  expect(queen.slammed).toBe(true);
  show();
  expect(queen.slammed).toBe(false);
  expect(slam).toHaveBeenCalledTimes(1);
});
