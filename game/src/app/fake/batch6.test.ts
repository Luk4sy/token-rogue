import { expect, test } from "vitest";
import type { GameEvent, GameState, Tier, WeaponId } from "../../contract/types";
import { WALKABLE } from "../../contract/types";
import { parseParams, VOLLEY_SCENES, type Scene } from "../params";
import type { Battle } from "./battle";
import { addEnemy } from "./enemies";
import { createFakeEngine } from "./FakeEngine";
import { dist } from "./geometry";
import { moveProjectiles } from "./projectiles";
import { initPhases } from "./targeting";
import { fireWeapons } from "./weapons";

function open(scene: Scene = "volley-six") {
  const engine = createFakeEngine(scene);
  engine.dispatch({ type: "start_run", config: { seed: 3, lastWave: 8, shopAfterLastWave: false, levelUpEnabled: true } });
  const state = engine.getState() as GameState;
  const battle = { state, random: () => 0.99, hpMul: 1 } as Battle;
  const fire = () => {
    const events: GameEvent[] = [];
    state.tick++;
    fireWeapons(battle, events);
    return events;
  };
  return { engine, state, battle, fire };
}
const rounds = (events: readonly GameEvent[]) => events.flatMap(e =>
  (e.type === "weapon_fired" || e.type === "turret_fired") && e.volley ? [e.volley] : []);
function fixed(id: WeaponId, tier: Tier, distance = 200) {
  const x = open();
  const { state: s, battle } = x;
  s.weapons.fill(null);
  s.weapons[0] = { weaponId: id, tier, cooldownTicks: 0 };
  s.enemies = [];
  const target = addEnemy(battle, "popup_bug", { x: s.player.x + distance, y: s.player.y });
  target.hp = target.maxHp = 10000;
  return { ...x, target };
}

test("所有联调场景可复现，默认线框，显式 art 可切换", () => {
  for (const scene of VOLLEY_SCENES) {
    expect(parseParams("?scene=" + scene)).toMatchObject({ scene, fakeEngine: true, debugView: true });
    expect(parseParams("?scene=" + scene + "&view=art").debugView).toBe(false);
    const run = () => {
      const { engine } = open(scene);
      return Array.from({ length: 40 }, () => engine.step({ moveX: 0, moveY: 0, dash: false, pointer: null }));
    };
    expect(run()).toEqual(run());
  }
});

test("六白 +40% 首轮与空场恢复错峰，首轮六只独立目标，整圈挂点不改变弹心", () => {
  const { state: s, fire } = open();
  s.player.stats.attackSpeedPct = 40;
  const first = rounds(Array.from({ length: 28 }, fire).flat());
  expect(first.map(r => r.tick - 1)).toEqual([0, 5, 11, 16, 22, 27]);
  expect(new Set(first.map(r => r.targetId)).size).toBe(6);
  expect(first.every(r => r.shots[0]?.x === s.player.x && r.shots[0]?.y === s.player.y)).toBe(true);
  for (const mount of s.weaponMounts!) expect(dist(mount, s.player)).toBeCloseTo(42);
  const crowd = s.enemies;
  s.enemies = [];
  expect(rounds(Array.from({ length: 60 }, fire).flat())).toEqual([]);
  s.enemies = crowd;
  expect(rounds(Array.from({ length: 28 }, fire).flat()).map(r => r.tick - 89)).toEqual([0, 5, 11, 16, 22, 27]);
});

test("一蓝五白是六轮七弹，平移不改变蓝弹速度，分粒判暴", () => {
  const { fire, state: s, battle } = open("volley-blue");
  let n = 0;
  battle.random = () => n++ === 0 ? 0 : 0.99;
  const first = rounds(Array.from({ length: 25 }, fire).flat());
  expect(first.map(r => r.shots.length)).toEqual([2, 1, 1, 1, 1, 1]);
  const [a, b] = first[0]!.shots;
  expect(dist(a!, b!)).toBeCloseTo(12);
  expect(a!.vx).toBe(b!.vx);
  expect(a!.vy).toBe(b!.vy);
  expect(s.projectiles.map(p => p.damage)).toEqual([42, 25, 28, 28, 28, 28, 28]);
  expect(s.projectiles.map(p => p.id)).toEqual(first.flatMap(r => r.shots.map(x => x.kind === "projectile" && x.projectileId)));
});

