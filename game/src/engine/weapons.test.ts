import { test, expect } from "vitest";
import type { EnemyState, Tier, WeaponId } from "../contract/types";
import { gameContent } from "../data";
import { fresh, type Frame } from "./state";
import { formation } from "./formation";
import { fire, shoot } from "./combat";
import { ARENA_WIDTH, ARENA_HEIGHT, WALKABLE } from "../contract/types";
const cx = ARENA_WIDTH / 2,
  cy = ARENA_HEIGHT / 2;

function setup(weaponId: WeaponId, tier: Tier = 1): Frame {
  const c = structuredClone(gameContent);
  c.hero.startingWeapons = [{ weaponId, tier }];
  c.rules.critChanceCap = 0;
  const s = fresh(c, 1, {
    seed: 34,
    lastWave: 1,
    levelUpEnabled: true,
    shopAfterLastWave: false,
  });
  s.phase = "playing";
  return { c, s, events: [] };
}
function enemy(f: Frame, x: number, hp: number, y = cy): EnemyState {
  const e: EnemyState = {
    id: f.s.nextEntityId++,
    enemyId: "popup_bug",
    x,
    y,
    prevX: x,
    prevY: y,
    radius: 15,
    hp,
    maxHp: 200,
    bossIndex: 0,
    action: "move",
    actionTicks: 0,
    shotCooldownTicks: 0,
    dirX: 0,
    dirY: 0,
    dashSpeed: 0,
    swapCooldownTicks: 0,
  };
  f.s.enemies.push(e);
  return e;
}
test("同帧射线按当前血量、距离、出场顺序索敌，跳过死者和沿途目标", () => {
  const f = setup("think_ray");
  const near = enemy(f, cx + 35, 10),
    far = enemy(f, cx + 250, 24),
    first = enemy(f, cx + 120, 24),
    second = enemy(f, cx - 120, 24),
    outside = enemy(f, cx + 500, 200);
  f.s.weapons[1] = { ...f.s.weapons[0]! };
  formation(f.s).active.add("think_ray");
  fire(f);
  expect(
    f.events.filter((e) => e.type === "enemy_hit").map((e) => e.id),
  ).toEqual([first.id, second.id]);
  expect([near.hp, far.hp, outside.hp]).toEqual([10, 24, 200]);
});
test("橙射线击杀仍爆破，133 取半为 67，命中相切的圆", () => {
  const f = setup("think_ray", 4);
  f.s.player.stats.damagePct = 11;
  const main = enemy(f, cx + 200, 130),
    edge = enemy(f, cx + 285, 100),
    outside = enemy(f, cx + 286, 100);
  fire(f);
  expect([main.hp, edge.hp, outside.hp]).toEqual([0, 33, 100]);
  expect(f.events.map((e) => e.type)).toEqual([
    "weapon_fired",
    "enemy_hit",
    "enemy_killed",
    "explosion",
    "enemy_hit",
  ]);
  expect(f.events.at(-1)).toMatchObject({
    id: edge.id,
    damage: 67,
    crit: false,
    tier: 4,
  });
});
test("回旋鱼每程各命中一次，沿途暴击固定，玩家移动后仍能收回", () => {
  const f = setup("boom_whale");
  f.c.rules.critChanceCap = f.s.player.stats.critChance = 100;
  const e = enemy(f, cx + 120, 200);
  fire(f);
  f.s.player.stats.critChance = 0;
  for (let i = 0; i < 57; i++) shoot(f);
  expect(f.s.projectiles[0]).toMatchObject({
    returning: true,
    ticksLeft: 180,
    hitIds: [],
  });
  // 去程 361px，回程每 tick 缩短 460/60 - 2 px，第 60 tick 进入 24px 收回半径。
  for (let i = 0; i < 60; i++) {
    expect(f.s.projectiles).toHaveLength(1);
    f.s.player.x -= 2;
    shoot(f);
  }
  expect(f.s.projectiles).toHaveLength(0);
  expect(e.hp).toBe(132);
  expect(
    f.events.filter((e) => e.type === "enemy_hit").map((e) => e.crit),
  ).toEqual([true, true]);
});
test("回旋鱼圆心触边提前折返", () => {
  const f = setup("boom_whale");
  f.s.player.x = WALKABLE.maxX;
  enemy(f, ARENA_WIDTH - 30, 200);
  fire(f);
  for (let i = 0; i < 9; i++) shoot(f);
  expect(f.s.projectiles[0]).toMatchObject({ x: ARENA_WIDTH, returning: true });
  shoot(f);
  expect(f.s.projectiles[0]!.x).toBeLessThan(ARENA_WIDTH);
});
test("无敌人也放炮台，按槽和全场分别替换最早的炮台", () => {
  const f = setup("mini_turret");
  const w = f.s.weapons[0]!;
  for (let n = 0; n < 3; n++) {
    w.cooldownTicks = 0;
    fire(f);
  }
  expect(f.s.turrets.map((q) => q.id)).toEqual([3, 4]);
  for (let i = 1; i < 6; i++) f.s.weapons[i] = { ...w, cooldownTicks: 0 };
  fire(f);
  for (let i = 1; i < 6; i++) f.s.weapons[i]!.cooldownTicks = 0;
  fire(f);
  expect(f.s.turrets.map((q) => q.id)).toEqual([
    5, 6, 7, 8, 9, 10, 11, 12, 13, 14,
  ]);
});
test("炮台当帧开火，攻速只影响射击，继承实时伤害，存活 480 tick", () => {
  const f = setup("mini_turret");
  enemy(f, cx + 100, 200);
  f.s.player.stats.attackSpeedPct = 100;
  fire(f);
  expect(f.s.projectiles[0]).toMatchObject({ kind: "turret_shot", damage: 12 });
  f.s.player.stats.damagePct = 100;
  for (let i = 1; i < 20; i++) fire(f);
  expect(f.s.projectiles).toHaveLength(1);
  fire(f);
  expect(f.s.projectiles[1]?.damage).toBe(24);
  for (let i = 21; i < 252; i++) fire(f);
  expect(f.s.turrets).toHaveLength(1);
  fire(f);
  expect(f.s.turrets).toHaveLength(2);
  for (let i = 253; i <= 480; i++) fire(f);
  expect(f.s.turrets).toHaveLength(1);
});

