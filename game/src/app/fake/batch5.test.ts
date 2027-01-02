import { expect, test } from "vitest";
import type { GameState, InputFrame } from "../../contract/types";
import { WALKABLE } from "../../contract/types";
import { parseParams } from "../params";
import { createFakeEngine } from "./FakeEngine";
import { previewMap, pursuitSpeed, zoneAt } from "./arena";
import { stepPlaying, type Battle } from "./battle";
import { pickNodePoint } from "./dataNode";
import { addEnemy } from "./enemies";
import { addPickup, dist, farPoint, inSight, spawnBox, walkableSight } from "./geometry";

const idle: InputFrame = { moveX: 0, moveY: 0, dash: false, pointer: null };
function open(scene: "big-map" | "gpt-rage" | null = null) {
  const engine = createFakeEngine(scene);
  const result = engine.dispatch({ type: "start_run", config: {
    seed: 3, lastWave: 8, shopAfterLastWave: false, levelUpEnabled: true,
  } });
  expect(result.ok).toBe(true);
  const state = engine.getState() as GameState;
  state.weapons.fill(null);
  state.wave.nextSpawnTicks = 10000;
  const step = () => engine.step(idle);
  return { state, engine, step, battle: { state, hpMul: 1, random: () => 0 } as Battle };
}

test("big-map 预览提供独立的小地图快照，仅含玩家、Boss、节点和限时掉落", () => {
  expect(parseParams("?scene=big-map")).toMatchObject({ fakeEngine: true, debugView: true });
  const { engine, state, battle } = open("big-map");
  addEnemy(battle, "popup_bug", state.player);
  const m = engine.getUiSnapshot().hud.minimap!;
  expect(m).toMatchObject({ width: 3000, height: 1900, zone: "hub", player: { x: 1500, y: 950 } });
  expect(m.bosses.map(b => [b.enemyId, b.bossIndex])).toEqual([["gemini_twin", 0], ["gemini_twin", 1]]);
  expect(m.drops.map(d => d.kind)).toEqual(["drop_heal", "drop_shield", "drop_bomb"]);
  expect(m.node?.state).toBe("warning");
  expect(Object.keys(m).sort()).toEqual(["bosses", "drops", "height", "hub", "node", "player", "width", "zone"]);
  const original = structuredClone(m);
  state.player.x = 52;
  state.player.y = 68;
  state.enemies[0]!.x++;
  state.dataNode!.x++;
  state.combatDrops![0]!.x++;
  expect(m).toEqual(original);
  expect(engine.getUiSnapshot().hud.minimap!.zone).toBe("nw");
});

test("九个不同锚点覆盖五区，闭中枢优先，跨区优先点避墙且位于动态安全区", () => {
  const { battle, state } = open();
  const { pois } = previewMap;
  expect(pois).toHaveLength(9);
  expect(new Set(pois.map(p => p.id)).size).toBe(9);
  expect(new Set(pois.map(zoneAt))).toEqual(new Set(["hub", "nw", "ne", "sw", "se"]));
  expect(zoneAt({ x: 1100, y: 1250 })).toBe("hub");
  for (const p of pois) {
    expect(p.x).toBeGreaterThanOrEqual(WALKABLE.minX + 180);
    expect(p.x).toBeLessThanOrEqual(WALKABLE.maxX - 180);
    expect(p.y).toBeGreaterThanOrEqual(WALKABLE.minY + 180);
    expect(p.y).toBeLessThanOrEqual(WALKABLE.maxY - 180);
  }
  expect(pickNodePoint(battle)).toEqual({ x: 850, y: 500 });
  state.obstacles = [{ id: 9, ownerId: 1, x1: 850, x2: 850, y1: 500, y2: 660,
    radius: 14, hp: 650, maxHp: 650, ticksTotal: 480, ticksLeft: 480 }];
  const point = pickNodePoint(battle)!;
  expect(point).toEqual({ x: 2150, y: 500 });
  expect(zoneAt(point)).not.toBe(zoneAt(state.player));
  expect(dist(point, state.player)).toBeGreaterThanOrEqual(420);
  expect(dist(point, state.player)).toBeLessThanOrEqual(850);
});

test.each([[1500, 950], [52, 68], [2948, 1852]])("移动时框中心前移100且不出界 (%i,%i)", (x, y) => {
  const { state, battle } = open();
  const p = state.player;
  Object.assign(p, { x, y, moving: false });
  const b = walkableSight(p);
  expect(spawnBox(p)).toEqual(b);
  for (const angle of [0, Math.PI / 4, Math.PI, 1.5 * Math.PI]) {
    Object.assign(p, { moving: true, facingX: Math.cos(angle), facingY: Math.sin(angle) });
    const a = spawnBox(p);
    expect((a.minX + a.maxX - b.minX - b.maxX) / 2).toBeCloseTo(100 * p.facingX);
    expect((a.minY + a.maxY - b.minY - b.maxY) / 2).toBeCloseTo(100 * p.facingY);
    expect(a.minX >= b.minX && a.maxX <= b.maxX && a.minY >= b.minY && a.maxY <= b.maxY).toBe(true);
    const q = farPoint(battle, 180);
    expect(inSight(p, q)).toBe(true);
    expect(dist(p, q)).toBeGreaterThanOrEqual(180);
  }
});

