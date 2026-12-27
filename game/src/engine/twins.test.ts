import { expect, test } from "vitest";
import { gameContent } from "../data";
import { createEngine } from "./index";
import type { GameState, GameEvent, EnemyState } from "../contract/types";
import { ARENA_WIDTH, ARENA_HEIGHT } from "../contract/types";
const cx = ARENA_WIDTH / 2,
  cy = ARENA_HEIGHT / 2;
const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
function start() {
  const c = structuredClone(gameContent);
  c.hero.startingWeapons = [];
  c.hero.baseStats.maxHp = 10000;
  c.rules.maxAliveEnemies = 0;
  c.waves = [{ ...c.waves[4]!, wave: 1 }];
  const g = createEngine(c);
  g.dispatch({
    type: "start_run",
    config: {
      seed: 3,
      lastWave: 1,
      levelUpEnabled: true,
      shopAfterLastWave: false,
    },
  });
  const s = g.getState() as GameState;
  function until(n: number) {
    const events: GameEvent[] = [];
    while (s.tick < n && s.phase === "playing") events.push(...g.step(idle));
    return events;
  }
  function kill(e: EnemyState) {
    e.hp = 1;
    s.player.x = e.x;
    s.player.y = e.y;
    s.weapons[0] = { weaponId: "think_ray", tier: 1, cooldownTicks: 0 };
    g.step(idle);
    s.weapons[0] = null;
  }
  return { g, s, until, kill };
}
test("同时落地按预警顺序，首发及后续五颗扇形星弹", () => {
  const { s, until } = start();
  until(192);
  const points = s.spawnMarkers.map((m) => [m.x, m.y]);
  expect(
    until(240)
      .filter((e) => e.type === "enemy_spawned")
      .map((e) => [e.x, e.y]),
  ).toEqual(points);
  expect(s.enemies.map((e) => e.bossIndex)).toEqual([0, 1]);
  for (const [tick, index] of [
    [372, 0],
    [504, 1],
    [711, 0],
    [843, 1],
  ] as const) {
    expect(until(tick - 1).some((e) => e.type === "enemy_fired")).toBe(false);
    const boss = s.enemies[index]!;
    expect(
      until(tick)
        .filter((e) => e.type === "enemy_fired")
        .map((e) => e.id),
    ).toEqual([boss.id]);
    const a = Math.atan2(s.player.y - boss.y, s.player.x - boss.x);
    s.projectiles.slice(-5).forEach((q, i) => {
      const angle = a + ((i - 2) * Math.PI) / 12;
      expect(q.vx).toBeCloseTo(210 * Math.cos(angle));
      expect(q.vy).toBeCloseTo(210 * Math.sin(angle));
    });
    expect(s.projectiles.length).toBeGreaterThanOrEqual(5);
  }
});
test("改点延迟时按实际落地编号；只到场一只被杀不通关，幸存者不重排", () => {
  const { s, g, until, kill } = start();
  until(239);
  const [one, two] = s.spawnMarkers;
  Object.assign(s.player, { x: one!.x, y: one!.y });
  expect(until(240)).toContainEqual(
    expect.objectContaining({ type: "enemy_spawned", x: two!.x, y: two!.y }),
  );
  expect(s.enemies[0]?.bossIndex).toBe(0);
  kill(s.enemies[0]!);
  expect(s.phase).toBe("playing");
  expect(s.wave.bossesSpawned).toBe(1);
  until(300);
  expect(g.getUiSnapshot().hud.bosses.map((b) => b.index)).toEqual([1]);
});
function align(y = cy) {
  const a = start();
  a.until(629);
  const { s } = a;
  s.projectiles = [];
  s.player.invulnTicks = s.player.knockbackTicks = 0;
  Object.assign(s.player, { x: cx, y });
  s.enemies.forEach((e, i) => {
    e.x = cx + (i ? 500 : -500);
    e.y = cy;
  });
  return a;
}
test.each([cy, cy + 38, cy + 38.01])(
  "换位 54+21 tick，换位期间开火计时暂停，线段碰撞 y=%f",
  (y) => {
    const { s, until } = align(y);
    const cooldown = s.enemies.map((e) => e.shotCooldownTicks);
    expect(until(630).filter((e) => e.type === "dash_warned")).toHaveLength(1);
    expect(s.telegraphs[0]).toMatchObject({
      x1: cx - 500,
      x2: cx + 500,
      ticksLeft: 54,
    });
    until(683);
    expect(s.enemies.map((e) => e.x)).toEqual([cx - 500, cx + 500]);
    expect(until(684).filter((e) => e.type === "boss_dashed")).toHaveLength(2);
    expect(s.telegraphs).toEqual([]);
    const hits = until(704).filter((e) => e.type === "player_hit");
    expect(hits).toHaveLength(y <= cy + 38 ? 1 : 0);
    expect(s.enemies[0]!.x).toBeCloseTo(cx + 500, 6);
    expect(s.enemies[1]!.x).toBeCloseTo(cx - 500, 6);
    expect(s.enemies.map((e) => e.shotCooldownTicks)).toEqual(cooldown);
    until(1019);
    expect(s.telegraphs).toHaveLength(0);
    until(1020);
    expect(s.telegraphs).toHaveLength(1);
  },
);
test.each([630, 685])(
  "第 %i tick 击杀一只：预警取消、突进冲完，之后每 264 tick 开火",
  (n) => {
    const { s, g, until, kill } = align();
    until(n);
    kill(s.enemies[0]!);
    expect(s.telegraphs).toHaveLength(0);
    expect(g.getUiSnapshot().hud.bosses.map((e) => e.index)).toEqual([1]);
    const survivor = s.enemies[0]!;
    expect(survivor.action).toBe(n === 630 ? "move" : "dash");
    until(704);
    if (n === 685) expect(survivor.x).toBeCloseTo(cx - 500, 5);
    const shots: number[] = [];
    while (s.tick < 1400) {
      const events = g.step(idle);
      if (events.some((e) => e.type === "enemy_fired")) shots.push(s.tick);
      expect(s.telegraphs.length).toBe(0);
    }
    expect(shots[1]! - shots[0]!).toBe(264);
  },
);
test.each([1, 100])(
  "同帧双子全灭与致命星弹优先过波，倒计时剩余 %i tick",
  (left) => {
    const { s, g, until } = start();
    until(240);
    s.wave.ticksLeft = left;
    s.player.hp = 1;
    for (const e of s.enemies) Object.assign(e, { x: cx + 100, y: cy, hp: 1 });
    s.weapons[0] = { weaponId: "think_ray", tier: 4, cooldownTicks: 0 };
    s.projectiles.push({
      id: s.nextEntityId++,
      kind: "enemy_star",
      faction: "enemy",
      x: cx,
      y: cy,
      prevX: cx,
      prevY: cy,
      radius: 8,
      vx: 210,
      vy: 0,
      damage: 12,
      crit: false,
      tier: null,
      sourceWeapon: null,
      ticksLeft: 100,
      hitsLeft: 1,
      hitIds: [],
      returning: false,
    });
    const events = g.step(idle);
    expect(events).toContainEqual(
      expect.objectContaining({ type: "player_hit", hp: 1 }),
    );
    expect(events.filter((e) => e.type === "wave_cleared")).toEqual([
      { type: "wave_cleared", wave: 1, reason: "bosses_dead" },
    ]);
    expect(s.stats.killedBy).toBeNull();
    expect(s.player.hp).toBe(1);
    for (let i = 0; i < 54; i++) g.step(idle);
    expect(g.getUiSnapshot().result).toMatchObject({
      outcome: "victory",
      clearReason: "bosses_dead",
      killedBy: null,
      goldCollected: 100,
    });
  },
);
test("重合换位保持有限数值，重复运行状态与事件相同，超时通关", () => {
  const a = align(),
    b = align();
  for (const x of [a, b]) x.s.enemies[1]!.x = x.s.enemies[0]!.x;
  for (let i = 630; i <= 2754; i++) {
    expect(a.g.step(idle)).toEqual(b.g.step(idle));
    expect(a.s).toEqual(b.s);
    if (i % 50 === 0)
      expect(a.s).toStrictEqual(JSON.parse(JSON.stringify(a.s)));
  }
  expect(a.g.getUiSnapshot().result?.clearReason).toBe("timeout");
});
