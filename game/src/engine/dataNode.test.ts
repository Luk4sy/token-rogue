import { expect, test } from "vitest";
import type { GameEvent, GameState } from "../contract/types";
import { gameContent } from "../data";
import { createEngine } from "./index";
import { random } from "./state";

const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
function setup(wave = 2) {
  const c = structuredClone(gameContent);
  c.hero.startingWeapons = [];
  c.waves = [
    { ...c.waves[wave - 1]!, wave: 1, boss: null, firstSpawnSec: 100 },
  ];
  const g = createEngine(c);
  g.dispatch({
    type: "start_run",
    config: {
      seed: 100,
      lastWave: 1,
      shopAfterLastWave: false,
      levelUpEnabled: true,
    },
  });
  const s = g.getState() as GameState;
  function advance(count: number) {
    const events: GameEvent[] = [];
    while (count-- > 0) events.push(...g.step(idle));
    return events;
  }
  return { s, c, g, advance, p: s.player };
}
test("首波无节点，其余波次奖励和预告时间", () => {
  expect(gameContent.waves.map((w) => w.dataNode)).toEqual([
    null,
    { warnAtSec: 8, baseGold: 25 },
    { warnAtSec: 8, baseGold: 35 },
    { warnAtSec: 10, baseGold: 45 },
    { warnAtSec: 8, baseGold: 50 },
    { warnAtSec: 10, baseGold: 55 },
    { warnAtSec: 8, baseGold: 65 },
    { warnAtSec: 10, baseGold: 70 },
  ]);
  expect(
    setup(1)
      .advance(1500)
      .some((e) => e.type === "node_warned"),
  ).toBe(false);
});
test.each([true, false])(
  "固定采满十二点，按首选区间或最近理想距离选点，存在合格点 %s",
  (preferred) => {
    const { c, s, p, g, advance } = setup(4);
    c.arenaMap!.pois = [];
    if (!preferred) c.rules.dataNode!.spawnDistMin = 10000;
    const rng = { ...s.rng };
    const points = Array.from({ length: 12 }, () => {
      const x = 232 + random(rng, "spawn") * 2536,
        y = 248 + random(rng, "spawn") * 1424;
      return { x, y, d: Math.hypot(p.x - x, p.y - y) };
    });
    const good = points.find((q) => q.d >= 320 && q.d <= 620);
    expect(good).toBeDefined();
    const { x, y } = preferred
      ? good!
      : points.sort((a, b) => Math.abs(a.d - 450) - Math.abs(b.d - 450))[0]!;
    advance(599);
    expect(s.dataNode).toBeNull();
    expect(advance(1)).toContainEqual(
      expect.objectContaining({
        type: "node_warned",
        x,
        y,
        radius: 115,
        warningSec: 1.5,
      }),
    );
    expect(s.rng).toEqual(rng);
    advance(89);
    expect(s.dataNode?.ttlTicks).toBe(1);
    expect(advance(1)).toContainEqual(
      expect.objectContaining({ type: "node_spawned", activeSec: 22 }),
    );
    expect(g.getUiSnapshot().hud.dataNode).toMatchObject({
      state: "active",
      secondsLeft: 22,
      progress: 0,
    });
    advance(1319);
    expect(advance(1)).toContainEqual(
      expect.objectContaining({ type: "node_expired" }),
    );
    expect(s.dataNode).toBeNull();
    expect(advance(200).some((e) => e.type === "node_warned")).toBe(false);
  },
);
test("冲刺到边界计入，离开仅通知一次，宽限后每 tick 减四分之一，重入可再次跨线", () => {
  const { s, p, g, advance } = setup();
  advance(570);
  const n = s.dataNode!;
  n.x = p.x;
  n.y = p.y;
  p.x += n.radius;
  advance(75);
  expect(n.progress).toBe(0.25);
  p.x += 0.01;
  expect(advance(60).filter((e) => e.type === "node_left")).toHaveLength(1);
  expect(n.progressTicks).toBe(75);
  advance(1);
  expect(n.progressTicks).toBe(74.75);
  expect(g.getUiSnapshot().hud.dataNode?.decaying).toBe(true);
  expect(g.step({ ...idle, moveX: -1, dash: true })).toContainEqual(
    expect.objectContaining({ type: "node_progress", milestone: 25 }),
  );
  expect(n.graceTicks).toBe(60);
  expect(n.progressTicks).toBe(75.75);
});
test.each([0, 3, 60])(
  "占满发放金币经验并按缺血量 %i 截断急救，超频到期恢复",
  (missing) => {
    const { s, p, g, advance } = setup();
    advance(570);
    Object.assign(p, { x: s.dataNode!.x, y: s.dataNode!.y });
    p.stats.goldDropPct = 25;
    p.hp -= missing;
    const stats = { ...p.stats };
    const events = advance(300);
    expect(
      events.filter((e) => e.type === "node_progress").map((e) => e.milestone),
    ).toEqual([25, 50, 75]);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "node_captured",
        gold: 31,
        xp: 4,
        heal: Math.min(16, missing),
        overclockSec: 6,
      }),
    );
    expect(p.hp).toBe(80 - Math.max(0, missing - 16));
    expect(s.goldCarry).toBe(2500);
    for (const [kind, count, total] of [
      ["gold", 8, 31],
      ["xp", 3, 4],
    ] as const) {
      const pieces = s.pickups.filter((q) => q.kind === kind);
      expect(pieces).toHaveLength(count);
      expect(pieces.reduce((sum, q) => sum + q.value, 0)).toBe(total);
    }
    expect(p.stats).toEqual(stats);
    expect(g.getUiSnapshot().hud).toMatchObject({
      nodesCaptured: 1,
      dataNode: null,
      overclockSecondsLeft: 6,
      overclockDurationSec: 6,
    });
    expect(g.getUiSnapshot().stats).toMatchObject({
      damagePct: 25,
      attackSpeedPct: 25,
    });
    advance(359);
    expect(p.overclockTicks).toBe(1);
    advance(1);
    expect(p.overclockTotal).toBe(0);
    expect(g.getUiSnapshot().stats).toMatchObject({
      damagePct: 0,
      attackSpeedPct: 0,
    });
  },
);
test("波末清除节点与超频", () => {
  const { s, p, advance } = setup();
  advance(570);
  p.overclockTicks = p.overclockTotal = 360;
  s.wave.ticksLeft = 1;
  advance(1);
  expect(s.phase).toBe("wave_sweep");
  expect(s.dataNode).toBeNull();
  expect([p.overclockTicks, p.overclockTotal]).toEqual([0, 0]);
});

