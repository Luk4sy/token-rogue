import { test, expect, vi } from "vitest";
import {
  WALKABLE,
  type WeaponId,
  type Tier,
  type EnemyState,
  type GameEvent,
  type TurretState,
} from "../contract/types";
import { gameContent } from "../data";
import { fresh, nextWave, random, type Frame } from "./state";
import { fire, shoot } from "./combat";
import { formation, mounts } from "./formation";
import { Budget, prune } from "./targeting";

const tiers = [1, 2, 3, 4] as const;
const counts = {
  whale_gun: [1, 2, 3, 5],
  boom_whale: [1, 2, 3, 4],
  think_ray: [1, 1, 1, 1],
  mini_turret: [1, 1, 2, 3],
};
const damage = {
  whale_gun: [18, 16, 18, 17],
  boom_whale: [20, 18, 21, 27],
  think_ray: [28, 48, 78, 120],
  mini_turret: [12, 21, 17, 19],
};
const periods = {
  whale_gun: [33, 29, 24, 19],
  boom_whale: [54, 48, 41, 34],
  think_ray: [49, 43, 36, 29],
  mini_turret: [28, 24, 19, 15],
};
const ids = Object.keys(counts) as WeaponId[];
const gun: WeaponId = "whale_gun";
function fixture(id: WeaponId, levels: readonly Tier[] = [1], boost = true) {
  const c = structuredClone(gameContent);
  c.hero.startingWeapons = levels.map((tier) => ({ weaponId: id, tier }));
  const s = fresh(c, 1, {
    seed: 3,
    lastWave: 8,
    levelUpEnabled: true,
    shopAfterLastWave: false,
  });
  s.phase = "playing";
  const p = s.player;
  if (boost)
    Object.assign(p.stats, {
      damagePct: 56,
      attackSpeedPct: 40,
      critChance: 16,
    });
  const f: Frame = { s, c, events: [] };
  function enemy(dx: number, dy = 0, hp = 100000, radius = 15) {
    const x = p.x + dx,
      y = p.y + dy;
    const e: EnemyState = {
      id: s.nextEntityId++,
      enemyId: radius === 26 ? "grok_elite" : "popup_bug",
      x,
      y,
      prevX: x,
      prevY: y,
      radius,
      hp,
      maxHp: hp,
      bossIndex: 0,
      action: "move",
      actionTicks: 100,
      shotCooldownTicks: 1,
      dirX: 0,
      dirY: 0,
      dashSpeed: 0,
      swapCooldownTicks: 0,
    };
    s.enemies.push(e);
    return e;
  }
  function tower(tier: Tier, x = p.x, y = p.y) {
    const q: TurretState = {
      id: s.nextEntityId++,
      slot: 0,
      tier,
      x,
      y,
      prevX: x,
      prevY: y,
      radius: 14,
      aimX: 0,
      aimY: 0,
      cooldownTicks: 0,
      ticksLeft: 900,
    };
    s.turrets.push(q);
    return q;
  }
  function step(n = 1) {
    for (let i = 0; i < n; i++) {
      s.tick++;
      fire(f);
      shoot(f);
      prune(s);
    }
  }
  const volleys = () =>
    f.events.flatMap((e) =>
      (e.type === "weapon_fired" || e.type === "turret_fired") && e.volley
        ? [e.volley]
        : [],
    );
  const hits = () =>
    f.events.filter(
      (e): e is Extract<GameEvent, { type: "enemy_hit" }> =>
        e.type === "enemy_hit",
    );
  return { s, c, p, f, enemy, tower, step, volleys, hits };
}

