import { test, expect } from "vitest";
import type {
  CardIndex,
  GameState,
  GameEvent,
  GameContent,
} from "../contract/types";
import { gameContent } from "../data";
import { createEngine } from "./index";
import { ARENA_WIDTH, ARENA_HEIGHT } from "../contract/types";
const cx = ARENA_WIDTH / 2,
  cy = ARENA_HEIGHT / 2;

const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
function twoWaves(): GameContent {
  const c = structuredClone(gameContent),
    first = c.waves[0]!;
  return {
    ...c,
    waves: [
      { ...first, durationSec: 0.25 },
      { ...first, wave: 2, durationSec: 4 },
    ],
  };
}
function begin(c = twoWaves()) {
  const g = createEngine(c);
  expect(
    g.dispatch({
      type: "start_run",
      config: {
        seed: 26,
        lastWave: 2,
        shopAfterLastWave: false,
        levelUpEnabled: true,
      },
    }).ok,
  ).toBe(true);
  return g;
}
function upgrades() {
  const c = twoWaves();
  c.hero.baseStats.critChance = 75;
  c.upgrades = c.upgrades.filter((u) =>
    ["maxHp", "pickupRadius", "damagePct", "critChance"].includes(u.stat),
  );
  const g = begin(c);
  for (let i = 0; i < 15; i++) g.step(idle);
  const s = g.getState() as GameState;
  s.player.hp = 37;
  s.gold = 500;
  s.goldCarry = 3700;
  s.pickups.push({
    id: s.nextEntityId++,
    x: cx,
    y: cy,
    prevX: cx,
    prevY: cy,
    kind: "xp",
    value: 90,
    attracted: true,
    radius: 0,
  });
  for (let i = 0; i < 54; i++) g.step({ ...idle, moveY: 1, dash: i === 53 });
  return { g, s };
}
test("连升 3 级重抽，抽取去重、暴击出池、选项格式与生命同步增长", () => {
  const { g, s } = upgrades();
  const initial = structuredClone(s);
  expect(g.dispatch({ type: "choose_upgrade", index: 3 as CardIndex })).toEqual(
    { ok: false, reason: "invalid_target" },
  );
  expect(s).toEqual(initial);
  expect(s).toMatchObject({ level: 4, xp: 3, pendingLevelUps: 3 });
  for (let remaining = 3; remaining > 0; remaining--) {
    expect(s.phase).toBe("levelup");
    expect(s.shop).toBeNull();
    expect(s.rng.shop).toBe(initial.rng.shop);
    const view = g.getUiSnapshot().upgrade!;
    expect(view.remaining).toBe(remaining);
    expect(view.options.map((o) => o.stat).sort()).toEqual([
      "damagePct",
      "maxHp",
      "pickupRadius",
    ]);
    for (const o of view.options)
      expect(o.valueText).toBe(
        "+" + o.value + (o.stat === "damagePct" ? "%" : ""),
      );
    const hp = view.options.find((o) => o.stat === "maxHp")!,
      prev = s.player.hp,
      max = s.player.stats.maxHp,
      rng = s.rng.levelup;
    const result = g.dispatch({ type: "choose_upgrade", index: hp.index });
    expect(result.ok && result.events.map((e) => e.type)).toEqual(
      remaining === 1
        ? ["upgrade_chosen", "phase_changed"]
        : ["upgrade_chosen"],
    );
    expect(s.player.hp).toBe(prev + hp.value);
    expect(s.player.stats.maxHp).toBe(max + hp.value);
    if (remaining > 1) expect(s.rng.levelup).not.toBe(rng);
  }
  expect(s.phase).toBe("shop");
  expect(s.rng.shop).not.toBe(initial.rng.shop);
  expect(s.upgradeOptions).toBeNull();
  for (let i = 0; i < 12; i++) {
    expect(s.shop!.cards[2]).not.toHaveProperty("itemId", "crit_hit");
    expect(g.dispatch({ type: "reroll_shop" }).ok).toBe(true);
  }
});
test("跨波保留成长、朝向和统计，重置战场、位置、冷却、血量；末波跳过升级", () => {
  const { g, s } = upgrades();
  for (let i = 0; i < 3; i++) g.dispatch({ type: "choose_upgrade", index: 0 });
  for (const index of [0, 2] as const)
    expect(g.dispatch({ type: "buy_card", index }).ok).toBe(true);
  expect(g.dispatch({ type: "reroll_shop" }).ok).toBe(true);
  const old = structuredClone(s);
  const result = g.dispatch({ type: "leave_shop" });
  expect(result.ok && result.events).toEqual([
    { type: "phase_changed", from: "shop", to: "playing" },
    { type: "wave_started", wave: 2 },
  ]);
  expect(s.player).toEqual({
    ...old.player,
    x: cx,
    y: cy,
    prevX: cx,
    prevY: cy,
    hp: old.player.stats.maxHp,
    moving: false,
    dashTicks: 0,
    dashCooldownTicks: 0,
    dashDirX: 0,
    dashDirY: 0,
    invulnTicks: 0,
    knockbackTicks: 0,
    knockbackDirX: 0,
    knockbackDirY: 0,
  });
  expect(s.weapons).toEqual(
    old.weapons.map(
      (w) =>
        w && {
          ...w,
          cooldownTicks: Math.round(
            old.weapons.findIndex((q) => q?.weaponId === w.weaponId) * 4.8,
          ),
        },
    ),
  );
  for (const k of [
    "items",
    "stats",
    "level",
    "xp",
    "gold",
    "goldCarry",
    "rng",
  ] as const)
    expect(s[k]).toEqual(old[k]);
  for (const k of [
    "enemies",
    "projectiles",
    "spawnMarkers",
    "telegraphs",
    "pickups",
    "turrets",
  ] as const)
    expect(s[k]).toEqual([]);
  expect(s.shop).toBeNull();
  expect(s.wave).toMatchObject({
    wave: 2,
    ticksLeft: 240,
    nextSpawnTicks: 30,
    clearReason: null,
  });
  s.pickups.push({
    id: s.nextEntityId++,
    x: cx,
    y: cy,
    prevX: cx,
    prevY: cy,
    kind: "xp",
    value: 70,
    attracted: true,
    radius: 0,
  });
  g.step(idle);
  expect(s.pendingLevelUps).toBe(1);
  for (let i = 1; i < 294; i++) g.step(idle);
  expect(s).toMatchObject({
    phase: "victory",
    pendingLevelUps: 0,
    shop: null,
    upgradeOptions: null,
  });
});
test("不同升级与商店刷新不改变下一波刷怪", () => {
  function warnings(index: CardIndex) {
    const { g, s } = upgrades();
    for (let i = 0; i < 3; i++) g.dispatch({ type: "choose_upgrade", index });
    if (index === 1) g.dispatch({ type: "reroll_shop" });
    g.dispatch({ type: "leave_shop" });
    const events: GameEvent[] = [];
    for (let i = 0; i < 240; i++) events.push(...g.step(idle));
    return {
      stream: s.rng.spawn,
      points: events
        .filter((e) => e.type === "spawn_warned")
        .map(({ x, y, enemyId }) => [x, y, enemyId]),
    };
  }
  const a = warnings(0);
  expect(a.points.length).toBeGreaterThan(0);
  expect(a).toEqual(warnings(1));
});
test("全武器多波同输入逐步确定且状态为纯 JSON", () => {
  const c = twoWaves();
  c.waves[0]!.durationSec = 5;
  c.hero.startingWeapons = Object.values(c.weapons).map((w) => ({
    weaponId: w.id,
    tier: 4,
  }));
  const a = begin(c),
    b = begin(c);
  for (let i = 0; i < 800; i++) {
    const phase = a.getState().phase;
    if (phase === "victory") break;
    if (phase === "levelup" || phase === "shop") {
      const cmd =
        phase === "shop"
          ? ({ type: "leave_shop" } as const)
          : ({ type: "choose_upgrade", index: 0 } as const);
      expect(a.dispatch(cmd)).toEqual(b.dispatch(cmd));
    } else expect(a.step(idle)).toEqual(b.step(idle));
    const s = a.getState();
    expect(s).toEqual(b.getState());
    expect(s).toStrictEqual(JSON.parse(JSON.stringify(s)));
  }
  expect(a.getState().phase).toBe("victory");
});
