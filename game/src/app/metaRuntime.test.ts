// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createRuntime, type Runtime } from "./runtime";
import { parseParams } from "./params";
import { META_KEY } from "./storage";

vi.mock("../data", async importOriginal => {
  const { gameContent } = await importOriginal<typeof import("../data")>();
  const { previewUpgrades, previewShardRules } = await import("./fake/meta");
  return { gameContent: { ...gameContent, metaUpgrades: previewUpgrades, shardRules: previewShardRules } };
});
vi.mock("../audio", () => ({
  createSoundPlayer: () => ({ unlock() {}, destroy() {}, handle() {}, playCue() {}, setMuted() {} }),
}));
vi.mock("../render", () => ({
  createRenderer: () => ({ mount: async () => {}, destroy() {}, render() {}, toArena: () => null }),
}));

const db = { getItem: vi.fn((): string | null => null), setItem: vi.fn(), removeItem: vi.fn() };
const runtimes: Runtime[] = [];
beforeEach(() => {
  vi.stubGlobal("localStorage", db);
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
  return rt;
}

test("假通关立即入账，购买只影响下局，战斗和暂停均不能编辑，重开不重复结算", async () => {
  const rt = await mount("?scene=victory&seed=3");
  const actions = rt.metaActions!;
  expect(rt.getMeta()?.save).toMatchObject({ shards: 168, runsPlayed: 1, victories: 1 });
  expect(actions.buyMetaUpgrade("meta_hp")).toBe(true);
  expect(actions.buyMetaUpgrade("meta_gold")).toBe(true);
  expect(rt.driver.getSnapshot().hud.maxHp).toBe(80);
  rt.startRun();
  expect(rt.driver.getSnapshot().hud).toMatchObject({ maxHp: 88, hp: 88, gold: 12 });
  expect(actions.buyMetaUpgrade("meta_hp")).toBe(false);
  rt.driver.togglePause();
  expect(actions.refundMeta()).toBe(false);
  expect(actions.clearMeta(true)).toBe(false);
  rt.startRun();
  expect(rt.getMeta()?.save).toMatchObject({ shards: 113, runsPlayed: 1 });
  expect(db.getItem).not.toHaveBeenCalled();
  expect(db.setItem).not.toHaveBeenCalled();
});

test.each(["?only=5", "?waves=2", "?engine=fake"])("预览 %s 隔离持久存档", async query => {
  const rt = await mount(query);
  expect(rt.getMeta()?.storage).toBe("memory");
  expect(rt.metaActions!.clearMeta(true)).toBe(true);
  expect(db.getItem).not.toHaveBeenCalled();
  expect(db.removeItem).not.toHaveBeenCalled();
});

test("完整真引擎入口有 v4 表时读取注入的后端，清档仅移除成长键", async () => {
  const rt = await mount("?seed=3");
  expect(db.getItem).toHaveBeenCalledWith(META_KEY);
  expect(rt.getMeta()?.storage).toBe("persistent");
  expect(rt.metaActions!.clearMeta(false)).toBe(false);
  expect(db.removeItem).not.toHaveBeenCalled();
  expect(rt.metaActions!.clearMeta(true)).toBe(true);
  expect(db.removeItem).toHaveBeenCalledWith(META_KEY);
});