test.each(ids)(
  "%s 四阶×两档属性×近中远×杂兵/Boss，逐粒核算普暴、去回与单轮冷却",
  (id) => {
    for (const tier of tiers)
      for (const boost of [false, true])
        for (const radius of [15, 26])
          for (const d of [60, 200, gameContent.weapons[id].range - 10]) {
            const { f, c, s, p, tower, enemy, volleys, hits } = fixture(
              id,
              id === "mini_turret" ? [] : [tier],
              boost,
            );
            const t = c.weapons[id].tiers[tier - 1]!;
            const source = id === "mini_turret" ? tower(tier) : s.weapons[0]!;
            const e = enemy(d, 0, 100000, radius);
            const before = e.hp,
              rng = { ...s.rng };
            fire(f);
            const n = counts[id][tier - 1]!;
            const expected = Array.from({ length: n }, () => {
              const crit =
                random(rng, "combat") * 100 <
                p.stats.critChance +
                  ("bonusCritChance" in t ? t.bonusCritChance : 0);
              return {
                damage: Math.round(
                  damage[id][tier - 1]! * (boost ? 1.56 : 1) * (crit ? 1.7 : 1),
                ),
                crit,
              };
            });
            expect(s.rng).toEqual(rng);
            const volley = volleys()[0]!;
            expect(volley.targetId).toBe(e.id);
            expect(volley.shots).toHaveLength(n);
            for (const shot of volley.shots) expect(shot.targetId).toBe(e.id);
            if (boost)
              expect(source.cooldownTicks + 1).toBe(periods[id][tier - 1]);
            for (let i = 0; i < 120; i++) shoot(f);
            const times = id === "boom_whale" ? 2 : 1;
            expect(hits()).toHaveLength(n * times);
            expected.forEach((v, i) => {
              const list = hits().filter((h) => h.shot?.shotIndex === i);
              expect(list).toHaveLength(times);
              for (const h of list)
                expect(h).toMatchObject({
                  ...v,
                  shot: { slot: 0, volleyId: volley.volleyId, shotIndex: i },
                });
            });
            expect(before - e.hp).toBe(
              expected.reduce((a, v) => a + v.damage * times, 0),
            );
          }
  },
);

test("水炮六白首轮、短暂失靶、全就绪后再接敌和跨波重置", () => {
  const { f, s, enemy, step, volleys } = fixture(gun, [1, 1, 1, 1, 1, 1]);
  step(50);
  const e = enemy(300);
  step(28);
  expect(volleys().map((v) => v.tick - 51)).toEqual([0, 5, 11, 16, 22, 27]);
  e.x += 500;
  step(3);
  e.x -= 500;
  step(3);
  expect(volleys().at(-1)!.tick).toBe(84);
  e.x += 500;
  step(50);
  e.x -= 500;
  step(28);
  expect(
    volleys()
      .slice(-6)
      .map((v) => v.tick - 135),
  ).toEqual([0, 5, 11, 16, 22, 27]);
  nextWave(f);
  expect(s.weapons.every((w) => !w?.lastTargetId)).toBe(true);
  expect(formation(s).active.size).toBe(0);
});

test.each(ids)(
  "%s 六同型首轮优先覆盖可伤目标，单 Boss 集火，三靶先覆盖再复用",
  (id) => {
    for (const n of [1, 3, 6]) {
      const { s, step, enemy, tower, volleys } = fixture(
        id,
        id === "mini_turret" ? [] : [1, 1, 1, 1, 1, 1],
      );
      if (id === "mini_turret") for (let i = 0; i < 6; i++) tower(1);
      const positions = [
        [200, 0],
        [0, 200],
        [-200, 0],
        [0, -200],
        [120, 160],
        [-120, -160],
      ];
      for (const [x, y] of positions.slice(0, n))
        enemy(x!, y!, 100000, n === 1 ? 26 : 15);
      const immune = enemy(25);
      immune.invulnerable = true;
      step(id === "mini_turret" ? 1 : periods[id][0]!);
      const targets = volleys().map((v) => v.targetId);
      expect(targets).toHaveLength(6);
      expect(new Set(targets.slice(0, n)).size).toBe(n);
      expect(targets).not.toContain(immune.id);
      expect(s.stats.kills).toBe(0);
    }
  },
);

