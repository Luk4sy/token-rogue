import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DeepReadonly, MetaBonuses, MetaView, StatKey, UiActions } from "../contract/types";
import { UiIcon, type UiIconId } from "./UiIcon";

type View = DeepReadonly<MetaView>;
type Upgrade = View["upgrades"][number];
type Props = { meta: View; actions: UiActions };

const icons: Record<Upgrade["id"], UiIconId> = {
  meta_hp: "token_hp", meta_dmg: "compute_dmg", meta_spd: "infer_spd",
  meta_move: "light_shoes", meta_gold: "gold", meta_greed: "big_magnet",
};

const statLabels: Record<StatKey, string> = {
  maxHp: "生命", damagePct: "伤害", attackSpeedPct: "攻速", moveSpeedPct: "移速",
  goldDropPct: "金币", critChance: "暴击", pickupRadius: "吸附范围",
};

// 仅按每级效果的字段选取对应总加成，不在 UI 累算等级。
function effectText(row: Upgrade, values: DeepReadonly<Partial<MetaBonuses>>) {
  const parts = (Object.keys(row.perRank.metaBonuses ?? {}) as StatKey[]).map((key) => {
    const unit = key === "maxHp" || key === "pickupRadius" ? "" : "%";
    return `${statLabels[key]} +${values.metaBonuses?.[key] ?? 0}${unit}`;
  });
  if (row.perRank.metaStartGold != null) parts.push(`开局金币 +${values.metaStartGold ?? 0}`);
  if (row.perRank.metaShardBonusPct != null) parts.push(`结晶 +${values.metaShardBonusPct ?? 0}%`);
  return parts.join(" · ");
}

const storageNote = {
  persistent: "",
  memory: "预览模式，进度不会保存到本地",
  invalid: "原存档异常，已保留原档。新进度不会保存",
  unavailable: "本地存储不可用，进度可能无法保存",
  conflict: "存档已在其他页面更改，请刷新后再操作",
};

// 同时兼容同步底座与 v4 异步存档的冲突状态。
function hasConflict(storage: keyof typeof storageNote) {
  return storage === "conflict";
}

function StorageNote({ meta }: { meta: View }) {
  return meta.storage === "persistent" ? null : (
    <span className="ui-meta-note" role="status">{storageNote[meta.storage]}</span>
  );
}

export function MetaEntry({ meta, actions, result = false }: Props & { result?: boolean }) {
  const [open, setOpen] = useState(false);
  const entry = useRef<HTMLButtonElement>(null);
  return (
    <div className="ui-meta-entry">
      <button ref={entry} type="button" className="ui-btn ui-btn-accent" aria-haspopup="dialog"
        data-testid="meta-open" onClick={() => { actions.cue("click"); setOpen(true); }}>
        {!hasConflict(meta.storage) && meta.upgrades.some((row) => row.canBuy) && (
          <span className="ui-meta-dot" role="img" aria-label="可升级" />
        )}
        {result ? "去机房改造" : "机房改造"}
        <span className="ui-meta-balance">算力结晶 {meta.save.shards}</span>
      </button>
      <StorageNote meta={meta} />
      {open && <MetaRoom meta={meta} actions={actions} onClose={() => {
        setOpen(false);
        entry.current?.focus();
      }} />}
    </div>
  );
}

