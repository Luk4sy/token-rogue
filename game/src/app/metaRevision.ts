// Chromium 不同渲染进程的 localStorage 缓存可能晚于 Web Lock 交接更新。
// IndexedDB 只保存最近一次成功提交的随机标识，不存余额和进度。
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
      if (last !== undefined && !clearingInvalid) {
        for (const ms of [0, 5, 20, 75]) {
          if (readId() === last) break;
          await new Promise(resolve => setTimeout(resolve, ms));
        }
        if (readId() !== last) return conflict();
      }
    } catch { return unavailable(); }
    const ok = apply();
    const next = writtenId();
    if (next && next !== last) {
      try { await revision(db, next); }
      catch { return conflict(); }
    }
    return ok;
  } finally { db.close(); }
}