test("截图配置合并前后，以下为全中数学期望，另验首轮实际粒数与触发时间", () => {
  const cases: [Tier[], number, number, number][] = [
    [[2, 1, 1, 1, 1, 1], 7, 398.34, 513.04],
    [[2, 2, 1, 1, 1], 7, 399.59, 629],
    [[2, 2, 2, 1], 7, 400.84, 744.95],
    [[3, 2, 1], 6, 405.43, 988.13],
  ];
  for (const [levels, shots, single, triple] of cases) {
    const { c, step, enemy, volleys } = fixture(gun, levels);
    const min = Math.min(...levels.map((t) => periods.whale_gun[t - 1]!));
    enemy(200);
    step(min);
    expect(volleys().flatMap((v) => v.shots)).toHaveLength(shots);
    expect(volleys().map((v) => v.tick - 1)).toEqual(
      levels.map((_, i) => Math.floor((i * min) / levels.length)),
    );
    for (const k of [1, 3]) {
      const total = levels.reduce((sum, level) => {
        const t = c.weapons.whale_gun.tiers[level - 1]!;
        return (
          sum +
          ((Math.round(t.damage * 1.56) * 0.84 +
            Math.round(t.damage * 1.56 * 1.7) * 0.16) *
            t.pattern!.lanes.length *
            Math.min(k, t.maxHits) *
            60) /
            Math.round((t.cooldownSec * 60) / 1.4)
        );
      }, 0);
      expect(total).toBeCloseTo(k === 1 ? single : triple, 2);
    }
  }
});

test("一蓝五白可自然撞帧；六槽混装先逐槽主靶再按塔号，副弹不挤占主靶", () => {
  const { s, enemy, step, volleys, tower } = fixture(gun, [3, 1, 2, 2, 1, 1]);
  s.weapons[2]!.weaponId = s.weapons[3]!.weaponId = "think_ray";
  s.weapons[4]!.weaponId = "boom_whale";
  s.weapons[5]!.weaponId = "mini_turret";
  s.weapons[5]!.cooldownTicks = 30;
  const q = tower(3);
  for (const w of s.weapons) if (w) formation(s).active.add(w.weaponId);
  for (const [x, y] of [
    [100, 0],
    [110, 22],
    [120, -22],
    [-150, 0],
    [0, -155],
    [0, 170],
  ])
    enemy(x!, y!);
  step();
  const list = volleys();
  expect(list.map((v) => v.slot)).toEqual([0, 1, 2, 3, 4, 0]);
  expect(list.at(-1)!.turretId).toBe(q.id);
  expect(new Set(list.map((v) => v.targetId)).size).toBe(6);
  expect(list[0]!.shots.every((b) => b.targetId === list[0]!.targetId)).toBe(
    true,
  );
  const mixed = fixture(gun, [2, 1, 1, 1, 1, 1]);
  mixed.enemy(210);
  mixed.step(175);
  const ticks = mixed.volleys().map((v) => v.tick);
  expect(new Set(ticks).size).toBeLessThan(ticks.length);
});

test("截图四套配置各发射600帧并清尾，单Boss、三只同轴靶实测", () => {
  const results = [];
  for (const levels of [
    [2, 1, 1, 1, 1, 1],
    [2, 2, 1, 1, 1],
    [2, 2, 2, 1],
    [3, 2, 1],
  ] as const) {
    for (const n of [1, 3]) {
      const { enemy, step, f, volleys, hits } = fixture(gun, levels);
      for (let i = 0; i < n; i++)
        enemy(n === 1 ? 200 : 120 + 35 * i, 0, 100000, n === 1 ? 26 : 15);
      step(600);
      for (let i = 0; i < 60; i++) shoot(f);
      results.push([
        volleys().length,
        volleys().flatMap((v) => v.shots).length,
        hits().length,
        hits().reduce((sum, h) => sum + h.damage, 0),
      ]);
    }
  }
  expect(results).toEqual([
    [112, 133, 133, 3937],
    [112, 133, 175, 5106],
    [96, 138, 138, 3936],
    [96, 138, 222, 6240],
    [81, 144, 144, 3983],
    [81, 144, 270, 7422],
    [64, 135, 135, 3999],
    [64, 135, 227, 6614],
  ]);
});