test.each([60, 200, 350, 400])("水炮和回旋距静止小怪 %i 的真实去程，折返重置命中集合", distance => {
  for (const id of ["whale_gun", "boom_whale"] as const) {
    if (id === "boom_whale" && distance > 360) continue;
    for (const tier of [1, 2, 3, 4] as const) {
      const { state, battle, fire } = fixed(id, tier, distance);
      const r = rounds(fire())[0]!;
      const count = id === "boom_whale" ? tier : [1, 2, 3, 5][tier - 1]!;
      expect(r.shots).toHaveLength(count);
      const hits: GameEvent[] = [];
      for (let i = 0; i < 57; i++) moveProjectiles(battle, hits);
      expect(hits.filter(e => e.type === "enemy_hit"), id + tier).toHaveLength(count);
      if (id === "boom_whale") {
        expect(state.projectiles.every(p => p.returning && !p.estimate)).toBe(true);
        for (let i = 0; i < 60; i++) moveProjectiles(battle, hits);
        expect(hits.filter(e => e.type === "enemy_hit")).toHaveLength(2 * count);
      }
      for (const e of hits) if (e.type === "enemy_hit") expect(e.shot?.volleyId).toBe(r.volleyId);
    }
  }
});

test("橙水炮远端按目标半径收束，邻侧有独立目标才修正", () => {
  const { fire } = fixed("whale_gun", 4, 400);
  const outer = rounds(fire())[0]!.shots[4]!;
  expect(Math.atan2(outer.vy, outer.vx) * 180 / Math.PI).toBeCloseTo(3.58, 2);
  const x = fixed("whale_gun", 4, 60);
  const wing = addEnemy(x.battle, "popup_bug", { x: x.state.player.x + 200, y: x.state.player.y + 70 });
  expect(rounds(x.fire())[0]!.shots[4]?.targetId).toBe(wing.id);
});

test("射线主靶死亡仍从实际命中点分叉，先取高血，免疫不分叉，橙爆破不补束", () => {
  for (const tier of [1, 2, 3, 4] as const) {
    const { battle, target, fire } = fixed("think_ray", tier);
    target.hp = 25;
    const a = addEnemy(battle, "popup_bug", { x: target.x, y: target.y + 50 });
    const b = addEnemy(battle, "popup_bug", { x: target.x, y: target.y - 45 });
    b.hp = 23;
    const events = fire();
    const r = rounds(events)[0]!;
    expect(r.shots.map(x => x.targetId)).toEqual([target.id, a.id, b.id].slice(0, tier === 4 ? 1 : tier));
    for (const branch of r.shots.slice(1)) expect(branch).toMatchObject({ x: target.x, y: target.y, targetX: a.x });
    expect(events.filter(e => e.type === "enemy_hit").map(e => e.damage)).toEqual(
      [[28], [48, 7], [78, 20, 20], [120, 60, 60]][tier - 1]);
  }
  const immune = fixed("think_ray", 3);
  immune.target.invulnerable = true;
  expect(rounds(immune.fire())[0]!.shots).toHaveLength(1);
});

test("单 Boss 每槽主靶集火，塔部署与开火有独立轮号和同一塔号", () => {
  const { fire, state } = open("volley-boss");
  const all = rounds(Array.from({ length: 46 }, fire).flat());
  expect(new Set(all.map(r => r.volleyId)).size).toBe(all.length);
  expect(new Set(all.map(r => r.slot)).size).toBe(6);
  expect(all.filter(r => r.targetId !== null).every(r => r.targetId === state.enemies[0]!.id)).toBe(true);
  const [place, shot] = all.filter(r => r.weaponId === "mini_turret");
  expect(place!.shots[0]!.kind).toBe("deploy");
  expect(shot!.turretId).toBe(place!.turretId);
  expect(shot!.shots).toHaveLength(2);
  expect(state.projectiles.some(p => p.shot?.turretId === place!.turretId)).toBe(true);
});