test("普通红叉首次可见，离屏仍锁定坐标，满48步在原位生成", () => {
  const { state, engine, step } = open();
  state.wave.nextSpawnTicks = 1;
  engine.step({ ...idle, moveX: 1 });
  const { x, y, enemyId, ticksLeft } = state.spawnMarkers[0]!;
  expect(ticksLeft).toBe(48);
  expect(inSight(state.player, { x, y })).toBe(true);
  Object.assign(state.player, { x: 52, y: 68 });
  expect(inSight(state.player, { x, y })).toBe(false);
  for (let i = 0; i < 47; i++) expect(step().some(e => e.type === "enemy_spawned")).toBe(false);
  expect(step()).toContainEqual(expect.objectContaining({ type: "enemy_spawned", x, y, enemyId }));
});

test("远离严格大于1100连续180步才静默释放，等号归零，Boss及红叉保留", () => {
  const { state, step, battle } = open();
  const mob = addEnemy(battle, "ad_turret", { x: 2900, y: 950 });
  const boss = addEnemy(battle, "gpt_boss", { x: 52, y: 68 });
  state.spawnMarkers.push({ id: state.nextEntityId++, enemyId: "popup_bug", x: 52, y: 1800, ticksLeft: 500, ticksTotal: 500 });
  mob.farTicks = 179;
  mob.x = state.player.x + 1100;
  step();
  expect(mob.farTicks).toBe(0);
  mob.x = 2900;
  for (let i = 0; i < 179; i++) step();
  expect(mob.farTicks).toBe(179);
  expect(state.enemies).toContain(mob);
  const kills = state.stats.kills;
  expect(step().some(e => e.type === "enemy_killed" || e.type === "spawn_warned")).toBe(false);
  expect(state.stats.kills).toBe(kills);
  expect(state.pickups).toHaveLength(0);
  expect(state.combatDrops ?? []).toHaveLength(0);
  expect(state.enemies).toEqual([boss]);
  expect(state.spawnMarkers[0]!.ticksLeft).toBe(319);
});

test("落地护卫与杂兵共用槽位，回收不补召，正常刷怪拍才重新占位", () => {
  const { state, battle, step } = open();
  const boss = addEnemy(battle, "gpt_boss", { x: 1840, y: 950 });
  boss.hp = 4400;
  for (let i = 0; i < 58; i++) addEnemy(battle, "popup_bug", { x: 1100, y: 800 + i * 4 });
  step();
  expect(state.spawnMarkers).toHaveLength(1);
  expect(state.spawnMarkers[0]!.summonerId).toBe(boss.id);
  for (let i = 0; i < 48; i++) step();
  const guard = state.enemies.find(e => e.enemyId === "ad_turret")!;
  expect(state.enemies).toHaveLength(60);
  Object.assign(guard, { x: 52, farTicks: 179 });
  const events = step();
  expect(state.enemies).toHaveLength(59);
  expect(state.spawnMarkers).toHaveLength(0);
  expect(events.some(e => e.type === "enemy_killed" || e.type === "spawn_warned")).toBe(false);
  state.wave.nextSpawnTicks = 1;
  step();
  expect(state.spawnMarkers).toHaveLength(1);
  expect(state.spawnMarkers[0]!.summonerId).toBeUndefined();
});

test.each(["grok_elite", "gemini_twin", "gpt_boss"] as const)("%s 只在超过480时按当前步速追击", id => {
  const { state, battle, step } = open();
  state.player.stats.moveSpeedPct = 50;
  expect(pursuitSpeed(480, state.player, 76)).toBe(76);
  const e = addEnemy(battle, id, { x: 2200, y: 950 });
  step();
  expect((2200 - e.x) * 60).toBeCloseTo(330 * 1.15);
  state.player.stats.moveSpeedPct = -20;
  step();
  expect((e.prevX - e.x) * 60).toBeCloseTo(240);
});

test.each([1, 2])("炮台冷却 %i 被挤出右界，当帧禁射，反复回框须重新等满18步", cooldown => {
  const { engine, state, battle, step } = open();
  const turret = addEnemy(battle, "ad_turret", { x: 2040, y: 950 });
  addEnemy(battle, "popup_bug", { x: 2010, y: 950 });
  turret.shotCooldownTicks = cooldown;
  const fired = (events: ReturnType<typeof step>) => events.some(e => e.type === "enemy_fired");
  const first = step();
  expect(turret.x).toBeCloseTo(2040.31667, 4);
  expect(fired(first)).toBe(false);
  expect(state.projectiles).toHaveLength(0);
  expect(turret.shotCooldownTicks).toBe(18);
  state.enemies = [turret];
  expect(fired(engine.step({ ...idle, moveX: 1 }))).toBe(false);
  expect(turret.shotCooldownTicks).toBe(17);
  for (let i = 0; i < 16; i++) expect(fired(step())).toBe(false);
  turret.x = state.player.x + 541;
  expect(fired(step())).toBe(false);
  expect(turret.shotCooldownTicks).toBe(18);
  for (let i = 1; i <= 17; i++) expect(fired(step())).toBe(false);
  expect(fired(step())).toBe(true);
});