test("同种子关闭分靶对照，逐次按剩余血量截断有效伤害", () => {
  function run() {
    const { enemy, step, f, c, hits } = fixture(gun, [1, 1, 1, 1, 1, 1], false);
    c.rules.critChanceCap = 0;
    const low = enemy(200, 0, 20);
    for (let i = 1; i <= 5; i++)
      enemy(
        240 * Math.cos((i * Math.PI) / 3),
        240 * Math.sin((i * Math.PI) / 3),
      );
    step(47);
    for (let i = 0; i < 60; i++) shoot(f);
    let effective = 0,
      total = 0,
      hp = 20;
    for (const h of hits()) {
      total += h.damage;
      effective += h.id === low.id ? Math.min(hp, h.damage) : h.damage;
      if (h.id === low.id) hp = Math.max(0, hp - h.damage);
    }
    return { effective, total };
  }
  const normal = run();
  const spy = vi
    .spyOn(Budget.prototype, "choose")
    .mockImplementation((pool) => pool.find((e) => e.hp > 0));
  try {
    const control = run();
    expect(normal.effective).toBeGreaterThanOrEqual(control.effective);
    expect(normal.effective / normal.total).toBeGreaterThan(
      control.effective / control.total,
    );
    expect([normal, control]).toEqual([
      { effective: 108, total: 108 },
      { effective: 38, total: 54 },
    ]);
  } finally {
    spy.mockRestore();
  }
});

test("跨帧蓝水炮双粒预算、靶死亡与飞行期限，近身不直接扣血", () => {
  const { s, enemy, step, volleys } = fixture(gun, [2, 1], false);
  s.weapons[1]!.weaponId = "boom_whale";
  s.weapons[1]!.cooldownTicks = 5;
  const a = enemy(200, 0, 32),
    b = enemy(240);
  step(6);
  expect(volleys().map((v) => v.targetId)).toEqual([a.id, b.id]);
  expect(a.hp).toBe(32);
  expect(s.projectiles[0]!.estimate).toEqual({
    targetId: a.id,
    damage: 16,
    expiresTick: 31,
  });
  a.hp = 0;
  prune(s);
  expect(s.projectiles.filter((p) => p.estimate)).toHaveLength(1);
  s.tick = s.projectiles.at(-1)!.estimate!.expiresTick;
  prune(s);
  expect(s.projectiles.some((p) => p.estimate)).toBe(false);
  const close = fixture(gun, [4]);
  const e = close.enemy(0);
  fire(close.f);
  expect(e.hp).toBe(e.maxHp);
  shoot(close.f);
  expect(close.hits()).toHaveLength(5);
});

test("侧弹角窗、远近收束、回旋横移和移动后返程脱靶", () => {
  for (const [d, angle] of [
    [60, 20],
    [400, 3.5833],
  ] as const) {
    const a = fixture(gun, [4]);
    a.enemy(d);
    a.step();
    const shot = a.volleys()[0]!.shots.at(-1)!;
    expect((Math.atan2(shot.vy, shot.vx) * 180) / Math.PI).toBeCloseTo(
      angle,
      2,
    );
  }
  const b = fixture(gun, [3]);
  const m = b.enemy(150),
    l = b.enemy(200, -45);
  b.enemy(210, 90);
  b.step();
  expect(b.volleys()[0]!.shots.map((x) => x.targetId)).toEqual([
    m.id,
    l.id,
    m.id,
  ]);
  const r = fixture("boom_whale", [2]);
  r.enemy(120);
  fire(r.f);
  for (let i = 1; i <= 57; i++) {
    shoot(r.f);
    if (i === 14 || i === 43) {
      const q = r.s.projectiles[0]!;
      expect(((q.y - r.p.y) * q.vx - (q.x - r.p.x) * q.vy) / 380).toBeCloseTo(
        12 * Math.sin((2 * Math.PI * i) / 57),
      );
    }
  }
  expect(r.s.projectiles.every((q) => q.returning && !q.estimate)).toBe(true);
  r.p.y += 180;
  for (let i = 0; i < 90; i++) shoot(r.f);
  expect(r.hits()).toHaveLength(2);
  expect(r.s.projectiles).toHaveLength(0);
});

