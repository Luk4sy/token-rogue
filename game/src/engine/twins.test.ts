import { expect, test } from "vitest";
import { gameContent } from "../data";
import { createEngine } from "./index";
import type { GameState, GameEvent, EnemyState } from "../contract/types";
import { ARENA_WIDTH, ARENA_HEIGHT } from "../contract/types";
const cx = ARENA_WIDTH / 2,
  cy = ARENA_HEIGHT / 2;
const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
function start(legacy = false) {
  const c = structuredClone(gameContent);
  if (legacy) delete c.enemies.gemini_twin.phaseCycle;
  c.hero.startingWeapons = [];
  c.hero.baseStats.maxHp = 10000;
  c.rules.maxAliveEnemies = 0;
  c.waves = [{ ...c.waves[5]!, wave: 1 }];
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
test("同时落地按预警顺序，常规五颗、成神金扇形与紫星环", () => {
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
    [576, 1],
    [594, 0],
    [750, 1],
  ] as const) {
    expect(until(tick - 1).some((e) => e.type === "enemy_fired")).toBe(false);
    const boss = s.enemies[index]!;
    expect(
      until(tick)
        .filter((e) => e.type === "enemy_fired")
        .map((e) => e.id),
    ).toEqual([boss.id]);
    if (index === 1) {
      const step = tick === 576 ? 0 : 1;
      expect(boss.ringRotationStep).toBe(step + 1);
      expect(boss.shotCooldownTicks).toBe(96);
      const shots = s.projectiles.slice(-6);
      expect(shots).toHaveLength(6);
      shots.forEach((q, i) => {
        const angle = ((i * 60 + step * 30) * Math.PI) / 180;
        expect(q.vx).toBeCloseTo(210 * Math.cos(angle));
        expect(q.vy).toBeCloseTo(210 * Math.sin(angle));
      });
      continue;
    }
    const a = Math.atan2(s.player.y - boss.y, s.player.x - boss.x);
    const count = tick === 372 ? 5 : 7,
      speed = count === 5 ? 210 : 230;
    expect(boss.shotCooldownTicks).toBe(count === 5 ? 264 : 180);
    s.projectiles.slice(-count).forEach((q, i) => {
      const angle =
        a + ((i - (count - 1) / 2) * (count === 5 ? 15 : 14) * Math.PI) / 180;
      expect(q.vx).toBeCloseTo(speed * Math.cos(angle));
      expect(q.vy).toBeCloseTo(speed * Math.sin(angle));
    });
    expect(s.projectiles.length).toBeGreaterThanOrEqual(count);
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
function align(y = cy, legacy = false) {
  const a = start(legacy);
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
  "换位 57+21 tick，换位期间开火计时暂停，线段碰撞 y=%f",
  (y) => {
    const { s, until } = align(y);
    const cooldown = s.enemies.map((e) => e.shotCooldownTicks);
    expect(until(630).filter((e) => e.type === "dash_warned")).toHaveLength(1);
    expect(s.telegraphs[0]).toMatchObject({
      x1: cx - 500,
      x2: cx + 500,
      ticksLeft: 57,
    });
    until(686);
    expect(s.enemies.map((e) => e.x)).toEqual([cx - 500, cx + 500]);
    expect(until(687).filter((e) => e.type === "boss_dashed")).toHaveLength(2);
    expect(s.telegraphs).toEqual([]);
    const hits = until(707).filter((e) => e.type === "player_hit");
    expect(hits).toHaveLength(y <= cy + 38 ? 1 : 0);
    expect(s.enemies[0]!.x).toBeCloseTo(cx + 500, 6);
    expect(s.enemies[1]!.x).toBeCloseTo(cx - 500, 6);
    expect(s.enemies.map((e) => e.shotCooldownTicks)).toEqual(cooldown);
    until(1169);
    expect(s.telegraphs).toHaveLength(0);
    until(1170);
    expect(s.telegraphs).toHaveLength(1);
  },
);
test.each([630, 685])(
  "无三态配置时第 %i tick 击杀一只：预警取消、突进冲完，之后每 264 tick 开火",
  (n) => {
    const { s, g, until, kill } = align(cy, true);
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
  "双子全灭仍需撑满，仅超时帧保底过波，倒计时剩余 %i tick",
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
    if (left > 1) {
      expect(s.phase).toBe("gameover");
      expect(s.stats.killedBy).toBe("gemini_twin");
      expect(s.stats.killsByEnemy.gemini_twin).toBe(2);
      return;
    }
    expect(events).toContainEqual(
      expect.objectContaining({ type: "player_hit", hp: 1 }),
    );
    expect(events.filter((e) => e.type === "wave_cleared")).toEqual([
      { type: "wave_cleared", wave: 1, reason: "timeout" },
    ]);
    expect(s.stats.killedBy).toBeNull();
    expect(s.player.hp).toBe(1);
    for (let i = 0; i < 54; i++) g.step(idle);
    expect(g.getUiSnapshot().result).toMatchObject({
      outcome: "victory",
      clearReason: "timeout",
      killedBy: null,
      goldCollected: 110,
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
test("离框依旧同步聚能和切态，每次只通知一次，歇菜冻结开火且不追赶加速", () => {
  const { g, s, until } = start();
  until(419);
  expect(s.enemies.map((e) => e.phaseCharging)).toEqual([false, false]);
  until(420);
  expect(s.enemies.map((e) => e.phaseCharging)).toEqual([true, true]);
  for (const [tick, phase, sec, mul] of [
    [480, "god", 6, 0],
    [840, "burnout", 5.5, 1.5],
    [1170, "normal", 3, 1],
    [1350, "god", 6, 0],
  ] as const) {
    until(tick - 1);
    for (const e of s.enemies) Object.assign(e, { x: 150, y: cy });
    const cd = s.enemies.map((e) => e.shotCooldownTicks);
    expect(until(tick).filter((e) => e.type === "boss_phase_changed")).toEqual([
      expect.objectContaining({
        to: phase,
        durationSec: sec,
        damageTakenMul: mul,
      }),
    ]);
    for (const e of g.getUiSnapshot().hud.bosses)
      expect(e).toMatchObject({
        bossPhase: phase,
        bossPhaseSecondsLeft: sec,
        damageTakenMul: mul,
        invulnerable: phase === "god",
        maxHp: 3600,
      });
    if (phase === "burnout") {
      expect(s.enemies[0]!.x).toBeCloseTo(150 + (78 * 0.35) / 60);
      expect(
        until(1169).filter(
          (e) => e.type === "enemy_fired" || e.type === "dash_warned",
        ),
      ).toEqual([]);
      expect(s.enemies.map((e) => e.shotCooldownTicks)).toEqual(cd);
    }
  }
});
test("强制换位独立于常规冷却，成神结束取消预警或等冲完", () => {
  for (const dash of [false, true]) {
    const { s, until } = align();
    for (const e of s.enemies) e.swapCooldownTicks = 300;
    until(630);
    expect(s.telegraphs).toHaveLength(1);
    if (dash) until(687);
    for (const e of s.enemies) e.bossPhaseTicks = 1;
    if (dash) {
      until(707);
      expect(s.enemies[0]!.x).toBeCloseTo(cx + 500);
      expect(s.enemies[0]!.bossPhase).toBe("god");
    }
    expect(
      until(s.tick + 1).filter((e) => e.type === "boss_phase_changed"),
    ).toHaveLength(1);
    expect(s.telegraphs).toEqual([]);
    for (const e of s.enemies)
      expect(e).toMatchObject({ action: "move", bossPhase: "burnout" });
  }
});
test("单只成神五弹，免疫仍消耗穿透且单只每秒限三次，歇菜按最终伤害取整", () => {
  const { s, until, kill, g } = start();
  until(240);
  kill(s.enemies[0]!);
  until(480);
  const e = s.enemies[0]!;
  Object.assign(e, { x: cx + 250, y: cy });
  Object.assign(s.player, { x: cx, y: cy });
  s.projectiles = [];
  e.shotCooldownTicks = 1;
  until(481);
  expect(s.projectiles).toHaveLength(5);
  expect(e.shotCooldownTicks).toBe(180);
  const bullet = () => ({
    ...s.projectiles[0]!,
    id: s.nextEntityId++,
    faction: "player" as const,
    sourceWeapon: "whale_gun" as const,
    tier: 2 as const,
    x: e.x,
    y: e.y,
    vx: 0,
    vy: 0,
    damage: 11,
    hitsLeft: 2,
    hitIds: [],
    ticksLeft: 2,
  });
  const template = bullet();
  s.projectiles = [];
  const shoot = () => {
    const b = { ...template, id: s.nextEntityId++, x: e.x, y: e.y, hitIds: [] };
    s.projectiles.push(b);
    const events = g.step(idle);
    expect(b).toMatchObject({ hitsLeft: 1, hitIds: [e.id] });
    return events;
  };
  const events = Array.from({ length: 60 }, shoot).flat();
  expect(events.filter((x) => x.type === "enemy_immune")).toHaveLength(3);
  expect(events.some((x) => x.type === "enemy_hit")).toBe(false);
  expect(e.hp).toBe(3600);
  expect(s.stats.damageByWeapon.whale_gun).toBe(0);
  expect(until(840).some((x) => x.type === "dash_warned")).toBe(false);
  expect(shoot()).toContainEqual(
    expect.objectContaining({
      type: "enemy_hit",
      damage: 17,
      vulnerable: true,
    }),
  );
  expect(e.hp).toBe(3600 - 17);
  expect(s.stats.damageByWeapon.whale_gun).toBe(17);
});
test("延迟落地的双子接续首只时钟，首只阵亡后计时不重启", () => {
  const { s, until, kill } = start();
  until(239);
  const marker = s.spawnMarkers[0]!;
  Object.assign(s.player, { x: marker.x, y: marker.y });
  until(240);
  expect(s.enemies).toHaveLength(1);
  until(288);
  expect(s.enemies.map((e) => e.bossPhaseTicks)).toEqual([192, 192]);
  kill(s.enemies[0]!);
  expect(s.enemies).toHaveLength(1);
  until(480);
  expect(s.enemies[0]).toMatchObject({ bossPhase: "god", bossPhaseTicks: 360 });
});
test("成神换位沿线四雷，30 tick 后正交弹；三陨星按预告落地", () => {
  const { s, until } = align();
  until(687);
  expect(s.starMines!.map((m) => m.x)).toEqual([
    cx - 300,
    cx - 100,
    cx + 100,
    cx + 300,
  ]);
  until(716);
  expect(s.starMines![0]!.ticksLeft).toBe(1);
  expect(
    until(717).filter((v) => v.type === "star_mine_detonated"),
  ).toHaveLength(4);
  expect(s.projectiles.slice(-8).map((q) => q.vy)).toEqual([
    185, -185, 185, -185, 185, -185, 185, -185,
  ]);
  until(719);
  Object.assign(s.player, { x: cx, y: cy, invulnTicks: 0, knockbackTicks: 0 });
  expect(until(720)).toContainEqual(
    expect.objectContaining({
      type: "boss_skill_warned",
      skill: "twin_meteor",
      ticksTotal: 57,
    }),
  );
  expect(
    s.telegraphs.filter((t) => t.kind === "twin_meteor" && t.width === 136),
  ).toHaveLength(3);
  until(776);
  s.player.invulnTicks = 0;
  const landed = until(777);
  expect(
    landed.filter(
      (v) => v.type === "boss_skill_triggered" && v.skill === "twin_meteor",
    ),
  ).toHaveLength(1);
  expect(landed).toContainEqual(
    expect.objectContaining({ type: "player_hit", damage: 16 }),
  );
});
