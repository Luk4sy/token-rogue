// Chromium 不同渲染进程的 localStorage 缓存可能晚于 Web Lock 交接更新。
// IndexedDB 只保存事务状态或最近一次成功提交的随机标识，不存余额和进度。
function connect(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("revision");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}

function revision(db: IDBDatabase, id?: string): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("revision", id === undefined ? "readonly" : "readwrite");
    const store = tx.objectStore("revision");
    const req = id === undefined ? store.get("last") : store.put(id, "last");
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}

interface RevisionGuard {
  readId(): string | null;
  writtenId(): string | null;
  apply(): boolean;
  conflict(): false;
  unavailable(): boolean;
  clearingInvalid: boolean;
}

export async function withRevision(key: string, guard: RevisionGuard): Promise<boolean> {
  const { readId, writtenId, apply, conflict, unavailable, clearingInvalid } = guard;
  let db: IDBDatabase;
  try { db = await connect(key); }
  catch { return unavailable(); }
  try {
    let last: string | undefined;
    try {
      last = await revision(db);
      if (last === "pending") return conflict();
      if (!clearingInvalid) {
        const expected = last || null;
        for (const ms of [0, 5, 20, 75]) {
          if (readId() === expected) break;
          await new Promise(resolve => setTimeout(resolve, ms));
        }
        if (readId() !== expected) return conflict();
      }
    } catch { return unavailable(); }
    // 先持久化写入意图，防止页面在 localStorage 写完、提交标识更新前退出。
    // 此时即使另一进程还缓存着旧数据和旧标识，也不能继续写入。
    try { await revision(db, "pending"); }
    catch { return unavailable(); }
    const ok = apply();
    try { await revision(db, writtenId() ?? last ?? ""); }
    catch { return conflict(); }
    return ok;
  } finally { db.close(); }
}