test("分叉主靶死亡仍结算，按主暴取整，橙爆破致死后下一束即时补选", () => {
  for (const tier of [2, 3] as const) {
    const { p, c, enemy, step, volleys, hits } = fixture("think_ray", [tier]);
    p.stats.critChance = c.rules.critChanceCap = 100;
    const main = enemy(200, 0, 80),
      a = enemy(260, 0, 50),
      b = enemy(190, 80, 40);
    enemy(200, 30, 30);
    enemy(300, 0, 70);
    step();
    expect(main.hp).toBe(0);
    const shots = volleys()[0]!.shots;
    expect(shots.map((q) => q.targetId)).toEqual(
      [main.id, a.id, b.id].slice(0, tier),
    );
    for (const q of shots.slice(1))
      expect(q).toMatchObject({ kind: "ray", x: main.x, y: main.y });
    expect(hits().map((h) => h.damage)).toEqual(
      tier === 2 ? [127, 19] : [207, 52, 52],
    );
    expect(
      hits().every((h, i) => h.shot?.shotIndex === i && h.crit === (i === 0)),
    ).toBe(true);
  }
  const a = fixture("think_ray", [4, 1], false);
  a.c.rules.critChanceCap = 0;
  formation(a.s).active.add("think_ray");
  const x = a.enemy(100, 0, 100);
  a.enemy(140, 0, 40);
  const z = a.enemy(300, 0, 30);
  a.step();
  expect(a.volleys().map((v) => v.targetId)).toEqual([x.id, z.id]);
  expect(a.f.events.find((e) => e.type === "explosion")).toMatchObject({
    shot: { slot: 0, volleyId: 1, shotIndex: 0 },
  });
  expect(a.hits().map((e) => e.damage)).toEqual([120, 60, 28]);
});

function wall({ s, p }: ReturnType<typeof fixture>, offset = 0, radius = 14) {
  s.obstacles = [
    {
      id: s.nextEntityId++,
      ownerId: 99,
      x1: p.x + offset,
      x2: p.x + offset,
      y1: p.y - 100,
      y2: p.y + 100,
      hp: 10000,
      maxHp: 10000,
      radius,
      ticksLeft: 480,
      ticksTotal: 480,
    },
  ];
}
test("贴墙偏移归零、命中身份和回旋逐程穿墙撤销预估", () => {
  for (const id of [gun, "boom_whale"] as const) {
    const a = fixture(id, [2]);
    a.enemy(200);
    wall(a);
    a.step();
    expect(a.volleys()[0]!.shots.every((q) => q.y === a.p.y)).toBe(true);
    expect(a.s.projectiles.some((q) => q.estimate)).toBe(false);
    for (let i = 0; i < 120; i++) shoot(a.f);
    const impacts = a.f.events.filter((e) => e.type === "obstacle_hit");
    expect(impacts.map((e) => e.shot?.shotIndex)).toEqual(
      id === gun ? [0, 1] : [0, 1, 0, 1],
    );
    expect(a.hits()).toHaveLength(id === gun ? 0 : 4);
  }
});

