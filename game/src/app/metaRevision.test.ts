import { afterEach, expect, test, vi } from "vitest";
import { gameContent } from "../data";
import { createMetaStore, META_KEY, EPOCH_KEY } from "./storage";
import { withRevision, type Image } from "./metaRevision";

afterEach(() => vi.unstubAllGlobals());

// 仅模拟本模块用到的 IDB 操作，可在指定写事务中断。
function fixture(last?: unknown, abortAt = 0, afterWrite?: (index: number) => void) {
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
              afterWrite?.(writes);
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
    blocked: () => false,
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

function tabs(raw: string) {
  const disk = new Map([[META_KEY, raw]]);
  class Tab {
    constructor(private cache = disk) {}
    getItem(key: string) { return this.cache.get(key) ?? null; }
    setItem(key: string, value: string) { disk.set(key, value); }
    removeItem(key: string) { disk.delete(key); }
  }
  vi.stubGlobal("Storage", Tab);
  vi.stubGlobal("navigator", { locks: { request: (_: string, _options: object, run: () => unknown) => run() } });
  const open = (cache = disk) => createMetaStore(gameContent.metaUpgrades!, () => new Tab(cache));
  return { disk, open };
}

test("外部仅替换主键时，旧缓存和空标识不能授权清档", async () => {
  const guard = fixture();
  const { disk, open } = tabs("{");
  const stale = open(new Map(disk));
  disk.set(META_KEY, '{"version":2}');
  expect(await stale.clearMeta(true)).toBe(false);
  expect(stale.getSnapshot()).toMatchObject({ storage: "conflict", unverified: true });
  expect([...disk]).toEqual([[META_KEY, '{"version":2}']]);
  expect(guard.marker()).toBeUndefined();
});

test("未知版本即使保留了旧提交标识也不能清除", async () => {
  const guard = fixture("old");
  const raw = '{"version":2,"writeId":"old"}';
  const { disk, open } = tabs(raw);
  expect(await open().clearMeta(true)).toBe(false);
  expect([...disk]).toEqual([[META_KEY, raw]]);
  expect(guard.marker()).toBe("old");
});

test("带标识的 v1 坏档在 prepared 中断后可重新确认清档", async () => {
  const guard = fixture("bad", 2);
  const raw = '{"version":1,"writeId":"bad"}';
  const { disk, open } = tabs(raw);
  expect(await open().clearMeta(true)).toBe(false);
  expect(guard.marker()).toMatchObject({ phase: "prepared", image: { raw, epoch: null }, id: "bad" });
  expect([...disk]).toEqual([[META_KEY, raw]]);
  expect(await open().clearMeta(true)).toBe(true);
  expect(disk.has(META_KEY)).toBe(false);
  expect(guard.marker()).toBe(disk.get(EPOCH_KEY));
});

test("旧版无标识坏档的 prepared 缺少证据，保留现场", async () => {
  const marker = { phase: "prepared", image: { raw: "{", epoch: null }, id: "" };
  const guard = fixture(marker);
  const { disk, open } = tabs("{");
  const store = open();
  expect(await store.clearMeta(true)).toBe(false);
  expect(store.getSnapshot()).toMatchObject({ storage: "conflict", interrupted: true });
  expect([...disk]).toEqual([[META_KEY, "{"]]);
  expect(guard.marker()).toBe(marker);
});

test.each([1, 2])("旧标签缓存坏档，不能删除另页的 v%i 存档", async version => {
  const idb = fixture("bad");
  const { disk, open } = tabs('{"version":1,"writeId":"bad"}');
  const stale = open(new Map(disk));
  const current = open();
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

test.each([1, 2])("第 %i 次 IDB 写入期间收到冲突，撤回自己的意图，不写主键", async stage => {
  let blocked = false;
  const guard = fixture("old", 0, index => { if (index === stage) blocked = true; });
  guard.blocked = () => blocked;
  expect(await withRevision("key", guard)).toBe(false);
  expect(guard.apply).not.toHaveBeenCalled();
  expect(guard.marker()).toBe("old");
  expect(guard.read()).toEqual(image("old"));
});

test("提交期间才收到冲突，不重放、不回滚，也不报告成功", async () => {
  let blocked = false;
  const guard = fixture("old", 0, index => { if (index === 3) blocked = true; });
  guard.blocked = () => blocked;
  expect(await withRevision("key", guard)).toBe(false);
  expect(guard.apply).toHaveBeenCalledOnce();
  expect(guard.marker()).not.toBe("old");
  expect(guard.read()).toEqual(image(guard.marker() as string));
});
