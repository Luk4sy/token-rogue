import { expect, test } from "vitest";
import type { GameEvent, GameState } from "../contract/types";
import { gameContent } from "../data";
import { createEngine } from "./index";
import { distance, spacing } from "./obstacle";
const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
function start() {
  const c = structuredClone(gameContent);
  c.hero.startingWeapons = [];
  c.rules.maxAliveEnemies = 0;
  c.hero.baseStats.maxHp = 10000;
  c.waves = [{ ...c.waves[7]!, wave: 1 }];
  const g = createEngine(c);
  g.dispatch({
    type: "start_run",
    config: {
      seed: 3,
      lastWave: 1,
      shopAfterLastWave: false,
      levelUpEnabled: true,
    },
  });
  const s = g.getState() as GameState;
  function advance(n: number) {
    const events: GameEvent[] = [];
    for (let i = 0; i < n; i++) events.push(...g.step(idle));
    return events;
  }
  advance(240);
  const e = s.enemies[0]!;
  expect(e).toMatchObject({
    enemyId: "gpt_boss",
    hp: 8800,
    actionTicks: 192,
    gptPhase: 1,
  });
  Object.assign(e, { x: s.player.x + 300, y: s.player.y });
  return { s, g, advance, e, c };
}
test("移动冷却、三弹平行、锁墙后半血切态、后撤与下一轮五弹", () => {
  const { s, g, advance, e } = start();
  expect(advance(108).filter((v) => v.type === "enemy_fired")).toHaveLength(1);
  expect(s.projectiles.map((b) => b.sourceEnemy)).toEqual(
    Array(3).fill("gpt_boss"),
  );
  expect(new Set(s.projectiles.map((b) => b.y)).size).toBe(3);
  for (const b of s.projectiles)
    expect(b).toMatchObject({ vx: -205, vy: 0, damage: 14 });
  s.projectiles = [];
  expect(advance(84)).toContainEqual(
    expect.objectContaining({
      type: "gpt_wall_warned",
      ticksTotal: 60,
      formation: "shield",
    }),
  );
  const lines = structuredClone(s.telegraphs);
  expect(lines).toHaveLength(2);
  expect(spacing(lines[0]!, lines[1]!)).toBeGreaterThanOrEqual(95);
  expect(distance(lines[0]!, e)).toBeCloseTo(90);
  e.hp = 4401;
  s.projectiles.push({
    id: s.nextEntityId++,
    kind: "whale",
    faction: "player",
    x: e.x,
    y: e.y,
    prevX: e.x,
    prevY: e.y,
    radius: 5,
    vx: 0,
    vy: 0,
    damage: 1,
    crit: false,
    tier: 1,
    sourceWeapon: "whale_gun",
    ticksLeft: 3,
    hitsLeft: 1,
    hitIds: [],
    returning: false,
  });
  expect(advance(1).filter((v) => v.type === "gpt_phase_changed")).toHaveLength(
    1,
  );
  expect(g.getUiSnapshot().hud.bosses[0]).toMatchObject({
    hp: 4400,
    gptPhase: 2,
  });
  expect(s.telegraphs).toEqual(lines.map((t) => ({ ...t, ticksLeft: 59 })));
  const events = advance(59);
  expect(events.some((v) => v.type === "gpt_phase_changed")).toBe(false);
  const spawned = events.filter((v) => v.type === "obstacle_spawned");
  expect(spawned.map((v) => v.telegraphId)).toEqual(lines.map((t) => t.id));
  expect(g.getUiSnapshot().hud.obstacleCount).toBe(2);
  expect(e.action).toBe("rest");
  const x = e.x;
  advance(72);
  expect(e.x - x).toBeCloseTo(100);
  expect(spawned[0]!.obstacle.ticksLeft).toBe(480);
  expect(s.obstacles![0]!.ticksLeft).toBe(408);
  expect(e.shotCooldownTicks).toBe(24);
  advance(24);
  expect(s.projectiles).toHaveLength(5);
  for (const [i, b] of s.projectiles.entries()) {
    expect(Math.hypot(b.vx, b.vy)).toBeCloseTo(220);
    expect((Math.atan2(-b.vy, -b.vx) * 180) / Math.PI).toBeCloseTo(
      (i - 2) * 14,
    );
    expect(b.damage).toBe(15);
  }
  expect(advance(168)).toContainEqual(
    expect.objectContaining({
      type: "gpt_wall_warned",
      formation: "intercept",
      ticksTotal: 51,
    }),
  );
  expect(s.telegraphs).toHaveLength(3);
});
test("视野外射击冷却冻结，位置不足允许空批次", () => {
  const { s, c, e, advance } = start();
  e.x = 60;
  e.shotCooldownTicks = 1;
  e.actionTicks = 1;
  c.enemies.gpt_boss.wall.edgeMargin = 1000;
  advance(1);
  expect(e.shotCooldownTicks).toBe(1);
  expect(s.telegraphs).toHaveLength(0);
  advance(60);
  expect(s.obstacles).toEqual([]);
  expect(e.action).toBe("rest");
});
test.each(["击杀", "超时", "阵亡"])(
  "同帧致死弹与%s的血量、死因和奖励",
  (mode) => {
    const { s, e, g, advance } = start();
    advance(252);
    expect(s.obstacles).toHaveLength(2);
    s.player.hp = 1;
    s.projectiles = [
      {
        id: s.nextEntityId++,
        kind: "enemy_orb",
        faction: "enemy",
        sourceEnemy: "gpt_boss",
        x: s.player.x,
        y: s.player.y,
        prevX: s.player.x,
        prevY: s.player.y,
        vx: 0,
        vy: 0,
        radius: 8,
        crit: false,
        damage: 14,
        ticksLeft: 3,
        hitsLeft: 1,
        hitIds: [],
        tier: null,
        sourceWeapon: null,
        returning: false,
      },
    ];
    const kill = mode === "击杀",
      dead = mode === "阵亡";
    if (kill) {
      s.player.stats.damagePct = 100000;
      s.weapons[0] = { weaponId: "think_ray", tier: 4, cooldownTicks: 0 };
    } else if (!dead) s.wave.ticksLeft = 1;
    const events = advance(1);
    expect(events).toContainEqual(
      expect.objectContaining({ type: "player_hit", hp: dead ? 0 : 1 }),
    );
    expect(events.some((x) => x.type === "gpt_phase_changed")).toBe(false);
    expect(s.stats.killedBy).toBe(dead ? "gpt_boss" : null);
    if (!dead) {
      expect(s.obstacles).toEqual([]);
      expect(
        events.filter((x) => x.type === "obstacle_broken").map((v) => v.reason),
      ).toEqual(Array(2).fill(kill ? "boss_dead" : "wave_sweep"));
      advance(54);
    }
    expect(g.getUiSnapshot().result).toMatchObject({
      outcome: dead ? "gameover" : "victory",
      clearReason: dead ? null : kill ? "bosses_dead" : "timeout",
      gptKills: kill ? 1 : 0,
      wallsDestroyed: 0,
      goldCollected: kill ? 120 : 0,
      shardBreakdown: { gpt: kill ? 60 : 0, victory: dead ? 0 : 60 },
    });
  },
);
test("八波真引擎打完七次商店，Grok 和双子击杀不提前结束", () => {
  const c = structuredClone(gameContent);
  c.hero.baseStats.maxHp = 100000;
  c.hero.baseStats.damagePct = 100000;
  c.hero.startingWeapons = [{ weaponId: "think_ray", tier: 4 }];
  c.rules.maxAliveEnemies = 0;
  const g = createEngine(c);
  g.dispatch({
    type: "start_run",
    config: {
      seed: 3,
      lastWave: 8,
      levelUpEnabled: false,
      shopAfterLastWave: false,
    },
  });
  const s = g.getState(),
    shops: number[] = [];
  expect(c.waves.map((w) => w.durationSec)).toEqual([
    25, 30, 35, 40, 40, 45, 45, 55,
  ]);
  for (let i = 0; i < 20000 && s.phase !== "victory"; i++) {
    if (s.phase === "shop") {
      shops.push(s.wave.wave);
      expect(s.wave.clearReason).toBe("timeout");
      g.dispatch({ type: "leave_shop" });
    } else g.step(idle);
  }
  expect(shops).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(g.getUiSnapshot().result).toMatchObject({
    waveReached: 8,
    clearReason: "bosses_dead",
    shardBreakdown: { waves: 80, grok: 25, gemini: 50, gpt: 60, victory: 60 },
  });
});
