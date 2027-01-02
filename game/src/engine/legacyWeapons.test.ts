import { expect, test } from "vitest";
import type { GameContent, GameState, WeaponId, Tier } from "../contract/types";
import { gameContent } from "../data";
import { createEngine } from "./index";

const oldDamage = {
  whale_gun: [18, 30, 48, 78],
  boom_whale: [20, 34, 54, 86],
  think_ray: [28, 46, 74, 120],
  mini_turret: [12, 20, 32, 52],
};
const ids = Object.keys(oldDamage) as WeaponId[];
const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
const start = {
  type: "start_run",
  config: {
    seed: 3,
    lastWave: 1,
    levelUpEnabled: true,
    shopAfterLastWave: false,
  },
} as const;
function legacy() {
  const c = structuredClone(gameContent);
  delete c.weaponCoordination;
  for (const id of ids)
    c.weapons[id].tiers.forEach((t, i) => {
      delete t.pattern;
      t.damage = oldDamage[id][i]!;
    });
  return c;
}
function run(c: GameContent) {
  const g = createEngine(c);
  expect(g.dispatch(start).ok).toBe(true);
  return g;
}
function first(c: GameContent) {
  const g = run(c);
  for (let i = 1; i <= 78; i++) {
    const shots = g.step(idle).filter((e) => e.type === "weapon_fired");
    if (i < 78) expect(shots).toHaveLength(0);
    else
      expect(shots[0]?.volley).toMatchObject({
        tick: 78,
        slot: 0,
        volleyId: 1,
      });
  }
  return g;
}
test("seed 3 静止第78步旧表与完整表都能首发，原始输入无写入", () => {
  const c = legacy(),
    before = structuredClone(c);
  first(c);
  first(gameContent);
  expect(c).toEqual(before);
});
function target(s: GameState) {
  const { x, y } = s.player;
  s.enemies.push({
    id: s.nextEntityId++,
    enemyId: "popup_bug",
    x: x + 150,
    y,
    prevX: x + 150,
    prevY: y,
    radius: 15,
    hp: 100000,
    maxHp: 100000,
    bossIndex: 0,
    action: "move",
    actionTicks: 100,
    shotCooldownTicks: 1,
    dirX: 0,
    dirY: 0,
    dashSpeed: 0,
    swapCooldownTicks: 0,
  });
}
test.each(ids)("%s 旧表各阶沿用单发基础值、冷却和无形态快照", (id) => {
  for (const tier of [1, 2, 3, 4] as const) {
    const c = legacy();
    c.hero.startingWeapons = [{ weaponId: id, tier }];
    c.rules.critChanceCap = 0;
    const g = run(c),
      s = g.getState() as GameState;
    target(s);
    const events = Array.from({ length: 30 }, () => g.step(idle)).flat();
    const shots = events.filter(
      (e) =>
        e.type === (id === "mini_turret" ? "turret_fired" : "weapon_fired"),
    );
    const event = shots[0]!;
    if (event.type !== "weapon_fired" && event.type !== "turret_fired")
      throw Error("缺首轮事件");
    expect(event.volley?.shots).toHaveLength(1);
    expect(events.find((e) => e.type === "enemy_hit")?.damage).toBe(
      oldDamage[id][tier - 1],
    );
    expect(g.getUiSnapshot().slots[0]?.form).toBeUndefined();
    const period = Math.round(c.weapons[id].tiers[tier - 1]!.cooldownSec * 60);
    expect(s.weapons[0]!.cooldownTicks).toBe((period - (30 % period)) % period);
  }
});
test("旧版六槽混装暂停后重开复现，部署、弹道和在途期限有效", () => {
  const c = legacy();
  c.hero.startingWeapons = [
    ...ids,
    "whale_gun" as const,
    "mini_turret" as const,
  ].map((weaponId) => ({ weaponId, tier: 2 as Tier }));
  const copy = structuredClone(c),
    g = run(c);
  function sample() {
    const s = g.getState() as GameState;
    target(s);
    const events = Array.from({ length: 32 }, () => g.step(idle)).flat();
    expect(
      new Set(
        events.flatMap((e) => (e.type === "weapon_fired" ? [e.weaponId] : [])),
      ),
    ).toEqual(new Set(ids));
    return events;
  }
  const initial = sample();
  expect(g.dispatch({ type: "pause" }).ok).toBe(true);
  expect(g.dispatch(start).ok).toBe(true);
  expect(sample()).toEqual(initial);
  expect(c).toEqual(copy);
});
test("旧版商店读取并购买单发蓝炮，局部缺项不吞其他武器的形态", () => {
  const c = legacy();
  const g = createEngine(c);
  g.dispatch({
    ...start,
    config: { ...start.config, shopAfterLastWave: true, levelUpEnabled: false },
  });
  const s = g.getState() as GameState;
  s.wave.ticksLeft = 1;
  for (let i = 0; i < 55; i++) g.step(idle);
  s.gold = 1000;
  s.shop!.cards[0] = {
    kind: "weapon",
    weaponId: "whale_gun",
    tier: 2,
    sold: false,
  };
  const card = g.getUiSnapshot().shop!.cards[0];
  expect(card.form).toBeUndefined();
  expect(card.nextForm).toBeUndefined();
  expect(card.statLines[0]?.value).toBe("30");
  expect(g.dispatch({ type: "buy_card", index: 0 }).ok).toBe(true);
  expect(g.getUiSnapshot().slots[2]?.tier).toBe(2);
  const partial = structuredClone(gameContent);
  delete partial.weapons.whale_gun.tiers[1].pattern;
  partial.hero.startingWeapons = [
    { weaponId: "whale_gun", tier: 2 },
    { weaponId: "boom_whale", tier: 3 },
  ];
  const h = first(partial);
  expect(h.getUiSnapshot().slots[0]?.form).toBeUndefined();
  expect(h.getUiSnapshot().slots[1]?.form?.projectileCount).toBe(3);
});
test("只有协调表缺省时保留新版齐射，省略可选参数仍与完整表一致", () => {
  function sample(c: GameContent) {
    c.hero.startingWeapons = [
      { weaponId: "whale_gun", tier: 2 },
      { weaponId: "mini_turret", tier: 4 },
    ];
    const g = run(c),
      s = g.getState() as GameState;
    target(s);
    const events = Array.from({ length: 8 }, () => g.step(idle)).flat();
    expect(
      events.find((e) => e.type === "weapon_fired")?.volley?.shots,
    ).toHaveLength(2);
    expect(
      events.find((e) => e.type === "turret_fired")?.volley?.shots,
    ).toHaveLength(3);
    expect(
      s.projectiles.every((q) => Number.isFinite(q.estimate?.expiresTick)),
    ).toBe(true);
    return [events, s.projectiles, s.turrets];
  }
  const full = sample(structuredClone(gameContent));
  const c = structuredClone(gameContent);
  delete c.weaponCoordination!.turretMinDistance;
  delete c.weaponCoordination!.turretRetryTicks;
  delete c.weaponCoordination!.estimateGraceTicks;
  expect(sample(c)).toEqual(full);
  delete c.weaponCoordination;
  expect(sample(c)).toEqual(full);
});

