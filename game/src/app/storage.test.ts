import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { META_UPGRADE_IDS, type ResultView } from "../contract/types";
import { createFakeEngine } from "./fake/FakeEngine";
import { gameContent } from "../data";
import { createEngine } from "../engine";
import { createMetaStore, EPOCH_KEY, META_KEY } from "./storage";

const upgrades = gameContent.metaUpgrades!;
const config = { seed: 3, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true };
const locks = { request: async (_key: string, _opts: object, fn: () => boolean) => fn() };
beforeEach(() => { vi.stubGlobal("navigator", { locks }); });
afterEach(() => vi.unstubAllGlobals());
const storage = (initial: string | null = null) => {
  const map = new Map<string, string>();
  if (initial !== null) map.set(META_KEY, initial);
  return {
    getItem: vi.fn((key = META_KEY) => map.get(key) ?? null),
    setItem: vi.fn((k: string, v: string) => { map.set(k, v); }),
    removeItem: vi.fn((key: string) => { map.delete(key); }),
  };
};
const result = (earned: number, runId = 1, phase: ResultView["outcome"] = "victory") => {
  const engine = createFakeEngine(phase);
  engine.dispatch({ type: "start_run", config });
  return { runId, phase, result: { ...engine.getUiSnapshot().result!, shardsEarned: earned,
    shardBreakdown: { waves: earned, kills: 0, nodes: 0, grok: 0, gemini: 0, gpt: 0, victory: 0, bonus: 0 } } };
};

test("六项逐级购买、满级封顶、下局加成、持久化与全额洗点", async () => {
  const db = storage(), store = createMetaStore(upgrades, () => db);
  expect(await store.buyMetaUpgrade("meta_hp")).toBe(false);
  expect(await store.settle(result(3200))).toBe(true);
  const before = store.getSnapshot();
  for (const id of META_UPGRADE_IDS) {
    for (const price of upgrades[id].prices) {
      const row = store.getSnapshot().upgrades.find(u => u.id === id)!;
      expect(row).toMatchObject({ nextPrice: price, canBuy: true });
      expect(await store.buyMetaUpgrade(id)).toBe(true);
    }
    expect(await store.buyMetaUpgrade(id)).toBe(false);
  }
  expect(before.save.shards).toBe(3200);
  expect(store.getSnapshot().save.shards).toBe(0);
  const restored = createMetaStore(upgrades, () => db);
  expect(restored.getSnapshot()).toEqual(store.getSnapshot());
  const bonuses = restored.runBonuses();
  expect(bonuses).toEqual({
    metaBonuses: { maxHp: 40, damagePct: 30, attackSpeedPct: 25, moveSpeedPct: 16, goldDropPct: 24 },
    metaStartGold: 48, metaShardBonusPct: 45,
  });
  const engine = createEngine(gameContent);
  engine.dispatch({ type: "start_run", config: { ...config, ...bonuses } });
  expect(await restored.refundMeta()).toBe(true);
  expect(await restored.refundMeta()).toBe(false);
  expect(engine.getState()).toMatchObject({ player: { hp: 120, stats: { ...bonuses.metaBonuses, maxHp: 120 } }, gold: 48,
    stats: { goldCollected: 0 }, config: bonuses });
  expect(restored.getSnapshot().save).toMatchObject({ shards: 3200, totalShardsEarned: 3200, victories: 1 });
  expect(restored.runBonuses()).toEqual({ metaBonuses: {}, metaStartGold: 0, metaShardBonusPct: 0 });
});

test("结算按运行时局号去重，旧快照、缺失或非法收益不入账，清档后不补发", async () => {
  const db = storage(), store = createMetaStore(upgrades, () => db);
  const notify = vi.fn();
  const stop = store.subscribe(notify);
  const win = result(25);
  expect(await store.settle({ ...win, phase: "paused" })).toBe(false);
  expect(await store.settle({ ...win, result: { ...win.result, shardsEarned: undefined } })).toBe(false);
  for (const n of [-1, NaN, Infinity, 0.2, Number.MAX_SAFE_INTEGER + 1]) expect(await store.settle(result(n))).toBe(false);
  expect(await store.settle(win)).toBe(true);
  expect(await store.settle(win)).toBe(false);
  expect(await store.settle(result(12, 2, "gameover"))).toBe(true);
  expect(await store.settle(win)).toBe(false);
  expect(store.getSnapshot().save).toMatchObject({ shards: 37, runsPlayed: 2, victories: 1 });
  expect(db.setItem).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenCalledTimes(2);
  stop();
  expect(await store.clearMeta(false)).toBe(false);
  expect(db.removeItem).not.toHaveBeenCalled();
  expect(await store.clearMeta(true)).toBe(true);
  expect(db.removeItem).toHaveBeenCalledWith(META_KEY);
  expect(db.getItem()).toBeNull();
  expect(await store.settle(result(12, 2, "gameover"))).toBe(false);
  expect(store.getSnapshot().save).toMatchObject({ shards: 0, runsPlayed: 0, victories: 0 });
  expect(await store.settle(result(10, 3))).toBe(true);
  expect(notify).toHaveBeenCalledTimes(2);
});

