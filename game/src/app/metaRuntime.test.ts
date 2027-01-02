// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createRuntime, type Runtime } from "./runtime";
import { parseParams } from "./params";
import { META_KEY } from "./storage";
import { previewMap } from "./fake/arena";
import { createRenderer } from "../render";
import { gameContent } from "../data";
import { createEngine } from "../engine";
import type { GameState } from "../contract/types";

const cue = vi.hoisted(() => vi.fn());
const handle = vi.hoisted(() => vi.fn());
vi.mock("../engine", { spy: true });
vi.mock("../audio", () => ({
  createSoundPlayer: () => ({ unlock() {}, destroy() {}, handle, playCue: cue, setMuted() {} }),
}));
vi.mock("../render", () => ({
  createRenderer: vi.fn(() => ({ mount: async () => {}, destroy() {}, render() {}, toArena: () => null })),
}));

const data = new Map<string, string>();
const db = {
  getItem: vi.fn((key: string) => data.get(key) ?? null),
  setItem: vi.fn((key: string, value: string) => data.set(key, value)),
  removeItem: vi.fn((key: string) => data.delete(key)),
};
const runtimes: Runtime[] = [];
beforeEach(() => {
  data.clear();
  vi.stubGlobal("localStorage", db);
  vi.stubGlobal("navigator", { locks: { request: async (_k: string, _opts: object, f: () => boolean) => f() } });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => {
  for (const rt of runtimes.splice(0)) rt.destroy();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
async function mount(query: string) {
  const rt = createRuntime(parseParams(query), document.createElement("div"), {
    onReady() {}, onError(message) { throw Error(message); },
  });
  runtimes.push(rt);
  await Promise.resolve();
  rt.driver.frame(0);
  return rt;
}

test("假通关立即入账，购买只影响下局，战斗和暂停均不能编辑，重开不重复结算", async () => {
  const rt = await mount("?scene=victory&seed=3");
  await vi.waitFor(() => expect(cue.mock.calls).toEqual([["shards_earned"]]));
  expect(handle.mock.calls[0]![0][0].type).toBe("run_started");
  expect(handle.mock.invocationCallOrder[0]!).toBeLessThan(cue.mock.invocationCallOrder[0]!);
  const actions = rt.metaActions!;
  expect(rt.getMeta()?.save).toMatchObject({ shards: 288, runsPlayed: 1, victories: 1 });
  expect(await actions.buyMetaUpgrade("meta_hp")).toBe(true);
  expect(await actions.buyMetaUpgrade("meta_gold")).toBe(true);
  expect(rt.driver.getSnapshot().hud.maxHp).toBe(80);
  rt.startRun();
  expect(rt.driver.getSnapshot().hud).toMatchObject({ maxHp: 88, hp: 88, gold: 12 });
  expect(await actions.buyMetaUpgrade("meta_hp")).toBe(false);
  rt.driver.togglePause();
  expect(await actions.refundMeta()).toBe(false);
  expect(await actions.clearMeta(true)).toBe(false);
  rt.startRun();
  expect(rt.getMeta()?.save).toMatchObject({ shards: 233, runsPlayed: 1 });
  expect(cue.mock.calls).toEqual([["shards_earned"], ["meta_buy"], ["meta_buy"]]);
  expect(db.getItem).not.toHaveBeenCalled();
  expect(db.setItem).not.toHaveBeenCalled();
});

test("洗点仅成功时发一次提示，失败交 UI，清档不发成功音", async () => {
  const rt = await mount("?scene=gameover");
  await vi.waitFor(() => expect(cue.mock.calls).toEqual([["shards_earned"]]));
  const actions = rt.metaActions!;
  expect(await actions.buyMetaUpgrade("meta_hp")).toBe(true);
  expect(await actions.buyMetaUpgrade("meta_hp")).toBe(false);
  expect(await actions.refundMeta()).toBe(true);
  expect(await actions.refundMeta()).toBe(false);
  expect(await actions.clearMeta(true)).toBe(true);
  expect(rt.getMeta()?.settlement?.status).toBe("cleared");
  expect(cue.mock.calls).toEqual([["shards_earned"], ["meta_buy"], ["meta_refund"]]);
});

test.each(["?only=5", "?waves=2", "?engine=fake"])("预览 %s 隔离持久存档", async query => {
  const rt = await mount(query);
  expect(rt.getMeta()?.storage).toBe("memory");
  expect(await rt.metaActions!.clearMeta(true)).toBe(true);
  expect(db.getItem).not.toHaveBeenCalled();
  expect(db.removeItem).not.toHaveBeenCalled();
});

test("完整真引擎入口有 v4 表时读取注入的后端，清档仅移除成长键", async () => {
  const rt = await mount("?seed=3");
  expect(db.getItem).toHaveBeenCalledWith(META_KEY);
  expect(rt.getMeta()?.storage).toBe("persistent");
  expect(await rt.metaActions!.clearMeta(false)).toBe(false);
  expect(db.removeItem).not.toHaveBeenCalled();
  expect(await rt.metaActions!.clearMeta(true)).toBe(true);
  expect(db.removeItem).toHaveBeenCalledWith(META_KEY);
});

function activeState() {
  const engine = vi.mocked(createEngine).mock.results[0]!.value as ReturnType<typeof createEngine>;
  return engine.getState() as GameState;
}

test("旧局锁延迟至重开后才完成，保留两笔入账，只有第二局发出到账音", async () => {
  const rt = await mount("?seed=76");
  const waiting: (() => void)[] = [];
  vi.stubGlobal("navigator", { locks: {
    request: (_k: string, _opts: object, f: () => boolean) =>
      new Promise<boolean>(resolve => waiting.push(() => resolve(f()))),
  } });
  rt.startRun();
  rt.driver.frame(10);
  activeState().player.hp = 0;
  rt.driver.frame(30);
  expect(rt.getMeta()?.settlement).toEqual({ runId: 1, status: "pending" });
  expect(rt.driver.getSnapshot().result?.shardsEarned).toBe(10);
  rt.startRun();
  rt.driver.frame(40);
  expect(rt.getMeta()?.settlement).toBeUndefined();
  waiting.shift()!();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(rt.getMeta()?.save).toMatchObject({ runsPlayed: 1, shards: 10 });
  expect(rt.getMeta()?.settlement).toBeUndefined();
  expect(cue).not.toHaveBeenCalled();
  const state = activeState();
  const finalWave = gameContent.waves.length;
  const finalDef = gameContent.waves[finalWave - 1]!;
  state.wave.wave = finalWave;
  state.wave.bossesSpawned = state.wave.bossesExpected = finalDef.boss?.count ?? 0;
  const isGptFinal = finalDef.boss?.enemyId === "gpt_boss";
  if (isGptFinal) state.stats.killsByEnemy.gpt_boss = 1;
  else state.stats.killsByEnemy.gemini_twin = 2;
  state.stats.kills = 120;
  const expectedRun2Shards = isGptFinal ? 208 : 168;
  for (let i = 1; i <= 120; i++) rt.driver.frame(40 + 20 * i);
  expect(rt.getMeta()?.settlement).toEqual({ runId: 2, status: "pending" });
  expect(rt.driver.getSnapshot().result?.shardsEarned).toBe(expectedRun2Shards);
  expect(rt.driver.getSnapshot().result?.shardBreakdown?.gpt).toBe(isGptFinal ? 60 : 0);
  expect(waiting).toHaveLength(1);
  waiting.shift()!();
  await vi.waitFor(() => expect(rt.getMeta()?.settlement).toEqual({ runId: 2, status: "credited" }));
  expect(rt.getMeta()?.save).toMatchObject({ runsPlayed: 2, shards: 10 + expectedRun2Shards, victories: 1 });
  expect(db.setItem).toHaveBeenCalledTimes(2);
  expect(cue.mock.calls).toEqual([["shards_earned"]]);
});

test.each(["rejected", "quota", "conflict"] as const)("真引擎产出与到账分开，%s 不报成功音", async failure => {
  const rt = await mount("?seed=76");
  rt.startRun();
  rt.driver.frame(10);
  if (failure === "rejected") vi.stubGlobal("navigator", { locks: { request: () => Promise.reject(Error()) } });
  if (failure === "quota") db.setItem.mockImplementationOnce(() => { throw Error("quota"); });
  if (failure === "conflict") data.set(META_KEY, '{"version":2}');
  activeState().player.hp = 0;
  rt.driver.frame(30);
  expect(rt.driver.getSnapshot().result?.shardsEarned).toBe(10);
  await vi.waitFor(() => expect(rt.getMeta()?.settlement?.status).toBe(failure === "conflict" ? "failed" : "session"));
  expect(rt.getMeta()?.save.shards).toBe(failure === "conflict" ? 0 : 10);
  expect(cue).not.toHaveBeenCalled();
});

test("同局错误明细只报一次，更正后入账并提示一次", async () => {
  const rt = await mount("?seed=76");
  const engine = vi.mocked(createEngine).mock.results[0]!.value as ReturnType<typeof createEngine>;
  const original = engine.getUiSnapshot.bind(engine);
  let bad = true;
  vi.spyOn(engine, "getUiSnapshot").mockImplementation(() => {
    const snap = original();
    return bad && snap.result ? { ...snap, result: { ...snap.result, shardBreakdown: undefined } } : snap;
  });
  rt.startRun();
  rt.driver.frame(10);
  activeState().player.hp = 0;
  rt.driver.frame(30);
  const failed = rt.getMeta()?.settlement;
  expect(failed?.status).toBe("failed");
  rt.driver.frame(130);
  expect(rt.getMeta()?.settlement).toBe(failed);
  expect(db.setItem).not.toHaveBeenCalled();
  bad = false;
  rt.driver.frame(230);
  rt.driver.frame(330);
  await vi.waitFor(() => expect(rt.getMeta()?.settlement?.status).toBe("credited"));
  rt.driver.frame(430);
  expect(rt.getMeta()?.save).toMatchObject({ shards: 10, runsPlayed: 1 });
  expect(db.setItem).toHaveBeenCalledOnce();
  expect(cue.mock.calls).toEqual([["shards_earned"]]);
});

test("配额恢复后本局变为已保存，不补发结算音", async () => {
  const rt = await mount("?seed=76");
  rt.startRun();
  rt.driver.frame(10);
  db.setItem.mockImplementationOnce(() => { throw Error("quota"); });
  activeState().wave.wave = 4;
  activeState().player.hp = 0;
  rt.driver.frame(30);
  await vi.waitFor(() => expect(rt.getMeta()?.settlement?.status).toBe("session"));
  expect(await rt.metaActions!.buyMetaUpgrade("meta_hp")).toBe(true);
  expect(rt.getMeta()?.settlement).toEqual({ runId: 1, status: "credited" });
  expect(JSON.parse(data.get(META_KEY)!)).toMatchObject({ totalShardsEarned: 40, shards: 15 });
  expect(cue.mock.calls).toEqual([["meta_buy"]]);
});

test("相同主键的 sessionStorage 删除和清空不影响成长档", async () => {
  const rt = await mount("?seed=76");
  for (const key of [META_KEY, null]) {
    window.dispatchEvent(new StorageEvent("storage", { key, storageArea: window.sessionStorage }));
  }
  expect(rt.getMeta()?.storage).toBe("persistent");
  expect(await rt.metaActions!.clearMeta(true)).toBe(true);
});

test("正式画布接收当前内容的地图，单波沿用正式表，假场景用预览表", async () => {
  const previous = gameContent.arenaMap;
  const map = structuredClone(previewMap);
  map.hub.minX = 1035;
  map.pois[0]!.x = 1435;
  try {
    gameContent.arenaMap = map;
    for (const query of ["", "?only=8", "?scene=big-map&view=art"]) {
      await mount(query);
      expect(vi.mocked(createRenderer).mock.calls.at(-1)?.[0]).toBe(query.includes("scene") ? previewMap : map);
    }
    delete gameContent.arenaMap;
    await mount("");
    expect(vi.mocked(createRenderer).mock.calls.at(-1)?.[0]).toBeUndefined();
  } finally {
    if (previous) gameContent.arenaMap = previous;
    else delete gameContent.arenaMap;
  }
});
