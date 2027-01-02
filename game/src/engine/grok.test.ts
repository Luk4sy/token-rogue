import { test, expect } from "vitest";
import { gameContent } from "../data";
import { createEngine } from "./index";
import type { GameState, GameEvent } from "../contract/types";
import { ARENA_WIDTH, ARENA_HEIGHT, WALKABLE } from "../contract/types";
const cx = ARENA_WIDTH / 2,
  cy = ARENA_HEIGHT / 2;

const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
function start() {
  const c = structuredClone(gameContent);
  c.hero.startingWeapons = [];
  c.hero.baseStats.maxHp = 10000;
  c.rules.maxAliveEnemies = 0;
  c.waves = [{ ...c.waves[3]!, wave: 1 }];
  const g = createEngine(c);
  g.dispatch({
    type: "start_run",
    config: {
      seed: 42,
      lastWave: 1,
      shopAfterLastWave: false,
      levelUpEnabled: true,
    },
  });
  const s = g.getState() as GameState;
  const until = (n: number) => {
    const events: GameEvent[] = [];
    while (s.tick < n && s.phase === "playing") events.push(...g.step(idle));
    return events;
  };
  return { g, s, until };
}
test("Grok 绕过杂兵上限，第 252 tick 预警，第 300 tick 进场，HUD 同步", () => {
  const { s, g, until } = start();
  until(251);
  expect(s.spawnMarkers).toHaveLength(0);
  expect(until(252)[0]).toMatchObject({
    type: "spawn_warned",
    enemyId: "grok_elite",
  });
  until(299);
  expect(s.enemies).toHaveLength(0);
  expect(until(300)[0]).toMatchObject({
    type: "enemy_spawned",
    enemyId: "grok_elite",
  });
  expect(s.wave.bossesSpawned).toBe(1);
  expect(g.getUiSnapshot().hud.bosses).toEqual([
    {
      id: s.enemies[0]!.id,
      index: 0,
      activeSkill: null,
      grokEnraged: false,
      bossPhase: "normal",
      bossPhaseSecondsLeft: 0,
      invulnerable: false,
      damageTakenMul: 1,
      name: "暴走女王 Grok",
      enemyId: "grok_elite",
      hp: 4200,
      maxHp: 4200,
    },
  ]);
});
test.each([false, true])(
  "追击 132、预警 51、冲锋 25、硬直 42，锁向并截断（靠墙 %s）",
  (wall) => {
    const { s, g, until } = start();
    until(431);
    const e = s.enemies[0]!;
    expect(e.action).toBe("move");
    e.x = wall ? WALKABLE.maxX - 48 : cx - 200;
    e.y = cy - 80;
    s.player.x = e.x + 30;
    s.player.y = e.y + 10;
    expect(until(432)[0]?.type).toBe("dash_warned");
    const line = s.telegraphs[0]!;
    expect(line.ticksLeft).toBe(51);
    expect(line.width).toBe(60);
    if (wall) expect(line.x2).toBeCloseTo(WALKABLE.maxX);
    else expect(Math.hypot(line.x2 - e.x, line.y2 - e.y)).toBeCloseTo(250);
    expect(s.stats.damageTaken).toBeGreaterThanOrEqual(12);
    s.player.x = cx;
    s.player.y = cy + 220;
    until(482);
    expect(e.action).toBe("aim");
    expect(line.ticksLeft).toBe(1);
    s.player.invulnTicks = 0;
    s.player.knockbackTicks = 0;
    s.player.x = line.x1;
    s.player.y = line.y1;
    const events = g.step(idle);
    expect(events).toContainEqual(
      expect.objectContaining({ type: "player_hit", damage: 22 }),
    );
    expect(s.telegraphs).toHaveLength(0);
    until(507);
    expect(e.action).toBe("dash");
    expect(e.x).toBeCloseTo(line.x2, 3);
    expect(e.y).toBeCloseTo(line.y2, 3);
    until(508);
    expect(e.action).toBe("rest");
    until(549);
    expect(e.action).toBe("rest");
    until(550);
    expect(e.action).toBe("move");
  },
);
test.each([0, 15])(
  "预警期间击杀当帧清红线，掉十枚金币，不提前过波，加成 %i",
  (bonus) => {
    const { g, s, until } = start();
    until(432);
    const e = s.enemies[0]!;
    s.player.x = e.x > cx ? e.x - 250 : e.x + 250;
    s.player.y = e.y;
    s.player.stats.goldDropPct = bonus;
    s.weapons[0] = { weaponId: "think_ray", tier: 1, cooldownTicks: 0 };
    e.hp = 1;
    expect(g.step(idle)).toContainEqual(
      expect.objectContaining({ type: "enemy_killed", enemyId: "grok_elite" }),
    );
    expect(s.telegraphs).toEqual([]);
    expect(s.phase).toBe("playing");
    const coins = s.pickups.filter((q) => q.kind === "gold");
    expect(coins).toHaveLength(10);
    expect(coins.reduce((n, q) => n + q.value, 0)).toBe(bonus ? 92 : 80);
  },
);
test("波末撤走，无击杀掉落；同种子状态事件确定且可 JSON 往返", () => {
  const a = start(),
    b = start();
  for (let n = 1; n <= 2400; n++) {
    const events = a.until(n);
    expect(events).toEqual(b.until(n));
    expect(a.s).toEqual(b.s);
    if (n % 50 === 0)
      expect(a.s).toStrictEqual(JSON.parse(JSON.stringify(a.s)));
    if (n === 2400)
      expect(events.some((e) => e.type === "enemy_killed")).toBe(false);
  }
  expect(a.s.phase).toBe("wave_sweep");
  expect(a.s.enemies).toEqual([]);
  expect(a.s.pickups).toEqual([]);
  expect(a.s.stats.kills).toBe(0);
});
test("55% 狂暴仅一次，追击飞斧、二冲重锁、八片重砸后喘息", () => {
  const { s, g, until } = start();
  until(300);
  const e = s.enemies[0]!;
  Object.assign(e, { hp: 2310, x: cx + 300, y: cy });
  expect(until(301)).toContainEqual(
    expect.objectContaining({ type: "grok_enraged" }),
  );
  expect(g.getUiSnapshot().hud.bosses[0]!.grokEnraged).toBe(true);
  const skill = () => g.getUiSnapshot().hud.bosses[0]!.activeSkill;
  until(347);
  expect(skill()).toBeNull();
  expect(until(348)).toContainEqual(
    expect.objectContaining({
      type: "boss_skill_warned",
      skill: "grok_wave",
      ticksTotal: 48,
    }),
  );
  expect(skill()).toBe("grok_wave");
  until(395);
  expect(skill()).toBe("grok_wave");
  expect(until(396)).toContainEqual(
    expect.objectContaining({
      type: "boss_skill_triggered",
      skill: "grok_wave",
      count: 3,
    }),
  );
  expect(skill()).toBeNull();
  expect(s.projectiles).toHaveLength(3);
  expect(
    s.projectiles.every(
      (b) =>
        b.radius === 12 && b.damage === 15 && b.sourceEnemy === "grok_elite",
    ),
  ).toBe(true);
  s.projectiles = [];
  s.player.invulnTicks = 500;
  until(432);
  expect(e.dashChainLeft).toBe(1);
  until(507);
  s.player.y = cy + 100;
  expect(until(508)).toContainEqual(
    expect.objectContaining({
      type: "boss_skill_warned",
      skill: "grok_dash2",
      ticksTotal: 39,
    }),
  );
  expect(e).toMatchObject({
    action: "aim",
    dashChainLeft: 0,
    bossSkill: "grok_dash2",
  });
  until(547);
  expect(e.action).toBe("dash");
  until(572);
  expect(s.telegraphs[0]).toMatchObject({
    kind: "grok_slam",
    shape: "circle",
    width: 270,
    ticksTotal: 48,
  });
  until(619);
  Object.assign(s.player, { x: e.x + 100, y: e.y, invulnTicks: 0 });
  expect(until(620)).toContainEqual(
    expect.objectContaining({ type: "player_hit", damage: 18 }),
  );
  expect(e).toMatchObject({ action: "rest", actionTicks: 54, dashCount: 1 });
  expect(s.projectiles).toHaveLength(8);
  expect(until(674).some((v) => v.type === "grok_enraged")).toBe(false);
});
test("非狂暴每隔一轮重砸，首次不触发", () => {
  const { s, until } = start();
  until(300);
  const e = s.enemies[0]!;
  Object.assign(e, { action: "dash", actionTicks: 1, x: cx + 100, y: cy });
  until(301);
  expect(e.action).toBe("rest");
  Object.assign(e, { action: "dash", actionTicks: 1 });
  until(302);
  expect(e.bossSkill).toBe("grok_slam");
  until(350);
  expect(s.projectiles).toHaveLength(6);
});
