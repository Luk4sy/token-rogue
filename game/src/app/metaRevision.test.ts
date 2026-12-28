import { afterEach, expect, test, vi } from "vitest";
import { gameContent } from "../data";
import { createMetaStore, META_KEY, EPOCH_KEY } from "./storage";
import { withRevision, type Image } from "./metaRevision";

afterEach(() => vi.unstubAllGlobals());

// 仅模拟本模块用到的 IDB 操作，可在指定写事务中断。
function fixture(last?: unknown, abortAt = 0) {
  let writes = 0;
  const db = {
    close() {},
    transaction() {
      const tx = {
        oncomplete() {}, onabort() {},
        objectStore: () => ({
          get() { queueMicrotask(() => tx.oncomplete()); return { result: last }; },
          put(id: unknown) {
            queueMicrotask(() => {
              if (++writes === abortAt) return tx.onabort();
              last = id;
              tx.oncomplete();
            });
            return {};
          },
        }),
      };
      return tx;
    },
  };
  vi.stubGlobal("indexedDB", { open() {
    const req = { result: db, onsuccess() {} };
    queueMicrotask(() => req.onsuccess());
    return req;
  } });
  let current = image("old");
  return {
    read: () => current, set: (value: Image) => { current = value; },
    marker: () => last, valid: (raw: string) => JSON.parse(raw).version === 1,
    plan: image,
    apply: vi.fn((id: string) => { current = image(id); return true; }),
    conflict: vi.fn(() => false as const), unavailable: vi.fn(() => false),
  };
}

function image(id: string): Image {
  return { raw: JSON.stringify({ version: 1, writeId: id }), epoch: null };
}

test.each(["pending", "new", undefined])("旧缓存遇到标识 %s 禁止写盘", async last => {
  const guard = fixture(last);
  expect(await withRevision("key", guard)).toBe(false);
  expect(guard.conflict).toHaveBeenCalledOnce();
  expect(guard.apply).not.toHaveBeenCalled();
});

test("意图写失败不碰存档", async () => {
  const guard = fixture("old", 1);
  expect(await withRevision("key", guard)).toBe(false);
  expect(guard.unavailable).toHaveBeenCalledOnce();
  expect(guard.apply).not.toHaveBeenCalled();
});

test("写前中断后核对原文恢复，后续可以连续写入", async () => {
  const guard = fixture("old", 2);
  expect(await withRevision("key", guard)).toBe(false);
  expect(guard.marker()).toMatchObject({ phase: "prepared", id: "old" });
  expect(guard.apply).not.toHaveBeenCalled();
  expect(await withRevision("key", guard)).toBe(true);
  expect(await withRevision("key", guard)).toBe(true);
  expect(guard.apply).toHaveBeenCalledTimes(2);
});

test("提交中断不按旧缓存回退，缓存追上后只执行新请求", async () => {
  const guard = fixture("old", 3);
  expect(await withRevision("key", guard)).toBe(false);
  const target = guard.read();
  const marker = guard.marker();
  guard.set(image("old"));
  expect(await withRevision("key", guard)).toBe(false);
  expect(guard.marker()).toBe(marker);
  expect(guard.apply).toHaveBeenCalledOnce();
  guard.set(target);
  expect(await withRevision("key", guard)).toBe(true);
  expect(await withRevision("key", guard)).toBe(true);
  expect(guard.apply).toHaveBeenCalledTimes(3);
});

test("清档必须同时看到新代次和空档才可认领", async () => {
  const target = { raw: null, epoch: "next" };
  const guard = fixture({ phase: "writing", image: target, id: "next" });
  guard.set({ ...image("old"), epoch: "next" });
  expect(await withRevision("key", guard)).toBe(false);
  guard.set(target);
  expect(await withRevision("key", guard)).toBe(true);
});

test("同标识但原文或代次变化、未知版本均不能恢复", async () => {
  const guard = fixture({ phase: "writing", image: image("old"), id: "old" });
  for (const current of [{ ...image("old"), epoch: "other" },
    { raw: JSON.stringify({ version: 2, writeId: "old" }), epoch: null }]) {
    guard.set(current);
    expect(await withRevision("key", guard)).toBe(false);
  }
  expect(guard.apply).not.toHaveBeenCalled();
});

test.each([1, 2])("旧标签缓存坏档，不能删除另页的 v%i 存档", async version => {
  const idb = fixture();
  const disk = new Map([[META_KEY, "{"]]);
  class Tab {
    constructor(private cache = disk) {}
    getItem(key: string) { return this.cache.get(key) ?? null; }
    setItem(key: string, value: string) { disk.set(key, value); }
    removeItem(key: string) { disk.delete(key); }
  }
  vi.stubGlobal("Storage", Tab);
  vi.stubGlobal("navigator", { locks: { request: (_: string, _options: object, run: () => unknown) => run() } });
  const stale = createMetaStore(gameContent.metaUpgrades!, () => new Tab(new Map(disk)));
  const current = createMetaStore(gameContent.metaUpgrades!, () => new Tab());
  expect(await current.clearMeta(true)).toBe(true);
  const epoch = disk.get(EPOCH_KEY);
  const next = JSON.stringify({ ...current.getSnapshot().save, version, writeId: "committed",
    totalShardsEarned: 168, shards: 168, victories: 1, runsPlayed: 1 });
  disk.set(META_KEY, next);
  // 新提交已经可见，但旧标签连清档代次都尚未收到。
  expect(idb.marker()).toBe(epoch);
  fixture("committed");
  expect(await stale.clearMeta(true)).toBe(false);
  expect(stale.getSnapshot().storage).toBe("conflict");
  expect(disk.get(META_KEY)).toBe(next);
  expect(disk.get(EPOCH_KEY)).toBe(epoch);
});
