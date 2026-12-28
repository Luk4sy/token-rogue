import { expect, test } from "vitest";
import {
  META_UPGRADE_IDS,
  type GameState,
  type RunConfig,
} from "../contract/types";
import { gameContent } from "../data";
import { createEngine } from "./index";
import { goldAmount } from "./combat";

const idle = { moveX: 0, moveY: 0, pointer: null, dash: false };
const config: RunConfig = {
  seed: 18,
  lastWave: 5,
  levelUpEnabled: false,
  shopAfterLastWave: false,
};
const full = {
  metaBonuses: {
    maxHp: 40,
    damagePct: 30,
    attackSpeedPct: 25,
    moveSpeedPct: 16,
    goldDropPct: 24,
  },
  metaStartGold: 48,
  metaShardBonusPct: 45,
};

function start(overrides: Partial<RunConfig> = {}, content = gameContent) {
  const g = createEngine(content);
  expect(
    g.dispatch({ type: "start_run", config: { ...config, ...overrides } }).ok,
  ).toBe(true);
  return { g, s: g.getState() as GameState };
}

test("正式六项改造的逐级价格、满级总价和效果", () => {
  const defs = META_UPGRADE_IDS.map((id) => gameContent.metaUpgrades![id]);
  expect(defs.map((d) => d.prices)).toEqual([
    [25, 55, 100, 165, 245],
    [30, 65, 120, 195, 290],
    [30, 65, 120, 195, 290],
    [25, 60, 115, 190],
    [30, 70, 130, 210],
    [40, 110, 230],
  ]);
  expect(defs.flatMap((d) => d.prices).reduce((a, b) => a + b, 0)).toBe(3200);
  expect(defs.map((d) => d.perRank)).toEqual([
    { metaBonuses: { maxHp: 8 } },
    { metaBonuses: { damagePct: 6 } },
    { metaBonuses: { attackSpeedPct: 5 } },
    { metaBonuses: { moveSpeedPct: 4 } },
    { metaStartGold: 12 },
    { metaBonuses: { goldDropPct: 8 }, metaShardBonusPct: 15 },
  ]);
  expect(gameContent.shardRules).toEqual({
    perWave: 10,
    killsPerShard: 15,
    perNode: 12,
    perGrok: 25,
    perGemini: 25,
    perGpt: 60,
    victory: 60,
  });
});

test("省略改造与显式零级的战斗、快照和随机流一致", () => {
  const a = start(),
    b = start({ metaBonuses: {}, metaStartGold: 0, metaShardBonusPct: 0 });
  for (let i = 0; i < 180; i++) expect(a.g.step(idle)).toEqual(b.g.step(idle));
  expect(a.g.getUiSnapshot()).toEqual(b.g.getUiSnapshot());
  expect(a.s.rng).toEqual(b.s.rng);
  expect(a.s.player.stats).toEqual(gameContent.hero.baseStats);
});

test("满级按新上限开局，换波保留属性但不重复赠金，暂停重开重新取值", () => {
  const bonuses = structuredClone(full);
  const { g, s } = start(bonuses);
  bonuses.metaBonuses.maxHp = 0;
  expect(s.config?.metaBonuses?.maxHp).toBe(40);
  expect(s.player.stats).toEqual({
    ...gameContent.hero.baseStats,
    ...full.metaBonuses,
    maxHp: 120,
  });
  expect(g.getUiSnapshot()).toMatchObject({
    hud: { hp: 120, maxHp: 120, gold: 48 },
    stats: { moveSpeed: 255, damagePct: 30, attackSpeedPct: 25 },
    result: null,
  });
  expect(s.stats.goldCollected).toBe(0);
  expect(goldAmount(s, 25, 1)).toBe(31);
  s.player.hp = 1;
  s.wave.ticksLeft = 1;
  g.step(idle);
  while (s.phase === "wave_sweep") g.step(idle);
  expect(g.dispatch({ type: "leave_shop" }).ok).toBe(true);
  expect(s).toMatchObject({
    wave: { wave: 2 },
    gold: 48,
    player: { hp: 120, stats: { maxHp: 120 } },
    stats: { goldCollected: 0 },
  });
  expect(g.dispatch({ type: "pause" }).ok).toBe(true);
  expect(g.getUiSnapshot().result).toBeNull();
  expect(g.dispatch({ type: "start_run", config }).ok).toBe(true);
  expect(g.getState()).toMatchObject({
    runId: 2,
    gold: 0,
    player: { hp: 80, stats: gameContent.hero.baseStats },
  });
  expect(g.getUiSnapshot().result).toBeNull();
});

