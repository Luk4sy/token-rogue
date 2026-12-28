// Chromium 不同渲染进程的 localStorage 缓存可能晚于 Web Lock 交接更新。
// 事务中临时保存核对用的原文，完成后仅保留提交标识。
function connect(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("revision");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}

function revision(db: IDBDatabase, id?: string | Journal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("revision", id === undefined ? "readonly" : "readwrite", { durability: "strict" });
    const store = tx.objectStore("revision");
    const req = id === undefined ? store.get("last") : store.put(id, "last");
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}

export interface Image { raw: string | null; epoch: string | null }
interface Journal {
  phase: "prepared" | "writing";
  image: Image;
  id: string;
}

interface RevisionGuard {
  blocked(): boolean;
  read(): Image;
  valid(raw: string): boolean;
  plan(id: string): Image | boolean;
  apply(id: string): boolean;
  conflict(interrupted?: boolean): false;
  unavailable(): boolean;
}

function identity({ raw, epoch }: Image): string {
  if (raw === null) return epoch ?? "";
  try { return JSON.parse(raw)?.writeId ?? ""; }
  catch { return ""; }
}

// 坏档只能凭已提交的 v1 写入标识核对。两个空标识不能证明缓存仍然有效。
export function markedV1(raw: string): boolean {
  try {
    const value = JSON.parse(raw);
    return value?.version === 1 && typeof value.writeId === "string" && value.writeId.length > 0;
  } catch { return false; }
}

function same(a: Image, b: Image) {
  return a.raw === b.raw && a.epoch === b.epoch;
}

function journal(value: unknown, valid: RevisionGuard["valid"]): value is Journal {
  const j = value as Partial<Journal> | null;
  if (!j || (j.phase !== "prepared" && j.phase !== "writing") ||
      typeof j.id !== "string" || !j.image) return false;
  const { raw, epoch } = j.image;
  return (epoch === null || typeof epoch === "string") &&
    (raw === null || (typeof raw === "string" && (valid(raw) || (j.phase === "prepared" && markedV1(raw))))) &&
    (j.phase === "prepared" || !!j.id) && identity(j.image) === j.id;
}

// 调用方持有同源独占锁。重试只等待缓存追上，不能用时间推定写入失败。
async function matches(check: () => boolean) {
  for (const ms of [0, 5, 20, 75]) {
    if (check()) return true;
    await new Promise(resolve => setTimeout(resolve, ms));
  }
  return check();
}

export async function withRevision(key: string, guard: RevisionGuard): Promise<boolean> {
  const { blocked, read, valid, plan, apply, conflict, unavailable } = guard;
  let db: IDBDatabase;
  try { db = await connect(key); }
  catch { return unavailable(); }
  try {
    let before: Image;
    let last: string;
    try {
      const marker = await revision(db);
      if (blocked()) return false;
      if (journal(marker, valid)) {
        // prepared 还未获准动原档。writing 只有目标原文及代次均吻合才可认领，
        // 即使旧缓存看起来和写前完全一致，也不能回退，更不能重放奖励。
        if (!await matches(() => same(read(), marker.image))) return conflict(true);
        if (blocked()) return false;
        last = marker.id;
        await revision(db, last);
        if (!same(read(), marker.image)) return conflict(true);
      } else {
        if (marker === "pending" || (marker !== undefined && typeof marker !== "string")) return conflict(true);
        last = marker ?? "";
      }
      if (!await matches(() => identity(read()) === last)) return conflict();
      before = read();
      if (identity(before) !== last) return conflict();
    } catch { return unavailable(); }

    if (blocked()) return false;
    const id = crypto.randomUUID();
    let target: Image | boolean;
    try { target = plan(id); }
    catch { return unavailable(); }
    if (typeof target === "boolean") return target;
    try {
      await revision(db, { phase: "prepared", image: before, id: last });
      if (!blocked()) {
        if (!same(read(), before)) return conflict(true);
        await revision(db, { phase: "writing", image: target, id });
      }
    } catch { return unavailable(); }
    try {
      // 本事务持锁且尚未调用 apply，只撤销自己的意图，不改主键或代次。
      if (blocked()) {
        await revision(db, last);
        return false;
      }
      if (!same(read(), before)) return conflict(true);
      const ok = apply(id);
      const current = read();
      if (same(current, target)) await revision(db, id);
      else if (same(current, before)) await revision(db, last);
      else return conflict(true);
      return ok && !blocked();
    } catch { return conflict(true); }
  } finally { db.close(); }
}
