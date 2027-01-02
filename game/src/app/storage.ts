import {
  META_UPGRADE_IDS, type DeepReadonly, type MetaBonuses, type MetaSave, type MetaUpgradeId,
  type MetaUpgrades, type MetaView, type StatKey, type UiSnapshot,
} from "../contract/types";
import { markedV1, withRevision } from "./metaRevision";

export const META_KEY = "token_rogue_meta_v1";
type Backend = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

function emptySave(): MetaSave {
  return {
    version: 1, shards: 0, totalShardsEarned: 0, runsPlayed: 0, victories: 0,
    ranks: { meta_hp: 0, meta_dmg: 0, meta_spd: 0, meta_move: 0, meta_gold: 0, meta_greed: 0 },
  };
}

function decode(raw: string, table: MetaUpgrades): MetaSave | null {
  let save: MetaSave;
  try { save = JSON.parse(raw); } catch { return null; }
  if (save?.version !== 1 || !count(save.shards) || !count(save.totalShardsEarned) ||
      !count(save.runsPlayed) || !count(save.victories) || save.victories > save.runsPlayed ||
      !save.ranks || Object.keys(save.ranks).length !== META_UPGRADE_IDS.length) return null;
  let spent = 0;
  for (const id of META_UPGRADE_IDS) {
    const rank = save.ranks[id], prices = table[id].prices;
    if (!count(rank) || rank > prices.length) return null;
    for (let i = 0; i < rank; i++) spent += prices[i]!;
  }
  if (save.totalShardsEarned - spent !== save.shards) return null;
  const { version, shards, totalShardsEarned, runsPlayed, victories, ranks } = save;
  return { version, shards, totalShardsEarned, runsPlayed, victories, ranks };
}

function bonuses(save: MetaSave, table: MetaUpgrades): MetaBonuses {
  const out: MetaBonuses = { metaBonuses: {}, metaStartGold: 0, metaShardBonusPct: 0 };
  for (const id of META_UPGRADE_IDS) {
    const rank = save.ranks[id], effect = table[id].perRank;
    if (!rank) continue;
    out.metaStartGold += rank * (effect.metaStartGold ?? 0);
    out.metaShardBonusPct += rank * (effect.metaShardBonusPct ?? 0);
    const stats = effect.metaBonuses ?? {};
    for (const key of Object.keys(stats) as StatKey[]) {
      out.metaBonuses[key] = (out.metaBonuses[key] ?? 0) + rank * stats[key]!;
    }
  }
  return out;
}

export const EPOCH_KEY = META_KEY + ":epoch";
type Settlement = Pick<DeepReadonly<UiSnapshot>, "runId" | "phase" | "result">;
export function settlementReward({ runId, phase, result }: Settlement) {
  if (!count(runId) || !runId || !result || result.outcome !== phase ||
      (phase !== "victory" && phase !== "gameover") || !count(result.shardsEarned)) return null;
  const b = result.shardBreakdown;
  if (!b || Object.keys(b).length !== 8) return null;
  const parts = [b.waves, b.kills, b.nodes, b.grok, b.gemini, b.gpt, b.victory, b.bonus];
  return parts.every(count) && parts.reduce((a, n) => a + n, 0) === result.shardsEarned
    ? result.shardsEarned : null;
}