test.each(["whale_gun", "think_ray", "boom_whale", "mini_turret"] as const)(
  "%s 命中报告发射时的品阶",
  (weaponId) => {
    const f = setup(weaponId, 2);
    enemy(f, cx + 60, 200);
    fire(f);
    f.s.weapons[0]!.tier = 4;
    for (let i = 0; i < 12; i++) shoot(f);
    expect(f.events.filter((e) => e.type === "enemy_hit")).toMatchObject(
      Array.from(
        {
          length: weaponId === "whale_gun" || weaponId === "boom_whale" ? 2 : 1,
        },
        () => ({ weaponId, tier: 2 }),
      ),
    );
  },
);

test("同帧两把水炮分别报告各自品阶", () => {
  const f = setup("whale_gun", 1);
  f.s.weapons[1] = { ...f.s.weapons[0]!, tier: 3 };
  formation(f.s).active.add("whale_gun");
  enemy(f, cx + 30, 200);
  fire(f);
  shoot(f);
  expect(f.events.filter((e) => e.type === "enemy_hit")).toMatchObject([
    { tier: 1, damage: 18 },
    ...Array(3).fill({ tier: 3, damage: 18 }),
  ]);
});

test("炮台放置后再升槽位品阶，后续炮弹仍报告放置时的品阶", () => {
  const f = setup("mini_turret", 3);
  fire(f);
  f.s.weapons[0]!.tier = 4;
  enemy(f, cx + 25, 200);
  fire(f);
  for (let i = 0; i < 12; i++) shoot(f);
  expect(f.events.filter((e) => e.type === "enemy_hit")).toMatchObject([
    { weaponId: "mini_turret", tier: 3 },
    { weaponId: "mini_turret", tier: 3 },
  ]);
});
test("超频按百分点与永久属性相加，伤害与攻速各自取整", () => {
  const f = setup("think_ray");
  const p = f.s.player;
  p.stats.damagePct = 25;
  p.stats.attackSpeedPct = 25;
  p.overclockTicks = 360;
  const target = enemy(f, cx + 100, 200);
  fire(f);
  expect(target.hp).toBe(158);
  expect(f.s.weapons[0]!.cooldownTicks).toBe(45);
  expect(p.stats).toMatchObject({ damagePct: 25, attackSpeedPct: 25 });
});