test("阵亡按到达波次和单只双子结算，击杀向下取整，读取不重复计奖", () => {
  const { g, s } = start({ metaShardBonusPct: 15 });
  s.wave.wave = 5;
  s.stats.kills = 29;
  s.stats.nodesCaptured = 2;
  s.stats.killsByEnemy.grok_elite = 1;
  s.stats.killsByEnemy.gemini_twin = 1;
  s.player.hp = 0;
  g.step(idle);
  const end = g.getUiSnapshot();
  expect(end.result).toMatchObject({
    outcome: "gameover",
    shardsEarned: 144,
    shardBreakdown: {
      waves: 50,
      kills: 1,
      nodes: 24,
      grok: 25,
      gemini: 25,
      gpt: 0,
      victory: 0,
      bonus: 19,
    },
  });
  const frozen = structuredClone(s);
  expect(g.step(idle)).toEqual([]);
  expect(g.getUiSnapshot()).toBe(end);
  expect(s).toEqual(frozen);
  expect(
    g.dispatch({ type: "start_run", config: { ...config, ...full } }).ok,
  ).toBe(true);
  expect(g.getUiSnapshot()).toMatchObject({
    runId: 2,
    result: null,
    hud: { hp: 120, gold: 48 },
  });
  expect(g.getState().stats).toMatchObject({ kills: 0, nodesCaptured: 0 });
});

test("五波双杀通关在吸豆结束时按总额一次取整，八项守恒", () => {
  const { g, s } = start(full);
  s.wave.wave = 5;
  s.wave.bossesSpawned = s.wave.bossesExpected = 2;
  s.stats.kills = 375;
  s.stats.nodesCaptured = 3;
  s.stats.killsByEnemy.grok_elite = 1;
  s.stats.killsByEnemy.gemini_twin = 2;
  g.step(idle);
  expect(g.getUiSnapshot().result).toBeNull();
  while (s.phase === "wave_sweep") g.step(idle);
  const result = g.getUiSnapshot().result!;
  expect(result).toMatchObject({
    outcome: "victory",
    clearReason: "bosses_dead",
    goldCollected: 0,
    shardsEarned: 357,
    shardBreakdown: {
      waves: 50,
      kills: 25,
      nodes: 36,
      grok: 25,
      gemini: 50,
      gpt: 0,
      victory: 60,
      bonus: 111,
    },
  });
  expect(Object.values(result.shardBreakdown!).reduce((a, b) => a + b, 0)).toBe(
    result.shardsEarned,
  );
  expect(g.dispatch({ type: "start_run", config }).ok).toBe(true);
  expect(g.getUiSnapshot()).toMatchObject({
    runId: 2,
    result: null,
    hud: { hp: 80, gold: 0 },
  });
});

test("超时胜利等最后商店关闭才结算，半枚向上取整", () => {
  const { g, s } = start({
    lastWave: 1,
    shopAfterLastWave: true,
    metaShardBonusPct: 15,
  });
  s.wave.ticksLeft = 1;
  g.step(idle);
  while (s.phase === "wave_sweep") g.step(idle);
  expect(g.getUiSnapshot().result).toBeNull();
  expect(g.dispatch({ type: "leave_shop" }).ok).toBe(true);
  expect(g.getUiSnapshot().result).toMatchObject({
    clearReason: "timeout",
    shardsEarned: 81,
    shardBreakdown: { bonus: 11 },
  });
});

test("旧内容缺结晶规则时仍可结束游戏，不生成不完整明细", () => {
  const c = structuredClone(gameContent);
  delete c.shardRules;
  delete c.metaUpgrades;
  const { g, s } = start({}, c);
  s.player.hp = 0;
  g.step(idle);
  const result = g.getUiSnapshot().result;
  expect(result?.outcome).toBe("gameover");
  expect(result).not.toHaveProperty("shardsEarned");
  expect(result).not.toHaveProperty("shardBreakdown");
});

test("零养成中途阵亡按实际到达波次和注入的产出表结算", () => {
  const c = structuredClone(gameContent);
  c.shardRules = { ...c.shardRules!, perWave: 7, killsPerShard: 4, perNode: 3 };
  const { g, s } = start({}, c);
  s.wave.wave = 2;
  s.stats.kills = 8;
  s.stats.nodesCaptured = 1;
  s.player.hp = 0;
  g.step(idle);
  expect(g.getUiSnapshot().result).toMatchObject({
    waveReached: 2,
    shardsEarned: 19,
    shardBreakdown: { waves: 14, kills: 2, nodes: 3, victory: 0, bonus: 0 },
  });
});