test("EMP 最后击退炮台到视野外，取消本步开火，冷却回到18", () => {
  const { state, battle, step } = open();
  state.player.stats.pickupRadius = 350;
  state.player.empCharge = 19;
  const turret = addEnemy(battle, "ad_turret", { x: 1500, y: 1217 });
  turret.hp = turret.maxHp = 126;
  turret.shotCooldownTicks = 1;
  addPickup(battle, state.player, "xp", 1);
  const events = step();
  expect(events.some(e => e.type === "emp_triggered")).toBe(true);
  expect(turret.y).toBeGreaterThan(1270);
  expect(turret.shotCooldownTicks).toBe(18);
  expect(events.some(e => e.type === "enemy_fired")).toBe(false);
  expect(state.projectiles).toHaveLength(0);
});

test("向右冲刺松键、反向输入及末帧仍取右侧候选，停步恢复，旧点不漂移", () => {
  const { battle, state } = open();
  Object.assign(battle, { mode: "normal", maxMobs: 60, bossAwayTicks: null });
  const p = state.player;
  const tick = (input: InputFrame) => {
    state.wave.nextSpawnTicks = 1;
    stepPlaying(battle, input);
    const m = state.spawnMarkers.at(-1)!;
    expect(inSight(p, m)).toBe(true);
    return m;
  };
  const first = tick({ ...idle, moveX: 1, dash: true });
  const locked = { x: first.x, y: first.y };
  expect(first.x).toBeCloseTo(p.x - 340);
  for (let i = 0; i < 10; i++) {
    const m = tick({ ...idle, moveX: i ? -1 : 0 });
    expect(p.x - p.prevX).toBeCloseTo(220 * 2.6 / 60);
    expect(m.x).toBeCloseTo(p.x - 340);
  }
  expect(p.dashTicks).toBe(0);
  expect(tick(idle).x).toBeCloseTo(p.x - 540);
  expect(first).toMatchObject(locked);
  Object.assign(p, { x: WALKABLE.maxX, dashCooldownTicks: 0 });
  const blocked = tick({ ...idle, moveX: 1, dash: true });
  expect(blocked.x).toBe(walkableSight(p).minX + 200);
  for (let i = 0; i < 10; i++) expect(tick(idle).x).toBe(walkableSight(p).minX + 200);
  expect(tick(idle).x).toBe(walkableSight(p).minX);
});

test.each(["battle", "stress"] as const)("%s 移动补豆仍使用完整视野，限时掉落同样不前移", mode => {
  const { battle, state } = open();
  Object.assign(battle, { mode, dropLoop: mode === "battle", dropLoopTicks: 239, bossAwayTicks: null });
  stepPlaying(battle, { ...idle, moveX: 1 });
  const left = walkableSight(state.player).minX;
  expect(state.pickups).toHaveLength(mode === "stress" ? 200 : 6);
  expect(state.pickups.every(p => p.x === left)).toBe(true);
  if (mode === "battle") expect(state.combatDrops).toMatchObject([{ x: left }]);
});

test("新墙落地后炮台被推到右界以外，当步不发射", () => {
  const { state, battle, step } = open();
  const turret = addEnemy(battle, "ad_turret", { x: 2038, y: 950 });
  turret.shotCooldownTicks = 1;
  const boss = addEnemy(battle, "gpt_boss", { x: 1880, y: 950 });
  Object.assign(boss, { action: "aim", actionTicks: 1, bossSkill: "gpt_wall" });
  state.telegraphs = [{ id: state.nextEntityId++, ownerId: boss.id, kind: "gpt_wall",
    x1: 2010, x2: 2010, y1: 870, y2: 1030, width: 28, ticksLeft: 1, ticksTotal: 60 }];
  const events = step();
  expect(turret.x).toBe(2042);
  expect(turret.shotCooldownTicks).toBe(18);
  expect(events.some(e => e.type === "enemy_fired")).toBe(false);
});

test("冲刺末步压点，重选仍使用锁定方向，保留护卫归属", () => {
  const { state, battle } = open();
  Object.assign(battle, { mode: "normal", bossAwayTicks: null });
  Object.assign(state.player, { dashTicks: 1, dashDirX: 1, dashDirY: 0 });
  const id = state.nextEntityId++;
  state.spawnMarkers = [{ id, summonerId: 98, enemyId: "ad_turret", x: 1510, y: 950, ticksLeft: 1, ticksTotal: 48 }];
  const events = stepPlaying(battle, { ...idle, moveX: -1 });
  const marker = state.spawnMarkers[0]!;
  expect(marker.x).toBeCloseTo(state.player.x - 340);
  expect(marker).toMatchObject({ id, summonerId: 98, ticksLeft: 48 });
  expect(events).toContainEqual({ type: "spawn_relocated", markerId: id, x: marker.x, y: marker.y });
});