test("挂点升序等分，开火后坐，真实弹源与挂点分离", () => {
  const a = fixture(gun, [2, 1]);
  expect(a.s.weaponMounts![0]).toMatchObject({
    slot: 0,
    x: a.p.x,
    y: a.p.y - 42,
  });
  expect(a.s.weaponMounts![1]).toMatchObject({
    slot: 1,
    x: a.p.x,
    y: a.p.y + 42,
  });
  a.enemy(200);
  a.step();
  mounts(a.s, a.c);
  expect(a.s.weaponMounts!.map((q) => q.recoilPx)).toEqual([4, 0]);
  expect(a.volleys()[0]!.shots.map((q) => q.y - a.p.y)).toEqual([-6, 6]);
  a.step();
  mounts(a.s, a.c);
  expect(a.s.weaponMounts![0]!.recoilPx).toBe(0);
});

test("塔半径缺省14和显式配置，四角整圆合法，塔位全堵不误删、不推进，12帧后重试", () => {
  for (const radius of [undefined, 19])
    for (const x of [WALKABLE.minX, WALKABLE.maxX])
      for (const y of [WALKABLE.minY, WALKABLE.maxY]) {
        const a = fixture("mini_turret");
        if (radius) a.c.weaponCoordination!.turretRadius = radius;
        else delete a.c.weaponCoordination!.turretRadius;
        Object.assign(a.p, { x, y });
        a.step();
        const t = a.s.turrets[0]!;
        expect(t.radius).toBe(radius ?? 14);
        expect(
          Math.min(
            t.x - WALKABLE.minX,
            WALKABLE.maxX - t.x,
            t.y - WALKABLE.minY,
            WALKABLE.maxY - t.y,
          ),
        ).toBeGreaterThanOrEqual(t.radius);
      }
  const a = fixture("mini_turret", [2]);
  a.c.weaponCoordination!.turretCandidates = 8;
  a.step(229);
  const ids = a.s.turrets.map((t) => t.id),
    w = a.s.weapons[0]!;
  expect(ids).toHaveLength(2);
  expect(a.s.turrets[1]!.x - a.p.x).toBeCloseTo(56 / Math.SQRT2);
  wall(a, 0, 200);
  w.cooldownTicks = 0;
  a.step();
  expect(w.cooldownTicks).toBe(11);
  expect(formation(a.s).placements[0]).toBe(2);
  a.s.obstacles = [];
  a.step(11);
  expect(a.s.turrets.map((t) => t.id)).toEqual(ids);
  expect(a.volleys()).toHaveLength(2);
  a.step();
  expect(a.s.turrets[0]!.id).toBe(ids[1]);
  expect(a.s.turrets[1]!.x).toBe(a.p.x + 56);
  expect(a.volleys()).toHaveLength(3);
});