const empty = createMetaStore(upgrades).getSnapshot().save;
test.each(["{", "null", "[]", ...[
  { version: 2 }, { ranks: {} }, { ranks: { ...empty.ranks, meta_hp: 6 } },
  { ranks: { ...empty.ranks, meta_gold: -1 } }, { ranks: { ...empty.ranks, meta_spd: 1.5 } },
  { shards: "1" }, { shards: 25 }, { victories: 1 }, { runsPlayed: -2 },
].map(fields => JSON.stringify({ ...empty, ...fields }))])("异常存档降级且不覆盖原文 %s", async raw => {
  const db = storage(raw), store = createMetaStore(upgrades, () => db);
  expect(store.getSnapshot()).toMatchObject({ storage: "invalid", save: empty });
  await store.settle(result(25));
  expect(db.getItem()).toBe(raw);
  expect(await store.clearMeta(true)).toBe(false);
  expect(store.getSnapshot().storage).toBe("conflict");
  expect(db.getItem()).toBe(raw);
});

test("禁用存储、读取受限或配额不足时仍可在本次会话改造", async () => {
  const fail = () => { throw Error("blocked"); };
  for (const open of [fail, () => ({ ...storage(), getItem: fail }), () => ({ ...storage(), setItem: fail })]) {
    const store = createMetaStore(upgrades, open);
    expect(await store.settle(result(25))).toBe(true);
    expect(await store.buyMetaUpgrade("meta_hp")).toBe(true);
    expect(store.getSnapshot()).toMatchObject({ storage: "unavailable", metaBonuses: { maxHp: 8 } });
  }
});