test("旧蓝炮仅预扣一粒30，其他主靶都被占用时后槽可继续打未饱和近靶", () => {
  const c = legacy();
  c.hero.startingWeapons = [
    { weaponId: "whale_gun", tier: 2 },
    { weaponId: "boom_whale", tier: 1 },
    { weaponId: "think_ray", tier: 1 },
  ];
  const g = run(c),
    s = g.getState() as GameState;
  target(s);
  target(s);
  const [near, far] = s.enemies;
  near!.hp = 50;
  far!.hp = 40;
  far!.x += 50;
  for (const w of s.weapons) if (w) w.cooldownTicks = 0;
  const ids = g
    .step(idle)
    .flatMap((e) => (e.type === "weapon_fired" ? [e.volley!.targetId] : []));
  expect(ids).toEqual([near!.id, far!.id, near!.id]);
});
test("旧表塔位全堵不落塔，12步后重试成功", () => {
  const c = legacy();
  c.hero.startingWeapons = [{ weaponId: "mini_turret", tier: 1 }];
  const g = run(c),
    s = g.getState() as GameState;
  const radius = s.player.radius;
  s.player.radius = 200;
  expect(g.step(idle).some((e) => e.type === "weapon_fired")).toBe(false);
  expect(s.weapons[0]!.cooldownTicks).toBe(11);
  s.player.radius = radius;
  for (let i = 0; i < 11; i++) g.step(idle);
  expect(s.turrets).toHaveLength(0);
  g.step(idle);
  expect(s.turrets).toHaveLength(1);
});
