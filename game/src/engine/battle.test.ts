import { test, expect } from "vitest";
import { gameContent } from "../data";
import { createEngine } from "./index";
import type { GameContent, GameEvent, EnemyState } from "../contract/types";
import { collect, fire, shoot } from "./combat";
import { hurt, move, spawn } from "./movement";
import { fresh, xpNeed, type Frame } from "./state";
import { ARENA_WIDTH, ARENA_HEIGHT, WALKABLE } from "../contract/types";
const cx = ARENA_WIDTH / 2,
  cy = ARENA_HEIGHT / 2;

const idle = { moveX: 0, moveY: 0, pointer: null, dash: false };
const config = {
  seed: 42,
  lastWave: 1,
  levelUpEnabled: false,
  shopAfterLastWave: true,
};
function safe() {
  const c = structuredClone(gameContent);
  c.enemies.popup_bug.contactDamage = 0;
  return c;
}
function begin(c: GameContent = safe(), seed = 42) {
  const g = createEngine(c);
  g.dispatch({ type: "start_run", config: { ...config, seed } });
  return g;
}
function frame(): Frame {
  const c = safe(),
    s = fresh(c, 1, config);
  s.phase = "playing";
  return { s, c, events: [] };
}
function bug(id: number, x = cx, y = cy): EnemyState {
  return {
    id,
    x,
    y,
    prevX: x,
    prevY: y,
    radius: 15,
    hp: 24,
    maxHp: 24,
    enemyId: "popup_bug",
    bossIndex: 0,
    action: "move",
    actionTicks: 0,
    shotCooldownTicks: 0,
    dirX: 0,
    dirY: 0,
    dashSpeed: 0,
    swapCooldownTicks: 0,
  };
}
test("结算秒数向下取整且不含吸豆时间", () => {
  const c = safe();
  c.waves[0]!.durationSec = 1.75;
  const g = begin(c);
  for (let i = 0; i < 105 + 54; i++) g.step(idle);
  expect(g.dispatch({ type: "leave_shop" }).ok).toBe(true);
  expect(g.getUiSnapshot().result?.secondsPlayed).toBe(1);
});

test.each([48, 49])("波末剩余 %i tick 时检查新预警截止时间", (left) => {
  const f = frame();
  f.s.wave.ticksLeft = left;
  f.s.wave.nextSpawnTicks = 1;
  spawn(f);
  expect(f.events.some((e) => e.type === "spawn_warned")).toBe(left > 48);
  expect(f.s.spawnMarkers.length > 0).toBe(left > 48);
});

test.each([48, 49])("波末剩余 %i tick 时检查改点预警截止时间", (left) => {
  const f = frame();
  f.s.wave.ticksLeft = left;
  f.s.spawnMarkers.push({
    id: f.s.nextEntityId++,
    enemyId: "popup_bug",
    x: f.s.player.x,
    y: f.s.player.y,
    ticksLeft: 1,
    ticksTotal: 48,
  });
  spawn(f);
  expect(f.events.some((e) => e.type === "spawn_relocated")).toBe(left > 48);
  expect(f.s.spawnMarkers.map((m) => m.ticksLeft)).toEqual(
    left > 48 ? [48] : [],
  );
});

test("第 1 波从第 30 tick 开始每 57 tick 发起一批预警", () => {
  const g = begin();
  const batches: number[] = [];
  for (let tick = 1; tick <= 1500; tick++) {
    if (g.step(idle).some((event) => event.type === "spawn_warned")) {
      batches.push(tick);
    }
  }
  expect(batches).toEqual(Array.from({ length: 25 }, (_, i) => 30 + 57 * i));
});