test("清档写入被拒时不报成功，余额仍在", async () => {
  const blocked = createMetaStore(upgrades, () => { throw Error("blocked"); });
  await blocked.settle(result(25));
  expect(await blocked.clearMeta(true)).toBe(false);
  expect(blocked.getSnapshot().save.shards).toBe(25);
  const db = storage();
  db.removeItem.mockImplementation(() => { throw Error("blocked"); });
  const store = createMetaStore(upgrades, () => db);
  await store.settle(result(25));
  expect(await store.clearMeta(true)).toBe(false);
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

test("缺明细、错合计、非法项均拒绝，修正同局并发只入账一次", async () => {
  const db = storage(), store = createMetaStore(upgrades, () => db);
  const win = result(168);
  const b = win.result.shardBreakdown;
  const { gpt: _gpt, ...missing } = b;
  for (const shardBreakdown of [undefined, missing as typeof b, { ...b, waves: Number.MAX_SAFE_INTEGER + 1 }, { ...b, bonus: 1 }, { ...b, waves: 169, kills: -1 },
    { ...b, waves: 167.5, kills: 0.5 }, { ...b, waves: NaN }]) {
    expect(await store.settle({ ...win, result: { ...win.result, shardBreakdown } })).toBe(false);
  }
  expect(db.setItem).not.toHaveBeenCalled();
  expect(await Promise.all([store.settle(win), store.settle(win)])).toEqual([true, false]);
  expect(db.setItem).toHaveBeenCalledTimes(1);
});

test("两个标签合并结算，旧价格购买无效，清档前打开的页面不得复活存档", async () => {
  const db = storage(), a = createMetaStore(upgrades, () => db), b = createMetaStore(upgrades, () => db);
  await a.settle(result(168));
  await a.buyMetaUpgrade("meta_hp");
  expect(await b.buyMetaUpgrade("meta_hp")).toBe(false);
  await b.settle(result(35, 1, "gameover"));
  expect(b.getSnapshot().save).toMatchObject({ shards: 178, runsPlayed: 2, ranks: { meta_hp: 1 } });
  expect(await a.clearMeta(true)).toBe(false);
  expect(await a.clearMeta(true)).toBe(true);
  expect(await b.settle(result(35, 2))).toBe(false);
  expect(b.getSnapshot().storage).toBe("conflict");
  expect(db.getItem()).toBeNull();
  expect(await b.clearMeta(true)).toBe(false);
  const fresh = createMetaStore(upgrades, () => db);
  expect(await fresh.settle(result(10))).toBe(true);
  expect(await b.buyMetaUpgrade("meta_gold")).toBe(false);
  expect(fresh.getSnapshot().save.shards).toBe(10);
});

test("旧标签的结算和清档均不能覆盖新版本", async () => {
  const db = storage(), store = createMetaStore(upgrades, () => db);
  const newer = JSON.stringify({ version: 2 });
  db.setItem(META_KEY, newer);
  expect(await store.settle(result(168))).toBe(false);
  expect(await store.clearMeta(true)).toBe(false);
  expect(store.getSnapshot().storage).toBe("conflict");
  expect(db.getItem()).toBe(newer);
});

test.each(["missing", "rejected", "quota"])("锁或写入异常 %s 只用内存，原档不变才可恢复", async failure => {
  const db = storage(), store = createMetaStore(upgrades, () => db);
  if (failure === "quota") db.setItem.mockImplementationOnce(() => { throw Error("quota"); });
  else vi.stubGlobal("navigator", failure === "missing" ? {} : { locks: { request: () => Promise.reject(Error()) } });
  expect(await store.settle(result(168))).toBe(true);
  expect(store.getSnapshot().storage).toBe("unavailable");
  expect(db.getItem()).toBeNull();
  vi.stubGlobal("navigator", { locks });
  expect(await store.buyMetaUpgrade("meta_hp")).toBe(true);
  expect(createMetaStore(upgrades, () => db).getSnapshot()).toMatchObject({
    storage: "persistent", save: { shards: 143, ranks: { meta_hp: 1 } },
  });
});

test("待恢复内存进度不冲掉其他标签的有效写入", async () => {
  const db = storage(), a = createMetaStore(upgrades, () => db), b = createMetaStore(upgrades, () => db);
  db.setItem.mockImplementationOnce(() => { throw Error("quota"); });
  await a.settle(result(50));
  await b.settle(result(70));
  expect(await a.buyMetaUpgrade("meta_hp")).toBe(false);
  expect(a.getSnapshot().storage).toBe("conflict");
  expect(createMetaStore(upgrades, () => db).getSnapshot().save.shards).toBe(70);
});

test("读缓存仍是旧档时，外部新版事件立即阻断清档和结算", async () => {
  const db = storage(), store = createMetaStore(upgrades, () => db);
  await store.settle(result(168));
  const original = db.getItem();
  store.sync({ key: META_KEY, newValue: '{"version":2}' });
  expect(store.getSnapshot()).toMatchObject({ storage: "conflict", unverified: true });
  expect(await store.clearMeta(true)).toBe(false);
  expect(await store.settle(result(35, 2))).toBe(false);
  expect(db.getItem()).toBe(original);
  expect(db.removeItem).not.toHaveBeenCalled();
});

test.each([
  { key: META_KEY, newValue: null },
  { key: null, newValue: null },
  { key: EPOCH_KEY, newValue: "next" },
  { key: EPOCH_KEY, newValue: null },
])("已送达 $key 事件优先于滞后缓存，排队和后续操作均拒绝", async event => {
  const db = storage();
  db.setItem(EPOCH_KEY, "previous");
  const store = createMetaStore(upgrades, () => db);
  await store.settle(result(168));
  const raw = db.getItem();
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  vi.stubGlobal("navigator", { locks: { request: (_: string, _opts: object, run: () => boolean) => waiting.then(run) } });
  const pending = store.settle(result(35, 2));
  store.sync(event);
  release();
  expect(await pending).toBe(false);
  expect(store.getSnapshot().storage).toBe("conflict");
  expect(await store.settle(result(35, 2))).toBe(false);
  expect(await store.buyMetaUpgrade("meta_hp")).toBe(false);
  expect(await store.clearMeta(true)).toBe(false);
  expect(db.getItem()).toBe(raw);
  expect(db.getItem(EPOCH_KEY)).toBe("previous");
  expect(db.removeItem).not.toHaveBeenCalled();
});

test("无关键和相同代次不阻断，清档后重建以新代次入账", async () => {
  const db = storage();
  db.setItem(EPOCH_KEY, "previous");
  const old = createMetaStore(upgrades, () => db);
  await old.settle(result(168));
  old.sync({ key: "preferences", newValue: null });
  old.sync({ key: EPOCH_KEY, newValue: "previous" });
  expect(await old.settle(result(35, 2))).toBe(true);
  expect(old.getSnapshot().save.shards).toBe(203);
  const other = createMetaStore(upgrades, () => db);
  expect(await other.clearMeta(true)).toBe(true);
  old.sync({ key: EPOCH_KEY, newValue: db.getItem(EPOCH_KEY) });
  expect(await old.settle(result(35, 3))).toBe(false);
  const fresh = createMetaStore(upgrades, () => db);
  expect(await fresh.settle(result(35))).toBe(true);
  expect(fresh.getSnapshot().save).toMatchObject({ shards: 35, runsPlayed: 1 });
});
