import { test, expect } from "vitest";
import type { GameState, EnemyId } from "../contract/types";
import { gameContent } from "../data";
import { createEngine } from "./index";
import { zoneAt, inside } from "./arena";
import { spawn } from "./movement";
import { randomSpawnBox, spawnBox, inSight } from "./sight";
import { orb } from "./skills";
import { snapshot } from "./snapshot";
import { nextWave, type Frame } from "./state";

const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
function run() {
  const c = structuredClone(gameContent);
  c.hero.startingWeapons = [];
  const g = createEngine(c);
  g.dispatch({
    type: "start_run",
    config: {
      seed: 3,
      lastWave: 8,
      shopAfterLastWave: false,
      levelUpEnabled: true,
    },
  });
  const s = g.getState() as GameState,
    p = s.player;
  s.wave.nextSpawnTicks = 2000;
  const f: Frame = { s, c, events: [] };
  function add(enemyId: EnemyId, x: number, y: number) {
    s.spawnMarkers.push({
      id: s.nextEntityId++,
      enemyId,
      x,
      y,
      ticksLeft: 1,
      ticksTotal: 48,
    });
    spawn(f);
    return s.enemies.at(-1)!;
  }
  return { s, p, c, g, f, add };
}

test("每波从地图中心出发，四角、闭中枢和东南半轴分区", () => {
  const { s, p, c, g, f } = run();
  expect(g.getUiSnapshot().hud.minimap).toMatchObject({
    width: 3000,
    height: 1900,
    zone: "hub",
    player: { x: 1500, y: 950 },
  });
  for (const [x, y, zone] of [
    [52, 68, "nw"],
    [2948, 68, "ne"],
    [52, 1852, "sw"],
    [2948, 1852, "se"],
    [1500, 350, "ne"],
    [700, 950, "sw"],
    [1100, 650, "hub"],
    [1900, 1250, "hub"],
  ] as const) {
    Object.assign(p, { x, y });
    expect(zoneAt(p, c.arenaMap!)).toBe(zone);
    g.step(idle);
    expect(g.getUiSnapshot().hud.minimap).toMatchObject({
      zone,
      player: { x, y },
    });
  }
  nextWave(f);
  expect(s.player).toMatchObject({ x: 1500, y: 950, prevX: 1500, prevY: 950 });
  expect(c.rules.dataNode!.safeZone).toEqual({
    minX: 232,
    maxX: 2768,
    minY: 248,
    maxY: 1672,
  });
});

test("雷达仅复制存活 Boss 和限时道具，旧快照不随移动或消失改变", () => {
  const { f, s, c, add } = run();
  const a = add("gemini_twin", 1800, 900),
    b = add("gemini_twin", 1200, 800);
  add("ad_turret", 1100, 1100);
  b.hp = 0;
  const body = {
    id: 93,
    x: 1290,
    y: 700,
    prevX: 1290,
    prevY: 700,
    radius: 0,
    attracted: false,
  };
  s.pickups.push({ ...body, kind: "gold", value: 10 });
  s.combatDrops = [
    { ...body, id: 94, kind: "drop_bomb", ticksLeft: 1, ticksTotal: 420 },
  ];
  s.spawnMarkers.push({
    id: 95,
    enemyId: "gpt_boss",
    x: 2000,
    y: 950,
    ticksLeft: 2,
    ticksTotal: 48,
  });
  const m = snapshot(f).hud.minimap!;
  expect(Object.keys(m).sort()).toEqual([
    "bosses",
    "drops",
    "height",
    "hub",
    "node",
    "player",
    "width",
    "zone",
  ]);
  expect(m.hub).not.toBe(c.arenaMap!.hub);
  expect(m.bosses).toEqual([
    { id: a.id, enemyId: "gemini_twin", bossIndex: 0, x: 1800, y: 900 },
  ]);
  s.combatDrops = [];
  a.x = 1900;
  expect(snapshot(f).hud.minimap!.drops).toEqual([]);
  expect(m.bosses[0]!.x).toBe(1800);
  expect(m.drops).toEqual([{ id: 94, x: 1290, y: 700, kind: "drop_bomb" }]);
  delete c.arenaMap;
  expect(snapshot(f).hud.minimap).toBeUndefined();
});

test("四角斜向前移只裁交集后沿，首刷及 Boss 取点在裁后框", () => {
  for (const x of [52, 2948])
    for (const y of [68, 1852]) {
      const { s, p, f, c } = run();
      Object.assign(p, { x, y });
      const box = spawnBox(p),
        lead = c.arenaMap!.spawnLead;
      expect(randomSpawnBox(p, lead)).toEqual(box);
      const dx = x === 52 ? 0.6 : -0.6,
        dy = y === 68 ? 0.8 : -0.8;
      Object.assign(p, { moving: true, facingX: dx, facingY: dy });
      const b = randomSpawnBox(p, lead);
      expect((b.minX + b.maxX - box.minX - box.maxX) / 2).toBeCloseTo(100 * dx);
      expect((b.minY + b.maxY - box.minY - box.maxY) / 2).toBeCloseTo(100 * dy);
      s.wave.wave = 6;
      s.wave.ticksLeft =
        s.wave.ticksTotal -
        Math.round(60 * (c.waves[5]!.boss!.atSec - c.rules.spawnWarningSec));
      s.wave.nextSpawnTicks = 1;
      spawn(f);
      expect(s.spawnMarkers.length).toBeGreaterThan(2);
      for (const m of s.spawnMarkers) {
        expect(inside(m, b)).toBe(true);
        expect(inSight(p, m)).toBe(true);
        expect(Math.hypot(m.x - x, m.y - y)).toBeGreaterThanOrEqual(180);
      }
    }
});