test("塔位先虚拟替换，失败保留旧塔和成功次数，解除阻塞后第12步重试", () => {
  const { state: s, fire, battle } = fixed("mini_turret", 1);
  s.enemies = [];
  fire();
  expect(s.turrets[0]).toMatchObject({ x: s.player.x, y: s.player.y - 56 });
  s.weapons[0]!.cooldownTicks = 0;
  fire();
  const ids = s.turrets.map(t => t.id);
  const blocker = addEnemy(battle, "fat_slime", s.player);
  blocker.radius = 200;
  s.weapons[0]!.cooldownTicks = 0;
  expect(rounds(fire()).filter(r => !r.targetId)).toEqual([]);
  expect(s.turrets.map(t => t.id)).toEqual(ids);
  expect(battle.coordination!.turns[0]).toBe(2);
  s.enemies = [];
  for (let i = 0; i < 11; i++) fire();
  expect(s.turrets.map(t => t.id)).toEqual(ids);
  fire();
  expect(s.turrets.map(t => t.id)).not.toContain(ids[0]);
  expect(battle.coordination!.turns[0]).toBe(3);
});

test("四角六塔满足边界、净距、同槽与全局上限，重选不叠塔", () => {
  for (const x of [WALKABLE.minX, WALKABLE.maxX]) for (const y of [WALKABLE.minY, WALKABLE.maxY]) {
    const { state: s, fire } = open("volley-towers");
    Object.assign(s.player, { x, y });
    s.enemies = [];
    for (let i = 0; i < 520; i++) fire();
    // 顶角只剩 30°、60° 两条可行射线；同射线相邻两圈仅隔 32px。
    expect(s.turrets.length).toBeGreaterThanOrEqual(3);
    expect(s.turrets.length).toBeLessThanOrEqual(4);
    expect(s.turrets.length).toBeLessThanOrEqual(10);
    for (const t of s.turrets) {
      expect(s.turrets.filter(u => t.slot === u.slot).length).toBeLessThanOrEqual(2);
      expect(t.x).toBeGreaterThanOrEqual(WALKABLE.minX + 14);
      expect(t.y).toBeGreaterThanOrEqual(WALKABLE.minY + 14);
      expect(t.x).toBeLessThanOrEqual(WALKABLE.maxX - 14);
      expect(t.y).toBeLessThanOrEqual(WALKABLE.maxY - 14);
      expect(s.turrets.every(u => u.id === t.id || dist(t, u) >= 36)).toBe(true);
    }
  }
});

test("在途预估跨武器避开濒死目标，首碰撤销，单个可伤目标优先于免疫目标", () => {
  const { state: s, battle, fire, target } = fixed("whale_gun", 1);
  target.hp = 10;
  fire();
  const back = addEnemy(battle, "popup_bug", { x: target.x + 80, y: target.y });
  s.weapons[1] = { weaponId: "boom_whale", tier: 1, cooldownTicks: 0 };
  expect(rounds(fire())[0]!.targetId).toBe(back.id);
  for (let i = 0; i < 32; i++) moveProjectiles(battle, []);
  expect(s.projectiles.every(p => p.estimate?.targetId !== target.id)).toBe(true);
  target.hp = 500;
  target.invulnerable = true;
  initPhases(s);
  expect(rounds(fire())[0]!.targetId).toBe(back.id);
});

