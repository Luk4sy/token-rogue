import { expect, test } from "vitest";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  SIGHT_HEIGHT,
  SIGHT_WIDTH,
  WALKABLE,
  TICKS_PER_SECOND as Hz,
  type EnemyId,
} from "../contract/types";
import { gameContent as c } from "../data";
import { fresh, random, ticks, type Frame } from "./state";
import { inSight, sightBox, spawnBox } from "./sight";
import { chase, dist, spawn } from "./movement";
import { enemyFire, shoot } from "./combat";

const cx = ARENA_WIDTH / 2,
  cy = ARENA_HEIGHT / 2;
function frame(wave = 1): Frame {
  const s = fresh(c, 1, {
    seed: 79,
    lastWave: 5,
    levelUpEnabled: true,
    shopAfterLastWave: false,
  });
  s.wave.wave = wave;
  s.wave.nextSpawnTicks = 100;
  return { s, c, events: [] };
}
function add(f: Frame, enemyId: EnemyId, offset: number) {
  const { s } = f;
  s.spawnMarkers.push({
    id: s.nextEntityId++,
    enemyId,
    x: cx + offset,
    y: cy,
    ticksLeft: 1,
    ticksTotal: 48,
  });
  spawn(f);
  return s.enemies.at(-1)!;
}

test.each([0, 1, 2])(
  "视野框整体平移，边界按圆心计入，刷怪限制在可走交集 %i",
  (i) => {
    const f = frame(6),
      { s } = f;
    const x = [WALKABLE.minX, cx, WALKABLE.maxX][i]!;
    const y = [WALKABLE.minY, cy, WALKABLE.maxY][i]!;
    Object.assign(s.player, { x, y });
    const minX = ((ARENA_WIDTH - SIGHT_WIDTH) * i) / 2,
      minY = ((ARENA_HEIGHT - SIGHT_HEIGHT) * i) / 2;
    const maxX = minX + SIGHT_WIDTH,
      maxY = minY + SIGHT_HEIGHT;
    expect(sightBox(s.player)).toEqual({ minX, minY, maxX, maxY });
    expect(inSight(s.player, { x: minX, y: maxY })).toBe(true);
    expect(inSight(s.player, { x: maxX, y: minY })).toBe(true);
    expect(inSight(s.player, { x: maxX + 0.01, y: minY })).toBe(false);
    expect(spawnBox(s.player)).toEqual({
      minX: Math.max(minX, WALKABLE.minX),
      minY: Math.max(minY, WALKABLE.minY),
      maxX: Math.min(maxX, WALKABLE.maxX),
      maxY: Math.min(maxY, WALKABLE.maxY),
    });
    s.wave.ticksLeft =
      s.wave.ticksTotal -
      ticks(c.waves[5]!.boss!.atSec - c.rules.spawnWarningSec);
    s.wave.nextSpawnTicks = 1;
    spawn(f);
    expect(
      s.spawnMarkers.filter((m) => m.enemyId === "gemini_twin"),
    ).toHaveLength(2);
    expect(s.spawnMarkers.length).toBeGreaterThan(2);
    for (const m of s.spawnMarkers) {
      expect(inSight(s.player, m)).toBe(true);
      expect(m.x).toBeGreaterThanOrEqual(WALKABLE.minX);
      expect(m.x).toBeLessThanOrEqual(WALKABLE.maxX);
      expect(m.y).toBeGreaterThanOrEqual(WALKABLE.minY);
      expect(m.y).toBeLessThanOrEqual(WALKABLE.maxY);
      expect(dist(s.player, m)).toBeGreaterThanOrEqual(180);
    }
  },
);

test("贴边换点取八个安全候选中最远的点，重新预警", () => {
  const f = frame(),
    { s } = f;
  const x = WALKABLE.minX,
    y = WALKABLE.minY;
  Object.assign(s.player, { x, y });
  s.spawnMarkers.push({
    id: s.nextEntityId++,
    enemyId: "popup_bug",
    x,
    y,
    ticksLeft: 1,
    ticksTotal: 48,
  });
  const rng = { ...s.rng },
    candidates = [];
  while (candidates.length < 8) {
    const q = {
      x: x + random(rng, "spawn") * (SIGHT_WIDTH - x),
      y: y + random(rng, "spawn") * (SIGHT_HEIGHT - y),
    };
    if (dist(q, s.player) >= 180) candidates.push(q);
  }
  candidates.sort((a, b) => dist(b, s.player) - dist(a, s.player));
  spawn(f);
  expect(s.spawnMarkers[0]).toMatchObject({ ...candidates[0], ticksLeft: 48 });
  expect(s.rng.spawn).toBe(rng.spawn);
});

test.each(["ad_turret", "gemini_twin"] as const)(
  "%s 框外倒计时降到 18，进框 18 tick 后开火",
  (id) => {
    const f = frame(),
      e = add(f, id, SIGHT_WIDTH / 2 + 1);
    e.shotCooldownTicks = 19;
    const step = () =>
      enemyFire(f, f.s.nextEntityId, id === "ad_turret" ? id : "boss");
    step();
    step();
    expect(e.shotCooldownTicks).toBe(18);
    e.shotCooldownTicks = 1;
    step();
    expect(e.shotCooldownTicks).toBe(18);
    e.x = cx + SIGHT_WIDTH / 2;
    for (let i = 0; i < 17; i++) step();
    expect(f.s.projectiles).toHaveLength(0);
    step();
    expect(f.s.projectiles).toHaveLength(c.enemies[id].shot.count);
  },
);