test("右冲松键和反向按键直至末帧都向右前移，停步恢复，已预警坐标不随动", () => {
  const { s, p, g, c } = run();
  s.wave.nextSpawnTicks = 1;
  g.step({ ...idle, moveX: 1, dash: true });
  const { x, y } = s.spawnMarkers[0]!;
  const box = () => randomSpawnBox(p, c.arenaMap!.spawnLead);
  while (p.dashTicks) {
    expect(box().minX).toBeCloseTo(p.x - 540 + 200);
    expect(s.spawnMarkers[0]).toMatchObject({ x, y });
    g.step(
      p.dashTicks === 1 || p.dashTicks % 2 ? idle : { ...idle, moveX: -1 },
    );
  }
  expect(box()).toEqual(spawnBox(p));
  g.step({ ...idle, moveX: -1 });
  expect(box().maxX).toBeCloseTo(p.x + 540 - 200);
});

test.each([1, 2])("冷却 %i 炮台挤出右界与反复进出后均需完整18步预告", (cd) => {
  const { g, s, p, add } = run();
  const e = add("ad_turret", 2040, 950);
  add("popup_bug", 2010, 950);
  e.shotCooldownTicks = cd;
  expect(g.step(idle).some((v) => v.type === "enemy_fired")).toBe(false);
  expect(s.projectiles).toHaveLength(0);
  expect(e.x).toBeGreaterThan(2040);
  expect(e.shotCooldownTicks).toBe(18);
  s.enemies = [e];
  expect(
    g.step({ ...idle, moveX: 1 }).some((v) => v.type === "enemy_fired"),
  ).toBe(false);
  expect(e.shotCooldownTicks).toBe(17);
  for (let j = 0; j < 2; j++) {
    p.x = e.x - 550;
    g.step(idle);
    expect(e.shotCooldownTicks).toBe(18);
    p.x = e.x - 530;
    for (let i = 1; i <= 17; i++)
      expect(g.step(idle).some((v) => v.type === "enemy_fired")).toBe(false);
  }
  expect(g.step(idle).some((v) => v.type === "enemy_fired")).toBe(true);
});

test("拾取击退出框后重置炮台开火预告", () => {
  const { g, s, c, add } = run();
  const e = add("ad_turret", 1500, 1150);
  e.shotCooldownTicks = 2;
  e.hp = 500;
  c.rules.combatDrops!.bombMobKnockback = 160;
  s.combatDrops = [
    {
      id: s.nextEntityId++,
      x: 1500,
      y: 950,
      prevX: 1500,
      prevY: 950,
      radius: 0,
      attracted: false,
      kind: "drop_bomb",
      ticksLeft: 2,
      ticksTotal: 420,
    },
  ];
  g.step(idle);
  expect(inSight(s.player, e)).toBe(false);
  expect(e.shotCooldownTicks).toBe(18);
});

test("远离等号及位移后重置，暂停冻结，连续第180步静默释放，Boss、红叉及既有弹丸保留", () => {
  const { s, g, add } = run();
  const mob = add("ad_turret", 2600, 950);
  mob.farTicks = 179;
  g.step(idle);
  expect(mob.farTicks).toBe(0);
  mob.x = 2601;
  mob.farTicks = 179;
  g.step({ ...idle, moveX: 1 });
  expect(mob.farTicks).toBe(0);
  mob.x = 2948;
  const boss = add("grok_elite", 52, 68);
  s.spawnMarkers.push({
    id: s.nextEntityId++,
    enemyId: "fat_slime",
    x: 52,
    y: 1800,
    ticksLeft: 500,
    ticksTotal: 500,
  });
  for (let i = 0; i < 179; i++) g.step(idle);
  expect(mob.farTicks).toBe(179);
  g.dispatch({ type: "pause" });
  g.step(idle);
  expect(mob.farTicks).toBe(179);
  g.dispatch({ type: "resume" });
  orb(s, "gpt_boss", { x: 1750, y: 950 }, 0, 195, 8, 14);
  const b = s.projectiles.at(-1)!;
  const rng = { ...s.rng };
  expect(g.step(idle)).toEqual([]);
  expect(s.rng).toEqual(rng);
  expect(s.enemies).toEqual([boss]);
  expect(s.spawnMarkers[0]!.ticksLeft).toBe(320);
  expect(s.projectiles).toContain(b);
  expect(s.stats.kills).toBe(0);
  expect(s.pickups).toEqual([]);
  expect(s.combatDrops).toEqual([]);
  expect(s.phase).toBe("playing");
});