test("按配置顺序筛选异区九点，中心开局只消费一次 spawn 流，地图只复制节点位置与阶段", () => {
  const { s, c, g, advance } = setup();
  const map = c.arenaMap!;
  expect(map.pois.map((q) => q.id)).toEqual([
    "hub",
    "nw",
    "ne",
    "sw",
    "se",
    "north",
    "south",
    "west",
    "east",
  ]);
  const rng = { ...s.rng };
  const { x, y } = map.pois[1 + Math.floor(random(rng, "spawn") * 8)]!;
  advance(480);
  expect(s.rng).toEqual(rng);
  expect(s.dataNode).toMatchObject({ x, y });
  const old = g.getUiSnapshot().hud.minimap!;
  expect(old.node).toEqual({ x, y, id: s.dataNode!.id, state: "warning" });
  advance(90);
  expect(old.node!.state).toBe("warning");
  expect(g.getUiSnapshot().hud.minimap!.node!.state).toBe("active");
  advance(1320);
  expect(g.getUiSnapshot().hud.minimap!.node).toBeNull();
});

test.each([420, 850])(
  "POI 距离 %i 含端点，墙距 160 可用，先排同区和贴墙点",
  (d) => {
    const { s, c, advance } = setup();
    const x = 1500 + d;
    c.arenaMap!.pois = [
      { id: "ok", name: "端点", x, y: 950 },
      { id: "same", name: "同区", x: 1900, y: 1250 },
      { id: "blocked", name: "贴墙", x: x + 1, y: 950 },
    ];
    s.obstacles = [
      {
        id: 42,
        ownerId: 41,
        x1: x + 160,
        x2: x + 160,
        y1: 850,
        y2: 1050,
        hp: 650,
        maxHp: 650,
        radius: 14,
        ticksTotal: 600,
        ticksLeft: 600,
      },
    ];
    advance(480);
    expect(s.dataNode).toMatchObject({ x, y: 950 });
  },
);

test("全拒时下一帧重试，仍只产生一个节点", () => {
  const { s, c, advance } = setup();
  c.enemies.gpt_boss.wall.nodeClearance = 4000;
  s.obstacles = [
    {
      id: 42,
      ownerId: 41,
      x1: 600,
      x2: 600,
      y1: 850,
      y2: 1050,
      hp: 650,
      maxHp: 650,
      radius: 14,
      ticksTotal: 481,
      ticksLeft: 481,
    },
  ];
  advance(480);
  expect(s.dataNode).toBeNull();
  expect(advance(1).map((e) => e.type)).toContain("node_warned");
  expect(advance(1450).some((e) => e.type === "node_warned")).toBe(false);
});

test("四角无异区候选时回退到动态内缩区", () => {
  for (const x of [52, 2948])
    for (const y of [68, 1852]) {
      const { s, c, p, advance } = setup();
      c.arenaMap!.nodeInset = 250;
      Object.assign(p, { x, y });
      const rng = { ...s.rng };
      for (let i = 0; i < 24; i++) random(rng, "spawn");
      advance(480);
      expect(s.rng).toEqual(rng);
      expect(s.dataNode!.x).toBeGreaterThanOrEqual(302);
      expect(s.dataNode!.x).toBeLessThanOrEqual(2698);
      expect(s.dataNode!.y).toBeGreaterThanOrEqual(318);
      expect(s.dataNode!.y).toBeLessThanOrEqual(1602);
    }
});
