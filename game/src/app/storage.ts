import {
  META_UPGRADE_IDS, type DeepReadonly, type MetaBonuses, type MetaSave, type MetaUpgradeId,
  type MetaUpgrades, type MetaView, type StatKey, type UiSnapshot,
} from "../contract/types";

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
  return save.totalShardsEarned - spent === save.shards ? save : null;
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

/** 每个 runtime 一份。省略后端即隔离预览，连 localStorage 的 getter 也不访问。 */
export function createMetaStore(table: MetaUpgrades, open?: () => Backend) {
  let save = emptySave();
  let storage: MetaView["storage"] = "memory";
  let backend: Backend | undefined;
  let lastSettled = 0;
  const listeners = new Set<() => void>();
  if (open) {
    try {
      backend = open();
      const raw = backend.getItem(META_KEY);
      const parsed = raw === null ? save : decode(raw, table);
      // 不把未知版本或坏档静默覆盖为零。仅用户明确清档后恢复写入。
      if (parsed) { save = parsed; storage = "persistent"; }
      else storage = "invalid";
    } catch { storage = "unavailable"; }
  }

  function snapshot(): DeepReadonly<MetaView> {
    return {
      save, storage, ...bonuses(save, table),
      upgrades: META_UPGRADE_IDS.map(id => {
        const rank = save.ranks[id], def = table[id];
        const nextPrice = def.prices[rank] ?? null;
        return { ...def, id, rank, nextPrice, canBuy: nextPrice !== null && save.shards >= nextPrice };
      }),
    };
  }
  let view = snapshot();
  function commit(next: MetaSave, clear = false) {
    if (backend) {
      try {
        if (clear) {
          backend.removeItem(META_KEY);
          storage = "persistent";
        } else if (storage === "persistent") backend.setItem(META_KEY, JSON.stringify(next));
      } catch {
        storage = "unavailable";
        // 清档失败不能声称已删除磁盘数据，也不丢弃当前会话的余额。
        if (clear) next = save;
      }
    }
    save = next;
    view = snapshot();
    for (const notify of listeners) notify();
    return !clear || storage !== "unavailable";
  }

  return {
    getSnapshot: () => view,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    runBonuses: () => bonuses(save, table),
    settle({ runId, phase, result }: Pick<DeepReadonly<UiSnapshot>, "runId" | "phase" | "result">) {
      if (!count(runId) || runId <= lastSettled || !result || result.outcome !== phase ||
          (phase !== "victory" && phase !== "gameover") || !count(result.shardsEarned)) return false;
      const earned = result.shardsEarned;
      const total = save.totalShardsEarned + earned;
      if (!count(total) || !count(save.runsPlayed + 1)) return false;
      lastSettled = runId;
      return commit({
        ...save, shards: save.shards + earned, totalShardsEarned: total,
        runsPlayed: save.runsPlayed + 1, victories: save.victories + Number(phase === "victory"),
      });
    },
    buyMetaUpgrade(id: MetaUpgradeId) {
      const row = view.upgrades.find(u => u.id === id);
      if (!row?.canBuy || row.nextPrice === null) return false;
      return commit({ ...save, shards: save.shards - row.nextPrice, ranks: { ...save.ranks, [id]: row.rank + 1 } });
    },
    refundMeta() {
      if (!META_UPGRADE_IDS.some(id => save.ranks[id])) return false;
      return commit({ ...save, shards: save.totalShardsEarned, ranks: emptySave().ranks });
    },
    clearMeta(confirmed: boolean) {
      if (confirmed !== true || (!backend && storage === "unavailable")) return false;
      return commit(emptySave(), true);
    },
  };
}
