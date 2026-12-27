import { type FC, type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from "react";
import type {
  CardView,
  DeepReadonly,
  GameCommand,
  HudView,
  RejectReason,
  ShopView,
  SlotIndex,
  SlotView,
  StatsView,
  UiActions,
} from "../contract/types";
import { buildStatRows, REJECT_LABEL, TIER_META } from "./labels";
import { PageBackdrop } from "./PageBackdrop";
import { UiIcon } from "./UiIcon";

interface ShopScreenProps {
  runId: number;
  hud: DeepReadonly<HudView>;
  stats: DeepReadonly<StatsView>;
  slots: DeepReadonly<readonly (SlotView | null)[]>;
  shop: DeepReadonly<ShopView>;
  actions: UiActions;
  /** 从升级或波末切入商店时的输入保护截止时间戳（Date.now()） */
  entryGuardUntil?: number;
}

type ShopActionCommand = Exclude<GameCommand, { type: "start_run" }>;

export const ShopScreen: FC<ShopScreenProps> = ({
  runId,
  hud,
  stats,
  slots,
  shop,
  actions,
  entryGuardUntil = 0,
}) => {
  const [selectedSlot, setSelectedSlot] = useState<SlotIndex | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const allowedSpaceDownRef = useRef(false);
  const ignoreNextSpaceClickRef = useRef(false);

  useEffect(() => {
    setSelectedSlot(null);
    setNotice(null);
    allowedSpaceDownRef.current = false;
  }, [runId]);

  const activeSelected =
    selectedSlot !== null && slots[selectedSlot] != null ? selectedSlot : null;
  const selectedView = activeSelected !== null ? slots[activeSelected] ?? null : null;

  // 在 window 上监听 Escape 取消选中：WebKit/Safari 鼠标点击 <button> 不会转移焦点，
  // 焦点留在 document.body 时容器级 onKeyDown 收不到按键，window 监听可跨引擎稳定生效。
  useEffect(() => {
    if (activeSelected === null) return;
    const onWindowKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.repeat) {
        e.preventDefault();
        setSelectedSlot(null);
        setNotice(null);
        actions.cue("click");
      }
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => window.removeEventListener("keydown", onWindowKeyDown);
  }, [activeSelected, actions]);

  const isEntryGuarded = () => {
    if (ignoreNextSpaceClickRef.current) {
      ignoreNextSpaceClickRef.current = false;
      return true;
    }
    return Date.now() < entryGuardUntil;
  };

  const deny = (reason: RejectReason, customMessage?: string) => {
    actions.cue("denied");
    setNotice(customMessage ?? REJECT_LABEL[reason]);
  };

  /** 购买、刷新、合并、卖出成功的声音由引擎事件触发，UI 不再发 click；被拒时发一次 denied。 */
  const runEconomyCommand = (command: ShopActionCommand) => {
    const res = actions.dispatch(command);
    if (!res.ok) {
      const msg =
        command.type === "merge_weapons" && res.reason === "not_mergeable"
          ? "这两把武器不能合并"
          : undefined;
      deny(res.reason, msg);
      return;
    }
    setSelectedSlot(null);
    setNotice(null);
  };

  const onBuyCard = (card: DeepReadonly<CardView>) => {
    if (isEntryGuarded()) return;
    if (card.buyBlock !== null) {
      deny(card.buyBlock);
      return;
    }
    runEconomyCommand({ type: "buy_card", index: card.index });
  };

  const onReroll = () => {
    if (isEntryGuarded()) return;
    if (shop.rerollBlock !== null) {
      deny(shop.rerollBlock);
      return;
    }
    runEconomyCommand({ type: "reroll_shop" });
  };

  const onMergeAll = () => {
    if (isEntryGuarded()) return;
    if (!shop.canMergeAll) {
      deny("not_mergeable");
      return;
    }
    runEconomyCommand({ type: "merge_all" });
  };

  const onLeave = () => {
    if (isEntryGuarded()) return;
    const res = actions.dispatch({ type: "leave_shop" });
    if (res.ok) {
      actions.cue("click");
    } else {
      deny(res.reason);
    }
  };

  const cancelSelection = () => {
    setSelectedSlot(null);
    setNotice(null);
    actions.cue("click");
  };

  const onSlotActivate = (slot: DeepReadonly<SlotView>) => {
    if (isEntryGuarded()) return;
    if (activeSelected === null) {
      setSelectedSlot(slot.slot);
      setNotice(null);
      actions.cue("click");
      return;
    }
    if (activeSelected === slot.slot) {
      cancelSelection();
      return;
    }
    runEconomyCommand({ type: "merge_weapons", slotA: activeSelected, slotB: slot.slot });
  };

  const onShopKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      if (e.repeat || Date.now() < entryGuardUntil) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === " ") {
        allowedSpaceDownRef.current = true;
      }
    }
  };

  const onShopKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== " ") return;
    if (!allowedSpaceDownRef.current) {
      e.preventDefault();
      e.stopPropagation();
      ignoreNextSpaceClickRef.current = true;
      queueMicrotask(() => {
        ignoreNextSpaceClickRef.current = false;
      });
      return;
    }
    allowedSpaceDownRef.current = false;
  };

  const onQuickMerge = (e: MouseEvent, slot: DeepReadonly<SlotView>) => {
    e.stopPropagation();
    if (isEntryGuarded()) return;
    if (activeSelected !== null && activeSelected !== slot.slot) {
      runEconomyCommand({ type: "merge_weapons", slotA: activeSelected, slotB: slot.slot });
      return;
    }
    const target = slot.mergeWith[0];
    if (target === undefined) {
      deny("not_mergeable");
      return;
    }
    runEconomyCommand({ type: "merge_weapons", slotA: slot.slot, slotB: target });
  };

  const onSell = (e: MouseEvent, slot: DeepReadonly<SlotView>) => {
    e.stopPropagation();
    if (isEntryGuarded()) return;
    if (slot.sellBlock !== null) {
      deny(slot.sellBlock);
      return;
    }
    runEconomyCommand({ type: "sell_weapon", slot: slot.slot });
  };

  const statRows = buildStatRows(stats);
  const equippedCount = slots.filter(Boolean).length;

  return (
    <div
      className="ui-shop"
      data-testid="shop-root"
      onKeyDown={onShopKeyDown}
      onKeyUp={onShopKeyUp}
    >
      <PageBackdrop page="shop" />
      <div className="ui-shop-inner">
        <header className="ui-shop-header">
        <div className="ui-shop-title-group">
          <h2 className="ui-shop-title">波间商店</h2>
          <span className="ui-pill">
            第 {hud.wave} / {hud.lastWave} 波完成
          </span>
          <span className={`ui-shop-notice ${notice ? "is-visible" : ""}`} role="status">
            {notice ?? ""}
          </span>
        </div>
        <div className="ui-shop-header-actions">
          <div className="ui-shop-gold" data-testid="shop-gold">
            <UiIcon id="gold" size={18} />
            <span>{hud.gold}</span>
          </div>
          <button
            type="button"
            className={`ui-btn ui-btn-ghost ui-shop-reroll ${shop.rerollBlock !== null ? "is-blocked" : ""}`}
            data-testid="shop-reroll"
            aria-disabled={shop.rerollBlock !== null}
            onClick={onReroll}
          >
            <UiIcon id="refresh" size={16} />
            <span>刷新 ·</span>
            <UiIcon id="gold" size={16} />
            <span>{shop.rerollPrice}</span>
            {shop.rerollBlock !== null && (
              <span className="ui-inline-reason">{REJECT_LABEL[shop.rerollBlock]}</span>
            )}
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-primary ui-shop-leave"
            data-testid="shop-leave"
            onClick={onLeave}
          >
            {shop.isFinalShop ? "离开商店" : `进入第 ${hud.wave + 1} 波`}
          </button>
        </div>
      </header>

      <div className="ui-shop-main">
        <section className="ui-shop-cards" aria-label="商品列表">
          {shop.cards.map((card) => {
            const tierMeta = card.tier !== null ? TIER_META[card.tier] : null;
            const blocked = card.buyBlock !== null;
            const blockReason = card.buyBlock !== null ? REJECT_LABEL[card.buyBlock] : null;
            const buyActionText = card.sold
              ? "已售出"
              : blocked
                ? `${card.price} · ${blockReason}`
                : card.mergeIntoSlot !== null
                  ? `${card.price} · 购买升阶`
                  : `${card.price} · 购买`;

            return (
              <article
                key={card.index}
                className={`ui-card ${card.sold ? "is-sold" : ""} ${blocked ? "is-blocked" : ""}`}
                style={tierMeta ? { borderColor: tierMeta.color } : undefined}
                data-testid={`shop-card-${card.index}`}
              >
                <div className="ui-card-head">
                  <div className="ui-card-title-wrap">
                    <UiIcon id={card.id} size={26} className="ui-card-icon" />
                    <span className="ui-card-name">{card.name}</span>
                  </div>
                  {tierMeta ? (
                    <span
                      className="ui-tier-badge"
                      style={{ color: tierMeta.color, backgroundColor: tierMeta.bg }}
                    >
                      {tierMeta.label}
                    </span>
                  ) : (
                    <span className="ui-tier-badge ui-item-badge">道具</span>
                  )}
                </div>

                <p className="ui-card-desc">{card.description}</p>

                <ul className="ui-card-stats">
                  {card.statLines.map((line, lineIdx) => (
                    <li key={`${line.label}-${lineIdx}`} className="ui-card-stat-line">
                      <span className="ui-statline-label">{line.label}</span>
                      <span className="ui-statline-val">{line.value}</span>
                    </li>
                  ))}
                </ul>

                {card.mergeIntoSlot !== null && !card.sold && (
                  <div className="ui-card-merge-hint" data-testid={`shop-card-merge-${card.index}`}>
                    满槽直购：与槽 {card.mergeIntoSlot + 1} 合并升阶
                  </div>
                )}

                <div className="ui-card-footer">
                  <button
                    type="button"
                    className={`ui-btn ui-card-buy ${blocked ? "ui-btn-blocked" : "ui-btn-accent"}`}
                    data-testid={`shop-buy-${card.index}`}
                    aria-disabled={blocked}
                    onClick={() => onBuyCard(card)}
                  >
                    {!card.sold && <UiIcon id="gold" size={18} />}
                    <span>{buyActionText}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </section>

        <aside className="ui-shop-stats" aria-label="当前属性">
          <div className="ui-section-title">当前属性</div>
          <div className="ui-stat-list">
            {statRows.map((row, idx) => (
              <div key={row.label} className="ui-stat-row" data-testid={`shop-stat-${idx}`}>
                <span className="ui-stat-label">{row.label}</span>
                <span className="ui-stat-value">{row.value}</span>
              </div>
            ))}
          </div>
        </aside>
      </div>

      <section className="ui-shop-slots-section" aria-label="武器槽">
        <div className="ui-slots-bar">
          <div className="ui-slots-bar-left">
            <span className="ui-section-title">武器槽（{equippedCount} / 6）</span>
            <span className="ui-slots-tip">
              {activeSelected !== null
                ? `已选槽 ${activeSelected + 1}，点击或按回车/空格选同款同阶槽位合并（Esc 取消）`
                : "点选或 Tab + 回车/空格选两把同款同阶武器合并，或点一键合并"}
            </span>
          </div>
          <button
            type="button"
            className={`ui-btn ui-btn-sm ${shop.canMergeAll ? "ui-btn-accent" : "ui-btn-blocked"}`}
            data-testid="shop-merge-all"
            aria-disabled={!shop.canMergeAll}
            onClick={onMergeAll}
          >
            一键合并
          </button>
        </div>

        <div className="ui-slots-grid">
          {slots.map((slot, idx) => {
            if (!slot) {
              return (
                <div key={idx} className="ui-slot is-empty" data-testid={`shop-slot-${idx}`}>
                  <div className="ui-slot-head">
                    <span className="ui-slot-idx">槽 {idx + 1}</span>
                  </div>
                  <div className="ui-slot-empty-text">空槽位</div>
                </div>
              );
            }

            const tierMeta = TIER_META[slot.tier];
            const isSelected = activeSelected === slot.slot;
            const isTarget =
              selectedView !== null &&
              !isSelected &&
              selectedView.mergeWith.includes(slot.slot);
            const canMerge = slot.mergeWith.length > 0;
            const showMergeBtn = activeSelected !== null ? isTarget : canMerge;
            const sellBlocked = slot.sellBlock !== null;

            return (
              <div
                key={idx}
                className={`ui-slot ${isSelected ? "is-selected" : ""} ${isTarget ? "is-merge-target" : ""}`}
                style={{ borderColor: isSelected || isTarget ? "#22d3ee" : tierMeta.color }}
                data-testid={`shop-slot-${idx}`}
                onClick={() => onSlotActivate(slot)}
              >
                <button
                  type="button"
                  className="ui-slot-select"
                  data-testid={`shop-slot-select-${slot.slot}`}
                  aria-pressed={isSelected}
                  aria-label={`槽 ${slot.slot + 1} ${slot.name} ${tierMeta.label}${isSelected ? "，已选中" : isTarget ? "，可合并目标" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSlotActivate(slot);
                  }}
                >
                  <div className="ui-slot-head">
                    <span className="ui-slot-idx">槽 {slot.slot + 1}</span>
                    <span
                      className="ui-tier-badge ui-tier-badge-sm"
                      style={{ color: tierMeta.color, backgroundColor: tierMeta.bg }}
                    >
                      {tierMeta.label}
                    </span>
                  </div>

                  <div className="ui-slot-weapon">
                    <UiIcon id={slot.weaponId} size={18} className="ui-slot-icon" />
                    <span className="ui-slot-name">{slot.name}</span>
                  </div>

                  <div className="ui-slot-status">
                    {isSelected
                      ? "已选中"
                      : isTarget
                        ? `点此合并→槽 ${Math.min(activeSelected!, slot.slot) + 1}`
                        : canMerge
                          ? `可合槽 ${slot.mergeWith.map((s) => s + 1).join("/")}`
                          : slot.tier === 4
                            ? "最高品阶"
                            : "\u00A0"}
                  </div>
                </button>

                <div className="ui-slot-actions">
                  {showMergeBtn && (
                    <button
                      type="button"
                      className="ui-btn ui-btn-xs ui-btn-accent"
                      data-testid={`shop-slot-merge-${slot.slot}`}
                      onClick={(e) => onQuickMerge(e, slot)}
                    >
                      合并
                    </button>
                  )}
                  <button
                    type="button"
                    className={`ui-btn ui-btn-xs ${sellBlocked ? "ui-btn-blocked" : "ui-btn-ghost"}`}
                    data-testid={`shop-slot-sell-${slot.slot}`}
                    aria-disabled={sellBlocked}
                    title={sellBlocked ? REJECT_LABEL[slot.sellBlock!] : `卖出得 ${slot.sellPrice} 金币`}
                    onClick={(e) => onSell(e, slot)}
                  >
                    {sellBlocked ? "不可卖" : `卖 +${slot.sellPrice}`}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      </div>
    </div>
  );
};