function MetaRoom({ meta, actions, onClose }: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState<"refund" | "clear" | null>(null);
  const [message, setMessage] = useState("");
  const clearing = confirm === "clear";
  const [pending, setPending] = useState(false);
  const blocked = pending || hasConflict(meta.storage);
  const busy = useRef(false);
  const mounted = useRef(false);
  const purchaseFocus = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    (confirm ? cancel : back).current?.focus();
  }, [confirm]);

  useEffect(() => {
    if (!pending && purchaseFocus.current) {
      (purchaseFocus.current.disabled ? back.current : purchaseFocus.current)?.focus();
      purchaseFocus.current = null;
    }
  }, [pending]);

  useEffect(() => {
    if (hasConflict(meta.storage)) {
      setConfirm(null);
      setMessage("");
    }
  }, [meta.storage]);

  function dismiss() {
    if (busy.current) return;
    actions.cue("click");
    if (confirm) setConfirm(null);
    else {
      dialog.current?.close();
      onClose();
    }
  }

  // 同步锁挡住 React 更新前的连点。离开当前界面后不发布旧事务的结果。
  async function transact(
    operation: () => boolean | Promise<boolean> | undefined,
    success: string,
    failure: string,
  ) {
    if (busy.current || blocked) return;
    busy.current = true;
    setPending(true);
    let ok = false;
    try {
      ok = (await operation()) === true;
    } catch {
      // 存储权限或锁请求被拒绝时与返回 false 一样处理。
    } finally {
      busy.current = false;
    }
    if (!mounted.current) return;
    setPending(false);
    setConfirm(null);
    setMessage(ok ? success : failure);
    if (!ok) actions.cue("denied");
  }

  function buy(row: Upgrade, button: HTMLButtonElement) {
    if (busy.current) return;
    if (!row.canBuy || row.nextPrice === null) {
      actions.cue("denied");
      setMessage(row.nextPrice === null ? "已满级" : "算力结晶不足");
      return;
    }
    purchaseFocus.current = button;
    void transact(() => actions.buyMetaUpgrade?.(row.id), `${row.name}已升级`, "升级失败，请重试");
  }

  function apply() {
    if (clearing) {
      void transact(() => actions.clearMeta?.(true), "成长存档已清空", "清档未确认，请重新打开后核对");
    } else if (confirm === "refund") {
      void transact(() => actions.refundMeta?.(), "洗点完成，结晶已全部返还", "洗点失败，未返还结晶");
    }
  }

  return (
    <dialog className="ui-meta-room" ref={dialog} aria-busy={pending} aria-label="机房改造"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
      }}
      onKeyUp={(event) => event.stopPropagation()}>
      {confirm ? (
        <div className="ui-meta-confirm">
          <h2>{clearing ? "确认清空全部存档？" : "确认免费洗点？"}</h2>
          <p>{clearing
            ? "所有改造、算力结晶和累计战绩将永久删除，无法恢复。"
            : "所有改造将回到 0 级，已花费的结晶全额返还，累计战绩保留。"}</p>
          <StorageNote meta={meta} />
          <div className="ui-meta-actions">
            <button type="button" ref={cancel} disabled={pending} className="ui-btn" onClick={dismiss}>取消</button>
            <button type="button" className={`ui-btn ${clearing ? "ui-btn-danger" : "ui-btn-accent"}`}
              disabled={blocked} onClick={apply}>{pending ? "处理中…" : clearing ? "确认清空" : "确认洗点"}</button>
          </div>
        </div>
      ) : (
        <>
          <header className="ui-meta-header">
            <h2>机房改造</h2>
            <span className="ui-meta-balance">算力结晶 <strong>{meta.save.shards}</strong></span>
            <button type="button" className="ui-btn" ref={back} disabled={pending} onClick={dismiss}>返回</button>
          </header>
          <div className="ui-meta-info">
            <span>下局生效 · 累计获得 {meta.save.totalShardsEarned} 结晶</span>
            <StorageNote meta={meta} />
          </div>
          <div className="ui-meta-grid">
            {meta.upgrades.map((row) => (
              <section key={row.id} className="ui-meta-upgrade">
                <h3><UiIcon id={icons[row.id]} size={24} />{row.name}
                  <small>{row.rank} / {row.prices.length}</small>
                </h3>
                <div className="ui-meta-ranks" aria-hidden="true">
                  {row.prices.map((_, i) => <i key={i} className={i < row.rank ? "filled" : ""} />)}
                </div>
                <div>当前 {effectText(row, meta)}</div>
                <div className="ui-meta-next">每级 {effectText(row, row.perRank)}</div>
                <button type="button" data-testid={row.id} disabled={blocked} aria-disabled={blocked || !row.canBuy}
                  className={`ui-btn ${row.canBuy && !blocked ? "ui-btn-accent" : "ui-btn-blocked"}`}
                  onClick={(event) => buy(row, event.currentTarget)}>
                  {row.nextPrice === null ? "已满级" : `${row.canBuy ? "升级" : "不足"} · ${row.nextPrice} 结晶`}
                </button>
              </section>
            ))}
          </div>
          <footer className="ui-meta-actions">
            <span role="status">{pending ? "处理中…" : blocked ? "" : message}</span>
            <button type="button" className="ui-btn" disabled={blocked || !meta.upgrades.some(row => row.rank > 0)}
              onClick={() => { actions.cue("click"); setConfirm("refund"); }}>免费洗点</button>
            <button type="button" className="ui-btn ui-meta-clear" disabled={blocked}
              onClick={() => { actions.cue("click"); setConfirm("clear"); }}>清空全部存档</button>
          </footer>
        </>
      )}
    </dialog>
  );
}