test("商店卡与槽位显示同表的当前和升阶形态，射线无零发，满阶无下一阶", () => {
  const { engine } = open("shop-full");
  const view = engine.getUiSnapshot();
  expect(view.slots[4]!.form).toEqual(view.shop!.cards[1].form);
  expect(view.slots[4]!.nextForm?.description).toMatch(/部署3.8s.*射击0.55s/);
  expect(view.slots[2]!.nextForm).toBeUndefined();
  expect(view.slots[2]!.form?.description).toContain("主束120");
  expect(view.slots[2]!.form?.description).not.toContain("0发");
  expect(view.shop!.cards[2].form).toBeUndefined();
});

test("中心六塔全场上限10，优先淘汰同槽；逐塔冷却，蓝塔交替偏置，橙塔三目标", () => {
  const { state: s, fire } = open("volley-towers");
  s.enemies = [];
  for (let i = 0; i < 510; i++) fire();
  expect(s.turrets).toHaveLength(10);
  expect(s.turrets.map(t => t.slot)).toEqual([3, 4, 5, 0, 1, 2, 3, 4, 5, 0]);
  const { state, battle, fire: shoot } = fixed("mini_turret", 2);
  const first = rounds(shoot())[1]!;
  const t = state.turrets[0]!;
  expect(dist(first.shots[0]!, t)).toBeCloseTo(4);
  const second = rounds(Array.from({ length: 33 }, shoot).flat())[0]!;
  expect(dist(first.shots[0]!, second.shots[0]!)).toBeCloseTo(8);
  t.tier = 4;
  t.cooldownTicks = 0;
  for (const y of [-80, 80]) addEnemy(battle, "popup_bug", { x: t.x + 140, y: t.y + y });
  const burst = rounds(shoot())[0]!;
  expect(new Set(burst.shots.map(p => p.targetId)).size).toBe(3);
});

test("六射线首轮按高血分配，三只不足六槽时有靶不空转", () => {
  for (const n of [3, 6]) {
    const { state, fire } = open("volley-rays");
    state.enemies.length = n;
    for (const e of state.enemies) e.hp += 1000;
    const targets = rounds(Array.from({ length: 60 }, fire).flat()).map(r => r.targetId);
    expect(targets).toHaveLength(6);
    expect(targets.slice(0, n)).toEqual(state.enemies.map(e => e.id).reverse());
  }
});

test("贴墙蓝弹偏置缩零，回旋穿墙两程逐墙仅一次，估算首碰清空", () => {
  for (const id of ["whale_gun", "boom_whale"] as const) {
    const { state, fire, battle } = fixed(id, 2);
    const { x, y } = state.player;
    state.obstacles = [{ x1: x - 30, x2: x + 30, y1: y + 16, y2: y + 16,
      id: 900, ownerId: 901, radius: 14, hp: 999, maxHp: 999, ticksLeft: 480, ticksTotal: 480 }];
    const shots = rounds(fire())[0]!.shots;
    if (id === "whale_gun") expect(shots[1]).toMatchObject({ x, y });
    const events: GameEvent[] = [];
    moveProjectiles(battle, events);
    expect(state.projectiles.every(p => !p.estimate)).toBe(true);
    for (let i = 0; i < 120; i++) moveProjectiles(battle, events);
    expect(events.filter(e => e.type === "obstacle_hit")).toHaveLength(id === "whale_gun" ? 2 : 4);
  }
});

test("冷却中短暂出射程即撤销轮换记录，回框后重新可选", () => {
  const { fire, state: s, battle } = open();
  const id = rounds(fire())[0]!.targetId!;
  const e = s.enemies.find(x => x.id === id)!;
  const x = e.x;
  e.x = s.player.x + 500;
  expect(rounds(fire())).toHaveLength(0);
  e.x = x;
  expect(battle.coordination!.rotations.get("whale_gun")!.targets.has(id)).toBe(false);
});