test("贴边冲刺仍沿锁定方向裁框，静止后恢复整个交集", () => {
  const { s, p, g, c } = run();
  Object.assign(p, { x: 2948, y: 1852 });
  const b = spawnBox(p);
  g.step({ ...idle, moveX: 1, dash: true });
  expect(randomSpawnBox(p, c.arenaMap!.spawnLead)).toEqual({
    ...b,
    minX: b.minX + 200,
  });
  while (s.player.dashTicks > 1) g.step({ ...idle, moveX: -1 });
  expect(randomSpawnBox(p, c.arenaMap!.spawnLead)).toEqual({
    ...b,
    minX: b.minX + 200,
  });
  g.step(idle);
  expect(randomSpawnBox(p, c.arenaMap!.spawnLead)).toEqual(b);
});

function chargedTurret(cooldown: number, y = 1217) {
  const scene = run();
  const { s, p, add } = scene;
  const e = add("ad_turret", 1500, y);
  Object.assign(e, { hp: 500, shotCooldownTicks: cooldown });
  Object.assign(p, { empCharge: 19, empRadius: 250 });
  p.stats.pickupRadius = 350;
  s.pickups.push({
    id: s.nextEntityId++,
    x: p.x,
    y: p.y,
    prevX: p.x,
    prevY: p.y,
    attracted: true,
    radius: 0,
    kind: "xp",
    value: 1,
  });
  return { ...scene, e };
}

test.each([1, 2, 40])(
  "满半径 EMP 推出下界，冷却 %i 不发射，不消耗编号，回框等满剩余预告",
  (cooldown) => {
    const { s, p, g, e } = chargedTurret(cooldown);
    const next = s.nextEntityId;
    const events = g.step(idle);
    expect(e.y).toBeCloseTo(1271.233333);
    expect(events.map((v) => v.type)).toEqual([
      "pickup_collected",
      "emp_triggered",
    ]);
    expect(e.shotCooldownTicks).toBe(Math.max(18, cooldown - 1));
    expect(s.projectiles).toHaveLength(0);
    expect(s.nextEntityId).toBe(next);
    expect(p.hp).toBe(p.stats.maxHp);
    expect(p.empWaveTriggers).toBe(1);
    p.y += 10;
    const remaining = e.shotCooldownTicks;
    for (let i = 1; i < remaining; i++)
      expect(g.step(idle).some((v) => v.type === "enemy_fired")).toBe(false);
    expect(g.step(idle).filter((v) => v.type === "enemy_fired")).toHaveLength(
      1,
    );
    expect(s.projectiles).toHaveLength(1);
  },
);

test("击退仍在视野时炮台只从最终位置发射一次，已有弹与 Boss 弹当帧照常推进", () => {
  const { s, g, e, add } = chargedTurret(1, 1200);
  const boss = add("gpt_boss", 1850, 950);
  boss.shotCooldownTicks = 1;
  orb(s, "grok_elite", { x: 1200, y: 950 }, 0, 195, 8, 14);
  const old = s.projectiles[0]!;
  const events = g.step(idle);
  expect(
    events.filter((v) => v.type === "enemy_fired").map((v) => v.id),
  ).toEqual([boss.id, e.id]);
  expect(old.x).toBeCloseTo(1200 + 195 / 60);
  const volley = s.projectiles.filter((b) => b.sourceEnemy === "gpt_boss");
  expect(volley).toHaveLength(3);
  for (const b of volley) expect(b.x).toBeCloseTo(boss.x - 205 / 60);
  expect(e.shotCooldownTicks).toBe(144);
  const shots = s.projectiles.filter((b) => b.sourceEnemy === "ad_turret");
  expect(shots).toHaveLength(1);
  expect(shots[0]).toMatchObject({ x: e.x, y: e.y, prevY: e.y });
  expect(g.step(idle).some((v) => v.type === "enemy_fired")).toBe(false);
  expect(e.shotCooldownTicks).toBe(143);
  expect(shots[0]!.y).toBeCloseTo(shots[0]!.prevY - 205 / 60);
});

test("EMP 击杀蓄满的炮台不留幽灵弹或误伤，存量敌弹不随来源消失", () => {
  const { s, g, e, p, c } = chargedTurret(1);
  e.hp = 1;
  // 令提前发射的弹恰在本帧命中，防止只在帧末删弹却留下伤害。
  c.enemies.ad_turret.shot.speed = 267 * 60;
  orb(s, "gpt_boss", { x: 1200, y: 950 }, 0, 195, 8, 14);
  const old = s.projectiles[0]!;
  const events = g.step(idle);
  expect(events.filter((v) => v.type === "enemy_killed")).toHaveLength(1);
  expect(
    events.some((v) => v.type === "enemy_fired" || v.type === "player_hit"),
  ).toBe(false);
  expect(s.projectiles).toEqual([old]);
  expect(p.hp).toBe(p.stats.maxHp);
  expect(s.stats.damageTaken).toBe(0);
  expect(s.stats.kills).toBe(1);
});
