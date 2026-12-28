import { afterEach, expect, test, vi } from "vitest";
import { withRevision } from "./metaRevision";

afterEach(() => vi.unstubAllGlobals());

// 仅模拟本模块用到的 IDB 操作，可在指定写事务中断。
function fixture(last?: string, abortAt = 0) {
  let writes = 0;
  const db = {
    close() {},
    transaction() {
      const tx = {
        oncomplete() {}, onabort() {},
        objectStore: () => ({
          get() { queueMicrotask(() => tx.oncomplete()); return { result: last }; },
          put(id: string) {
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
  return {
    readId: () => "old", writtenId: () => "new", apply: vi.fn(() => true),
    conflict: vi.fn(() => false as const), unavailable: vi.fn(() => false), clearingInvalid: false,
  };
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

test("存档已写但提交标识失败，旧缓存不能再写", async () => {
  const guard = fixture("old", 2);
  expect(await withRevision("key", guard)).toBe(false);
  expect(await withRevision("key", guard)).toBe(false);
  expect(guard.apply).toHaveBeenCalledOnce();
  expect(guard.conflict).toHaveBeenCalledTimes(2);
});