test.each([
  { buy: true, merge: false, tiers: [1, 1, 1, 1, 2, 2], count: 8 },
  { buy: false, merge: true, tiers: [1, 2, 3], count: 6 },
  { buy: true, merge: true, tiers: [4], count: 5 },
])("满槽商店对照及下波发射 $tiers", ({ buy, merge, tiers, count }) => {
  const { engine, state: s, battle, fire } = open("shop-blue");
  const card = engine.getUiSnapshot().shop!.cards[0];
  expect(card).toMatchObject({ price: 28, mergeIntoSlot: 1 });
  if (buy) {
    expect(engine.dispatch({ type: "buy_card", index: 0 }).ok).toBe(true);
    expect(engine.getUiSnapshot().slots[1]!.form).toEqual(card.nextForm);
  }
  if (merge) expect(engine.dispatch({ type: "merge_all" }).ok).toBe(true);
  expect(s.gold).toBe(buy ? 212 : 240);
  const slots = engine.getUiSnapshot().slots.filter(w => !!w);
  expect(slots.map(w => w.tier).sort()).toEqual(tiers);
  expect(slots.reduce((n, w) => n + w.form!.projectileCount, 0)).toBe(count);
  expect(engine.dispatch({ type: "leave_shop" }).ok).toBe(true);
  addEnemy(battle, "popup_bug", { x: s.player.x + 200, y: s.player.y });
  const first = rounds(Array.from({ length: 60 }, fire).flat()).slice(0, tiers.length);
  expect(new Set(first.map(v => v.slot)).size).toBe(tiers.length);
  expect(first.flatMap(v => v.shots)).toHaveLength(count);
});

test("第六步首次接敌与同帧部署按槽号发布，塔射击在后且不改部署槽主靶", () => {
  const { state: s, battle, fire } = open();
  s.weapons.fill(null);
  s.weapons[0] = { weaponId: "whale_gun", tier: 1, cooldownTicks: 0 };
  s.weapons[1] = { weaponId: "mini_turret", tier: 1, cooldownTicks: 0 };
  s.enemies = [];
  initPhases(s);
  expect(Array.from({ length: 5 }, fire).flat()).toEqual([]);
  const enemy = addEnemy(battle, "popup_bug", { x: s.player.x + 180, y: s.player.y });
  enemy.hp = enemy.maxHp = 500;
  const events = fire();
  const tower = s.turrets[0]!;
  expect(events.map(e => e.type)).toEqual(["weapon_fired", "weapon_fired", "turret_fired"]);
  expect(rounds(events).map(v => [v.tick, v.volleyId, v.slot, v.shots[0]!.kind, v.targetId, v.turretId])).toEqual([
    [6, 1, 0, "projectile", enemy.id, undefined],
    [6, 2, 1, "deploy", null, tower.id],
    [6, 3, 1, "projectile", enemy.id, tower.id],
  ]);
  expect(s.weapons[0].lastTargetId).toBe(enemy.id);
  expect(s.weapons[1].lastTargetId).toBeUndefined();
  expect(s.projectiles.map(p => p.shot?.volleyId)).toEqual([1, 3]);
});

test.each(["whale_gun", "boom_whale", "think_ray"] as const)("%s 挂点记录实际主靶", id => {
  const { state: s, fire, target } = fixed(id, 2);
  expect(rounds(fire())[0]!.targetId).toBe(target.id);
  expect(s.weapons[0]!.lastTargetId).toBe(target.id);
});

test("蓝回旋双翼逐步按速度投影，57 步轴程 361 后折返", () => {
  const { state: s, fire, battle } = fixed("boom_whale", 2, 350);
  fire();
  expect(s.projectiles).toHaveLength(2);
  for (let tick = 1; tick <= 57; tick++) {
    moveProjectiles(battle, []);
    for (const shot of s.projectiles) {
      const dx = shot.x - s.player.x, dy = shot.y - s.player.y;
      expect((dx * shot.vx + dy * shot.vy) / 380).toBeCloseTo(380 * tick / 60, 8);
    }
  }
  expect(s.projectiles).toHaveLength(2);
  for (const shot of s.projectiles) {
    expect(shot.returning).toBe(true);
    expect(dist(shot, s.player)).toBeCloseTo(361, 8);
  }
});