test("01 同种子同输入两次完整灰盒逐字段一致", () => {
  const a = begin(),
    b = begin();
  for (let i = 0; i < 1554; i++) {
    const input = {
      ...idle,
      moveX: Math.sin(i / 30),
      moveY: Math.cos(i / 30),
      dash: i % 195 === 0,
    };
    expect(a.step(input)).toEqual(b.step(input));
    expect(a.getState()).toEqual(b.getState());
  }
  for (const type of ["merge_all", "reroll_shop", "leave_shop"] as const) {
    expect(a.dispatch({ type })).toEqual(b.dispatch({ type }));
    expect(a.getState()).toEqual(b.getState());
  }
  expect(a.getState().phase).toBe("victory");
});
test("02 刷新只推进商店随机流", () => {
  const g = begin();
  for (let i = 0; i < 1554; i++) g.step(idle);
  const before = { ...g.getState().rng };
  for (let i = 0; i < 3; i++)
    expect(g.dispatch({ type: "reroll_shop" }).ok).toBe(true);
  expect(g.getState().rng.shop).not.toBe(before.shop);
  expect({ ...g.getState().rng, shop: before.shop }).toEqual(before);
});
test("03 战斗 1500 tick、吸豆 54 tick", () => {
  const g = begin();
  for (let i = 0; i < 1499; i++) g.step(idle);
  expect(g.getState().phase).toBe("playing");
  g.step(idle);
  expect(g.getState().phase).toBe("wave_sweep");
  for (let i = 0; i < 53; i++) g.step(idle);
  expect(g.getState().phase).toBe("wave_sweep");
  g.step(idle);
  expect(g.getState().phase).toBe("shop");
});
test("04 过波与致命伤同帧，保留 1 HP", () => {
  const c = safe();
  c.hero.startingWeapons = [];
  c.enemies.popup_bug.contactDamage = 80;
  const first = begin(c);
  while (first.getState().phase === "playing") first.step(idle);
  expect(first.getState().phase).toBe("gameover");
  const n = first.getState().tick;
  c.waves[0]!.durationSec = n / 60;
  const g = begin(c);
  for (let i = 1; i < n; i++) g.step(idle);
  const events = g.step(idle);
  expect(events).toContainEqual(
    expect.objectContaining({ type: "player_hit", hp: 1 }),
  );
  expect(events.some((e) => e.type === "player_died")).toBe(false);
  expect(g.getState().phase).toBe("wave_sweep");
  expect(g.getState().player.hp).toBe(1);
});
test("05 波末仅结算一次，每次击杀 3 金 2 经验", () => {
  const g = begin(),
    events: GameEvent[] = [];
  for (let i = 0; i < 1600; i++) events.push(...g.step(idle));
  const s = g.getState();
  expect(events.filter((e) => e.type === "wave_cleared")).toHaveLength(1);
  expect(s.stats.kills).toBeGreaterThan(0);
  expect(s.gold).toBe(3 * s.stats.kills);
  expect(s.pickups).toHaveLength(0);
  expect(
    events.reduce(
      (n, e) =>
        e.type === "pickup_collected" && e.kind === "xp" ? n + e.value : n,
      0,
    ),
  ).toBe(2 * s.stats.kills);
});
test("06 千种子走位刷怪安全距离", () => {
  const c = safe();
  const inputs = Array.from({ length: 1554 }, (_, i) => ({
    ...idle,
    moveX: Math.sin(i / 60),
    moveY: Math.cos(i / 60),
    dash: i % 200 === 0,
  }));
  let min = Infinity;
  for (let seed = 0; seed < 1000; seed++) {
    const g = begin(c, seed);
    for (const input of inputs)
      for (const e of g.step(input))
        if (e.type === "enemy_spawned") {
          const p = g.getState().player;
          min = Math.min(min, Math.hypot(e.x - p.x, e.y - p.y));
        }
    expect(g.getState().phase).toBe("shop");
  }
  expect(min).toBeGreaterThanOrEqual(180);
  expect(min).toBeLessThan(Infinity);
}, 60000);
test("07 走进预警点后改点并重新等待 48 tick", () => {
  const g = begin();
  for (let i = 0; i < 1500; i++) {
    const pointer = g.getState().spawnMarkers[0] ?? null;
    const events = g.step({ ...idle, pointer, dash: !!pointer });
    const e = events.find((e) => e.type === "spawn_relocated");
    if (!e) continue;
    const marker = () =>
      g.getState().spawnMarkers.find((m) => m.id === e.markerId);
    expect(marker()?.ticksLeft).toBe(48);
    for (let j = 1; j < 48; j++) g.step(idle);
    expect(marker()?.ticksLeft).toBe(1);
    expect(g.step(idle)).toContainEqual(
      expect.objectContaining({ type: "enemy_spawned", x: e.x, y: e.y }),
    );
    return;
  }
  throw Error("未触发改点");
});
test("08 重叠目标只命中编号小的一只", () => {
  const f = frame();
  f.s.enemies = [bug(5, cx + 20), bug(6, cx + 20)];
  fire(f);
  shoot(f);
  expect(f.s.enemies.map((e) => e.hp)).toEqual([6, 24]);
  expect(f.s.projectiles).toHaveLength(0);
});
test("09 经验曲线与连续升级", () => {
  const f = frame();
  expect([1, 2, 3, 4, 5].map((l) => xpNeed(f.c, l))).toEqual([
    14, 28, 45, 64, 84,
  ]);
  f.s.pickups.push({
    id: 2,
    x: cx,
    y: cy,
    prevX: cx,
    prevY: cy,
    radius: 0,
    kind: "xp",
    value: 42,
    attracted: true,
  });
  collect(f);
  expect(f.s).toMatchObject({ level: 3, xp: 0, pendingLevelUps: 0 });
  expect(f.events.filter((e) => e.type === "level_gained")).toHaveLength(2);
});
test("16 磁铁 20 次击杀金币零头累计", () => {
  const f = frame();
  f.s.player.stats.goldDropPct = f.c.items.big_magnet.effect.goldDropPct!;
  f.s.weapons[1] = null;
  for (let i = 0; i < 20; i++) {
    f.s.enemies.push(bug(100 + i, cx + 20));
    while (f.s.enemies.length) {
      f.s.weapons[0]!.cooldownTicks = 0;
      fire(f);
      shoot(f);
    }
    collect(f);
  }
  expect(f.s.stats.kills).toBe(20);
  expect(f.s.gold).toBe(69);
  expect(f.s.goldCarry).toBe(0);
});
test("19 各阶段状态可 JSON 往返", () => {
  const g = begin();
  const check = (s: ReturnType<typeof g.getState>) => {
    const norm = (v: unknown): unknown =>
      typeof v === "number" && v === 0
        ? 0
        : Array.isArray(v)
          ? v.map(norm)
          : v && typeof v === "object"
            ? Object.fromEntries(
                Object.entries(v).map(([k, x]) => [k, norm(x)]),
              )
            : v;
    expect(JSON.parse(JSON.stringify(s))).toStrictEqual(norm(s));
  };
  for (let i = 0; i < 1554; i++) {
    if (i % 31 === 0) check(g.getState());
    g.step(idle);
  }
  check(g.getState());
  g.dispatch({ type: "leave_shop" });
  check(g.getState());
});
test("同伤害取先出场者，受击后击退和无敌，冲刺免伤", () => {
  const f = frame();
  f.c.enemies.popup_bug.contactDamage = 8;
  f.s.enemies = [bug(4, cx - 10), bug(5, cx + 10)];
  hurt(f);
  expect(f.s.player.hp).toBe(72);
  expect(f.s.player.invulnTicks).toBe(39);
  for (let i = 0; i < 7; i++) {
    move(f, idle);
    hurt(f);
  }
  expect(f.s.player.x).toBeCloseTo(cx + 24);
  expect(f.s.player.hp).toBe(72);
  f.s.player.invulnTicks = 0;
  move(f, { ...idle, dash: true });
  hurt(f);
  expect(f.s.player.hp).toBe(72);
});
test("20 最远角掉落 54 tick 内全部入账", () => {
  const f = frame();
  Object.assign(f.s.player, { x: WALKABLE.minX, y: WALKABLE.minY });
  f.s.pickups.push({
    id: 2,
    x: WALKABLE.maxX,
    y: WALKABLE.maxY,
    prevX: WALKABLE.maxX,
    prevY: WALKABLE.maxY,
    radius: 0,
    kind: "gold",
    value: 91,
    attracted: true,
  });
  for (let i = 54; i > 0; i--) {
    f.s.wave.sweepTicksLeft = i;
    collect(f);
  }
  expect(f.s.pickups).toHaveLength(0);
  expect(f.s.gold).toBe(91);
});
test("22 水炮无命中飞行至第 59 tick 消失", () => {
  const f = frame();
  f.s.enemies = [bug(3, cx + 400)];
  fire(f);
  f.s.enemies = [];
  expect(f.s.projectiles[0]?.ticksLeft).toBe(59);
  for (let i = 0; i < 58; i++) shoot(f);
  expect(f.s.projectiles[0]?.ticksLeft).toBe(1);
  shoot(f);
  expect(f.s.projectiles).toHaveLength(0);
  f.s.enemies = [bug(4, cx + 425)];
  shoot(f);
  expect(f.s.enemies[0]!.hp).toBe(24);
});
test("键盘优先、鼠标停距、冲刺锁向和暂停", () => {
  const g = begin();
  g.step({ ...idle, pointer: { x: cx + 1, y: cy } });
  expect(g.getState().player.x).toBe(cx);
  g.step({ ...idle, pointer: { x: cx - 200, y: cy }, moveX: 1, dash: true });
  for (let i = 0; i < 10; i++) g.step({ ...idle, moveX: -1, dash: true });
  expect(g.getState().player.x).toBeCloseTo(cx + (11 * 220 * 2.6) / 60);
  expect(g.getState().stats.dashCount).toBe(1);
  g.dispatch({ type: "pause" });
  expect(g.step(idle)).toEqual([]);
  expect(g.getState().tick).toBe(12);
  expect(g.dispatch({ type: "resume" }).ok).toBe(true);
});