test("六槽塔先同槽后全局FIFO、实际射击轮数、部署与射击身份和蓝管交替", () => {
  for (const tier of tiers)
    for (const n of [1, 6]) {
      const a = fixture("mini_turret", Array<Tier>(n).fill(tier));
      a.enemy(200);
      const P = [252, 228, 204, 180][tier - 1]!;
      a.step((n === 1 ? 2 * P : (10 * P) / 6) + 1);
      const first = a.volleys()[0]!,
        point = first.shots[0]!;
      expect(a.f.events[0]).toMatchObject({
        type: "weapon_fired",
        x: point.x,
        y: point.y,
        targetX: point.x,
        targetY: point.y,
      });
      const list = a
        .volleys()
        .filter(
          (v) =>
            v.turretId === first.turretId && v.shots[0]!.kind === "projectile",
        );
      expect(list).toHaveLength(
        (n === 1 ? [18, 19, 22, 24] : [15, 16, 18, 20])[tier - 1]!,
      );
      expect(list[0]!.tick).toBe(first.tick);
      expect(a.volleys().every((v, i) => v.volleyId === i + 1)).toBe(true);
      expect(a.hits()[0]!.shot).toMatchObject({
        slot: 0,
        turretId: first.turretId,
        volleyId: 2,
      });
      if (tier === 2)
        expect(list[0]!.shots[0]!.y + list[1]!.shots[0]!.y).toBeCloseTo(
          2 * point.y,
        );
      expect(a.s.turrets.length).toBe(n === 1 ? 2 : 10);
      for (const t of a.s.turrets) {
        expect(t.id).not.toBe(first.turretId);
        expect(
          a.s.turrets.filter((u) => u.slot === t.slot).length,
        ).toBeLessThanOrEqual(2);
        for (const u of a.s.turrets)
          if (t !== u)
            expect(Math.hypot(t.x - u.x, t.y - u.y)).toBeGreaterThanOrEqual(36);
      }
    }
});
test("同帧多槽布塔避开红叉、活敌、墙体与早先塔位，橙塔三管分靶", () => {
  const a = fixture("mini_turret", [4, 4]);
  formation(a.s).active.add("mini_turret");
  const x = a.p.x,
    y = a.p.y - 56;
  a.s.spawnMarkers.push({
    id: 999,
    x,
    y,
    enemyId: "popup_bug",
    ticksLeft: 10,
    ticksTotal: 10,
  });
  const e = a.enemy(28, -48);
  a.enemy(180);
  a.enemy(-180);
  a.enemy(0, 170);
  wall(a, -55);
  a.step();
  expect(a.s.turrets).toHaveLength(2);
  for (const t of a.s.turrets) {
    expect(Math.hypot(t.x - x, t.y - y)).toBeGreaterThanOrEqual(
      18 + a.c.enemies.popup_bug.radius,
    );
    expect(Math.hypot(t.x - e.x, t.y - e.y)).toBeGreaterThanOrEqual(
      18 + e.radius,
    );
    expect(Math.abs(t.x - x + 55)).toBeGreaterThanOrEqual(32);
  }
  expect(new Set(a.volleys()[2]!.shots.map((q) => q.targetId)).size).toBe(3);
});

test.each(ids)(
  "%s 双档属性四阶三靶，穿透逐粒限次、射线主副取整与塔分靶",
  (id) => {
    for (const tier of tiers)
      for (const boost of [false, true]) {
        const a = fixture(id, id === "mini_turret" ? [] : [tier], boost);
        if (id === "mini_turret") a.tower(tier);
        for (let i = 0; i < 3; i++) a.enemy(160 + i * 35);
        fire(a.f);
        const n = counts[id][tier - 1]!;
        const ray = a.c.weapons.think_ray.tiers[tier - 1]!;
        const side = ray.pattern!.branch ?? ray.explosion;
        const shots = a.volleys()[0]!.shots;
        if (id === "mini_turret")
          expect(new Set(shots.map((q) => q.targetId)).size).toBe(n);
        for (let i = 0; i < 57; i++) shoot(a.f);
        const outbound = a.hits().length;
        for (let i = 57; i < 120; i++) shoot(a.f);
        const hits = a.hits();
        if (id === "think_ray") {
          const main = hits[0]!;
          expect(hits).toHaveLength(
            1 + (ray.pattern!.branch?.count ?? (ray.explosion ? 2 : 0)),
          );
          for (const h of hits.slice(1))
            expect(h.damage).toBe(Math.round(main.damage * side!.damageRatio));
        } else {
          for (let i = 0; i < n; i++) {
            const actual = hits.filter((h) => h.shot?.shotIndex === i);
            const limit =
              id === gun ? Math.min(3, tier) : id === "boom_whale" ? 6 : 1;
            expect(actual.length).toBeGreaterThan(0);
            expect(actual.length).toBeLessThanOrEqual(limit);
            expect(new Set(actual.map((h) => h.damage)).size).toBe(1);
            for (const leg of [hits.slice(0, outbound), hits.slice(outbound)]) {
              const ids = leg
                .filter((h) => h.shot?.shotIndex === i)
                .map((h) => h.id);
              expect(new Set(ids).size).toBe(ids.length);
            }
          }
        }
      }
  },
);

