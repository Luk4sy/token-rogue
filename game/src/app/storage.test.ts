import { expect, test, vi } from "vitest";
import { META_UPGRADE_IDS, type ResultView } from "../contract/types";
import { createFakeEngine } from "./fake/FakeEngine";
import { previewUpgrades } from "./fake/meta";
import { createMetaStore, META_KEY } from "./storage";

const config = { seed: 3, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true };
const storage = (initial: string | null = null) => {
  let raw = initial;
  return {
    getItem: vi.fn(() => raw),
    setItem: vi.fn((_k: string, v: string) => { raw = v; }),
    removeItem: vi.fn(() => { raw = null; }),
  };
};
const result = (earned: number, runId = 1, phase: ResultView["outcome"] = "victory") => {
  const engine = createFakeEngine(phase);
  engine.dispatch({ type: "start_run", config });
  return { runId, phase, result: { ...engine.getUiSnapshot().result!, shardsEarned: earned } };
};

test("六项逐级购买、满级封顶、下局加成、持久化与全额洗点", () => {
  const db = storage(), store = createMetaStore(previewUpgrades, () => db);
  expect(store.buyMetaUpgrade("meta_hp")).toBe(false);
  expect(store.settle(result(3200))).toBe(true);
  const before = store.getSnapshot();
  for (const id of META_UPGRADE_IDS) {
    for (const price of previewUpgrades[id].prices) {
      const row = store.getSnapshot().upgrades.find(u => u.id === id)!;
      expect(row).toMatchObject({ nextPrice: price, canBuy: true });
      expect(store.buyMetaUpgrade(id)).toBe(true);
    }
    expect(store.buyMetaUpgrade(id)).toBe(false);
  }
  expect(before.save.shards).toBe(3200);
  expect(store.getSnapshot().save.shards).toBe(0);
  const restored = createMetaStore(previewUpgrades, () => db);
  expect(restored.getSnapshot()).toEqual(store.getSnapshot());
  const bonuses = restored.runBonuses();
  expect(bonuses).toEqual({
    metaBonuses: { maxHp: 40, damagePct: 30, attackSpeedPct: 25, moveSpeedPct: 16, goldDropPct: 24 },
    metaStartGold: 48, metaShardBonusPct: 45,
  });
  const engine = createFakeEngine();
  engine.dispatch({ type: "start_run", config: { ...config, ...bonuses } });
  expect(restored.refundMeta()).toBe(true);
  expect(restored.refundMeta()).toBe(false);
  expect(engine.getState()).toMatchObject({ player: { hp: 120, stats: { ...bonuses.metaBonuses, maxHp: 120 } }, gold: 48,
    stats: { goldCollected: 0 }, config: bonuses });
  expect(restored.getSnapshot().save).toMatchObject({ shards: 3200, totalShardsEarned: 3200, victories: 1 });
  expect(restored.runBonuses()).toEqual({ metaBonuses: {}, metaStartGold: 0, metaShardBonusPct: 0 });
});

test("结算按运行时局号去重，旧快照、缺失或非法收益不入账，清档后不补发", () => {
  const db = storage(), store = createMetaStore(previewUpgrades, () => db);
  const notify = vi.fn();
  const stop = store.subscribe(notify);
  const win = result(25);
  expect(store.settle({ ...win, phase: "paused" })).toBe(false);
  expect(store.settle({ ...win, result: { ...win.result, shardsEarned: undefined } })).toBe(false);
  for (const n of [-1, NaN, Infinity, 0.2, Number.MAX_SAFE_INTEGER + 1]) expect(store.settle(result(n))).toBe(false);
  expect(store.settle(win)).toBe(true);
  expect(store.settle(win)).toBe(false);
  expect(store.settle(result(12, 2, "gameover"))).toBe(true);
  expect(store.settle(win)).toBe(false);
  expect(store.getSnapshot().save).toMatchObject({ shards: 37, runsPlayed: 2, victories: 1 });
  expect(db.setItem).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenCalledTimes(2);
  stop();
  expect(store.clearMeta(false)).toBe(false);
  expect(db.removeItem).not.toHaveBeenCalled();
  expect(store.clearMeta(true)).toBe(true);
  expect(db.removeItem).toHaveBeenCalledWith(META_KEY);
  expect(db.getItem()).toBeNull();
  expect(store.settle(result(12, 2, "gameover"))).toBe(false);
  expect(store.getSnapshot().save).toMatchObject({ shards: 0, runsPlayed: 0, victories: 0 });
  expect(store.settle(result(10, 3))).toBe(true);
  expect(notify).toHaveBeenCalledTimes(2);
});

const empty = createMetaStore(previewUpgrades).getSnapshot().save;
test.each(["{", "null", "[]", ...[
  { version: 2 }, { ranks: {} }, { ranks: { ...empty.ranks, meta_hp: 6 } },
  { ranks: { ...empty.ranks, meta_gold: -1 } }, { ranks: { ...empty.ranks, meta_spd: 1.5 } },
  { shards: "1" }, { shards: 25 }, { victories: 1 }, { runsPlayed: -2 },
].map(fields => JSON.stringify({ ...empty, ...fields }))])("异常存档降级且不覆盖原文 %s", raw => {
  const db = storage(raw), store = createMetaStore(previewUpgrades, () => db);
  expect(store.getSnapshot()).toMatchObject({ storage: "invalid", save: empty });
  store.settle(result(25));
  expect(db.getItem()).toBe(raw);
  expect(store.clearMeta(true)).toBe(true);
  expect(store.getSnapshot().storage).toBe("persistent");
});

test("禁用存储、读取受限或配额不足时仍可在本次会话改造", () => {
  const fail = () => { throw Error("blocked"); };
  for (const open of [fail, () => ({ ...storage(), getItem: fail }), () => ({ ...storage(), setItem: fail })]) {
    const store = createMetaStore(previewUpgrades, open);
    expect(store.settle(result(25))).toBe(true);
    expect(store.buyMetaUpgrade("meta_hp")).toBe(true);
    expect(store.getSnapshot()).toMatchObject({ storage: "unavailable", metaBonuses: { maxHp: 8 } });
  }
});

test("清档写入被拒时不报成功，余额仍在", () => {
  const blocked = createMetaStore(previewUpgrades, () => { throw Error("blocked"); });
  blocked.settle(result(25));
  expect(blocked.clearMeta(true)).toBe(false);
  expect(blocked.getSnapshot().save.shards).toBe(25);
  const db = storage();
  db.removeItem.mockImplementation(() => { throw Error("blocked"); });
  const store = createMetaStore(previewUpgrades, () => db);
  store.settle(result(25));
  expect(store.clearMeta(true)).toBe(false);
  expect(store.getSnapshot()).toMatchObject({ storage: "unavailable", save: { shards: 25 } });
});

test.each([["gameover", 35], ["victory-timeout", 118], ["victory", 168]] as const)(
  "假引擎 %s 逐只计双子、阵亡也有收益，最终只舍入一次", (scene, base) => {
    const engine = createFakeEngine(scene);
    engine.dispatch({ type: "start_run", config: { ...config, metaShardBonusPct: 15 } });
    const r = engine.getUiSnapshot().result!;
    expect(r.shardsEarned).toBe(Math.round(base * 115 / 100));
    expect(Object.values(r.shardBreakdown!).reduce((a, b) => a + b, 0)).toBe(r.shardsEarned);
    expect(r.shardBreakdown!.gemini).toBe(scene === "victory" ? 50 : 0);
  },
);