/** 每个 runtime 一份。省略后端即隔离预览，连 localStorage 的 getter 也不访问。 */
export function createMetaStore(table: MetaUpgrades, open?: () => Backend) {
  let save = emptySave();
  let storage: MetaView["storage"] = "memory";
  let backend: Backend | undefined;
  let epoch: string | null = null;
  let observed: string | null = null;
  let lastSettled = 0;
  let dirty = false;
  let interrupted = false;
  let unverified = false;
  let settlement: MetaView["settlement"];
  const listeners = new Set<() => void>();
  if (open) {
    try {
      const db = open();
      epoch = db.getItem(EPOCH_KEY);
      observed = db.getItem(META_KEY);
      const parsed = observed === null ? save : decode(observed, table);
      if (parsed) { save = parsed; storage = "persistent"; }
      else storage = "invalid";
      backend = db;
    } catch { storage = "unavailable"; }
  }

  function snapshot(): DeepReadonly<MetaView> & { interrupted: boolean; unverified: boolean } {
    return {
      save, storage, settlement, interrupted, unverified, ...bonuses(save, table),
      upgrades: META_UPGRADE_IDS.map(id => {
        const rank = save.ranks[id], def = table[id];
        const nextPrice = def.prices[rank] ?? null;
        return { ...def, id, rank, nextPrice, canBuy: nextPrice !== null && save.shards >= nextPrice };
      }),
    };
  }
  let view = snapshot();
  function publish() {
    view = snapshot();
    for (const notify of listeners) notify();
  }

  // 清档、未知版本和未持久化的本地修改都不能被另一个标签的旧副本覆盖。
  function refresh() {
    if (!backend || storage === "conflict") return;
    const raw = backend.getItem(META_KEY);
    if (backend.getItem(EPOCH_KEY) !== epoch) {
      storage = "conflict";
    } else if (raw !== observed) {
      const current = raw === null ? null : decode(raw, table);
      if (!current || dirty || storage === "invalid") storage = "conflict";
      else { save = current; observed = raw; storage = "persistent"; }
    }
  }

  function protect() {
    storage = "conflict";
    unverified = true;
    publish();
    return false;
  }

  type Change = (current: MetaSave) => MetaSave | null;
  async function transact(change: Change, clear = false, settledId?: number): Promise<boolean> {
    if (storage === "conflict") return false;
    const original = observed;

    function apply(db?: Backend, id?: string) {
      if (db) {
        try { refresh(); }
        catch { db = undefined; }
      }
      if (storage === "conflict" || (clear && original !== observed)) {
        publish();
        return false;
      }
      if (!db && open && storage !== "invalid") storage = "unavailable";
      const next = change(save);
      if (!next || (clear && open && !db)) {
        if (view.storage !== storage || view.save !== save) publish();
        return false;
      }
      if (db && (storage !== "invalid" || clear)) {
        try {
          if (clear) {
            // 先换代再删除。即使第二步失败，旧标签也不能把旧进度写回来。
            const nextEpoch = id ?? crypto.randomUUID();
            db.setItem(EPOCH_KEY, nextEpoch);
            epoch = nextEpoch;
            db.removeItem(META_KEY);
            observed = null;
          } else {
            const writeId = id ?? crypto.randomUUID();
            const raw = JSON.stringify({ ...next, writeId });
            db.setItem(META_KEY, raw);
            observed = raw;
          }
          dirty = false;
          storage = "persistent";
        } catch {
          storage = "unavailable";
          if (clear) { publish(); return false; }
          dirty = true;
        }
      } else if (open) dirty = true;
      if (settledId !== undefined) lastSettled = settledId;
      save = next;
      publish();
      return true;
    }

    const db = backend;
    if (!db) return apply();
    let entered = false;
    try {
      const ok = await navigator.locks.request(META_KEY, { mode: "exclusive" }, () => {
        entered = true;
        if (storage === "conflict") return false;
        if (typeof Storage === "undefined" || !(db instanceof Storage)) {
          if (clear && storage === "invalid") return protect();
          return apply(db);
        }
        return withRevision(META_KEY, {
          blocked: () => storage === "conflict",
          read: () => ({ raw: db.getItem(META_KEY), epoch: db.getItem(EPOCH_KEY) }),
          valid: raw => decode(raw, table) !== null,
          plan(id) {
            refresh();
            if (storage === "invalid") {
              if (!clear) return apply();
              if (!observed || !markedV1(observed)) return protect();
            }
            const next = storage === "conflict" || (clear && original !== observed) ? null : change(save);
            if (!next) {
              if (view.storage !== storage || view.save !== save) publish();
              return false;
            }
            return clear ? { raw: null, epoch: id } : { raw: JSON.stringify({ ...next, writeId: id }), epoch };
          },
          apply: id => apply(db, id),
          unavailable: () => apply(),
          conflict(uncertain = false) {
            interrupted ||= uncertain;
            storage = "conflict";
            publish();
            return false;
          },
        });
      });
      if (ok && !clear && storage === "persistent" && settlement?.status === "session" &&
          settlement.runId === lastSettled) {
        settlement = { runId: lastSettled, status: "credited" };
        publish();
      }
      return ok;
    } catch (error) {
      if (entered) throw error;
      // 锁不可用时绝不无锁写入。只在内存推进，下一次取得锁后核对原文再尝试保存。
      return apply();
    }
  }

  return {
    getSnapshot: () => view,
    setSettlement(next: MetaView["settlement"]) {
      if (settlement === next) return;
      settlement = next;
      publish();
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    sync(event?: Pick<StorageEvent, "key" | "newValue"> & { storageArea?: Storage | null }) {
      if (event) {
        if (event.storageArea && event.storageArea !== backend) return;
        const { key, newValue } = event;
        if (key !== null && key !== META_KEY && key !== EPOCH_KEY) return;
        // 删除和换代事件可能比本进程缓存先到，旧页不能用旧值推翻事件。
        if (key === null || (key === META_KEY && newValue === null) ||
            (key === EPOCH_KEY && (newValue === null || newValue !== epoch))) {
          storage = "conflict";
          publish();
          return;
        }
        if (key === META_KEY && newValue !== null && newValue !== observed &&
            (!markedV1(newValue) || !decode(newValue, table))) {
          protect();
          return;
        }
      }
      try { refresh(); }
      catch { if (storage !== "invalid") storage = "unavailable"; }
      if (view.storage !== storage || view.save !== save) publish();
    },
    runBonuses: () => bonuses(save, table),
    async settle(input: Settlement) {
      const earned = settlementReward(input);
      const { runId, phase } = input;
      if (earned === null || runId <= lastSettled) return false;
      return transact(current => {
        const total = current.totalShardsEarned + earned;
        if (runId <= lastSettled || !count(total) || !count(current.runsPlayed + 1)) return null;
        return {
          ...current, shards: current.shards + earned, totalShardsEarned: total,
          runsPlayed: current.runsPlayed + 1, victories: current.victories + Number(phase === "victory"),
        };
      }, false, runId);
    },
    buyMetaUpgrade(id: MetaUpgradeId) {
      const rank = save.ranks[id];
      return transact(current => {
        if (!META_UPGRADE_IDS.includes(id) || current.ranks[id] !== rank) return null;
        const price = table[id].prices[rank];
        if (price === undefined || price > current.shards) return null;
        return { ...current, shards: current.shards - price, ranks: { ...current.ranks, [id]: rank + 1 } };
      });
    },
    refundMeta() {
      const ranks = save.ranks;
      return transact(current => {
        if (META_UPGRADE_IDS.some(id => current.ranks[id] !== ranks[id]) ||
            !META_UPGRADE_IDS.some(id => ranks[id])) return null;
        return { ...current, shards: current.totalShardsEarned, ranks: emptySave().ranks };
      });
    },
    async clearMeta(confirmed: boolean) {
      if (confirmed !== true) return false;
      return transact(emptySave, true);
    },
  };
}