test("四武器完整周期单靶理论期望，含塔轮换及两低阶合一高阶", () => {
  const table = {
    whale_gun: [56.73, 114.7, 234, 471.79],
    boom_whale: [76.71, 156, 322.07, 660.71],
    think_ray: [65.27, 132.22, 268.5, 538.68],
    mini_turret: [90.34, 183.4, 386.68, 796.8],
  };
  for (const boost of [false, true])
    for (const id of ids) {
      let last = 0;
      for (const tier of tiers) {
        const t = gameContent.weapons[id].tiers[tier - 1]!;
        const d = t.damage * (boost ? 1.56 : 1),
          p = Math.min(
            0.75,
            (boost ? 0.16 : 0.1) +
              ("bonusCritChance" in t ? t.bonusCritChance / 100 : 0),
          );
        const expected =
          (Math.round(d) * (1 - p) + Math.round(d * 1.7) * p) *
          counts[id][tier - 1]!;
        const place = Math.round(t.cooldownSec * 60);
        const interval = Math.round(
          (("turretFireCooldownSec" in t
            ? t.turretFireCooldownSec
            : t.cooldownSec) *
            60) /
            (boost ? 1.4 : 1),
        );
        const dps =
          "turretLifeSec" in t
            ? (expected *
                Math.ceil(
                  Math.min(t.turretLifeSec * 60, 2 * place) / interval,
                ) *
                60) /
              place
            : ((expected * 60) / interval) * (id === "boom_whale" ? 2 : 1);
        if (boost) expect(dps).toBeCloseTo(table[id][tier - 1]!, 2);
        if (last) {
          expect(dps / (2 * last)).toBeGreaterThan(0.97);
          expect(dps / (2 * last)).toBeLessThan(1.08);
        }
        last = dps;
      }
    }
});

test("双子只有一只可伤时全组集火，仅免疫靶时正常发射且无分叉", () => {
  const a = fixture("think_ray", [3, 3]);
  const x = a.enemy(100),
    y = a.enemy(140, 0, 3000);
  x.enemyId = y.enemyId = "gemini_twin";
  x.invulnerable = true;
  a.step(19);
  expect(a.volleys().map((q) => q.targetId)).toEqual([y.id, y.id]);
  x.immuneNotifyCooldownTicks = 0;
  y.invulnerable = true;
  a.step(18);
  const last = a.volleys().at(-1)!;
  expect(last.shots).toHaveLength(1);
  expect(
    a.f.events.some(
      (e) => e.type === "enemy_immune" && e.shot?.volleyId === last.volleyId,
    ),
  ).toBe(true);
});

test("换波保留轮号，两个同种子实例部署顺序独立，波初重新从正上方开始", () => {
  const a = fixture("mini_turret"),
    b = fixture("mini_turret");
  a.step(253);
  b.step(253);
  expect(a.volleys()).toEqual(b.volleys());
  a.s.turrets = [];
  nextWave(a.f);
  a.step();
  expect(a.volleys()[2]!.volleyId).toBe(3);
  expect(a.volleys()[2]!.shots[0]!.y).toBe(a.p.y - 56);
  expect(formation(b.s).placements[0]).toBe(2);
});

test("水炮和塔弹最后一帧碰撞后销毁，回旋折返点归去程", () => {
  for (const id of [gun, "mini_turret", "boom_whale"] as const) {
    const a = fixture(id, id === "mini_turret" ? [] : [1]);
    if (id === "mini_turret") a.tower(1);
    const e = a.enemy(180);
    fire(a.f);
    const q = a.s.projectiles[0]!;
    e.x = a.p.x + (q.vx * q.ticksLeft) / 60 + q.radius + e.radius - 1;
    while (q.ticksLeft > 1) shoot(a.f);
    expect(a.hits()).toHaveLength(0);
    shoot(a.f);
    expect(a.hits()).toHaveLength(1);
    if (id === "boom_whale") {
      expect(q.returning).toBe(true);
      expect(q.hitIds).toEqual([]);
    } else expect(a.s.projectiles).toHaveLength(0);
  }
});