test("Grok 框外继续追，进框即瞄准，玩家离开不取消冲锋", () => {
  const f = frame(4),
    e = add(f, "grok_elite", SIGHT_WIDTH / 2 + 1);
  const step = () => chase(f, f.s.nextEntityId);
  e.actionTicks = 1;
  step();
  expect(e).toMatchObject({ action: "move", actionTicks: 1 });
  expect(e.x).toBeCloseTo(cx + SIGHT_WIDTH / 2 + 1 - 253 / Hz);
  step();
  expect(e.action).toBe("aim");
  f.s.player.x = WALKABLE.minX;
  for (let i = 0; i < 51; i++) step();
  expect(e.action).toBe("dash");
  for (let i = 0; i < 25; i++) step();
  expect(e.action).toBe("rest");
});

test("一只双子在框外就等，入框立即换位，离框后仍完成", () => {
  const f = frame(6),
    a = add(f, "gemini_twin", -250),
    b = add(f, "gemini_twin", SIGHT_WIDTH / 2 + 1);
  const step = () => chase(f, f.s.nextEntityId);
  a.swapCooldownTicks = b.swapCooldownTicks = 1;
  step();
  expect([a.swapCooldownTicks, b.swapCooldownTicks]).toEqual([1, 1]);
  expect(f.s.telegraphs).toHaveLength(0);
  const ax = a.x,
    bx = b.x;
  step();
  expect([a.action, b.action]).toEqual(["aim", "aim"]);
  f.s.player.x = WALKABLE.minX;
  for (let i = 0; i < 54 + 21 - 1; i++) step();
  expect(a.x).toBeCloseTo(bx);
  expect(b.x).toBeCloseTo(ax);
});

test.each(["grok_elite", "gemini_twin", "gpt_boss", "popup_bug"] as const)(
  "%s 在 480 边界正常移动，超出时仅 Boss 加速",
  (id) => {
    const f = frame(6),
      e = add(f, id, 480);
    for (const d of [481, 480, 479]) {
      e.x = cx + d;
      chase(f, f.s.nextEntityId);
      const speed =
        d > 480 && id !== "popup_bug" ? 253 : c.enemies[id].moveSpeed;
      expect(e.x).toBeCloseTo(cx + d - speed / Hz);
    }
  },
);

test("敌弹在地图内离主角 900 时保留，下一步超出即移除", () => {
  const f = frame(),
    e = add(f, "ad_turret", 250);
  e.shotCooldownTicks = 1;
  enemyFire(f, f.s.nextEntityId, "ad_turret");
  const b = f.s.projectiles[0]!;
  f.s.player.x = WALKABLE.minX;
  b.x = f.s.player.x + 899;
  b.vx = Hz;
  shoot(f);
  expect(f.s.projectiles).toHaveLength(1);
  shoot(f);
  expect(f.s.projectiles).toHaveLength(0);
});

test.each(["grok_elite", "gemini_twin", "gpt_boss"] as const)(
  "%s 追击不取整，不叠冲刺、击退或狂暴，低速保底",
  (id) => {
    const f = frame(6),
      e = add(f, id, 600);
    if (id === "grok_elite") e.grokEnraged = true;
    Object.assign(f.s.player, { dashTicks: 4, knockbackTicks: 3 });
    for (const pct of [33, -20]) {
      f.s.player.stats.moveSpeedPct = pct;
      const x = e.x;
      chase(f, f.s.nextEntityId);
      expect((x - e.x) * Hz).toBeCloseTo(
        Math.max(240, 220 * (1 + pct / 100) * 1.15),
      );
    }
  },
);

test("红叉正好180不换点，护卫压点保留来源并锁定最后一次坐标", () => {
  const f = frame(),
    { s } = f;
  const marker = {
    id: s.nextEntityId++,
    enemyId: "ad_turret" as const,
    summonerId: 55,
    x: cx + 179,
    y: cy,
    ticksLeft: 1,
    ticksTotal: 48,
  };
  s.spawnMarkers.push(marker);
  spawn(f);
  const { x, y, id } = marker;
  expect(f.events).toContainEqual({
    type: "spawn_relocated",
    markerId: id,
    x,
    y,
  });
  expect(s.spawnMarkers[0]).toMatchObject({
    id,
    summonerId: 55,
    ticksLeft: 48,
  });
  s.player.x = WALKABLE.minX;
  expect(inSight(s.player, marker)).toBe(false);
  for (let i = 0; i < 47; i++) spawn(f);
  expect(s.enemies).toHaveLength(0);
  spawn(f);
  expect(f.events.at(-1)).toMatchObject({ type: "enemy_spawned", x, y });
  s.spawnMarkers.push({
    ...marker,
    id: s.nextEntityId++,
    ticksLeft: 1,
    x: s.player.x + 180,
    y: cy,
  });
  spawn(f);
  expect(f.events.at(-1)).toMatchObject({
    type: "enemy_spawned",
    x: s.player.x + 180,
  });
});
