import { type FC, type KeyboardEvent, useEffect, useRef, useState } from "react";
import type {
  CardIndex,
  DeepReadonly,
  HudView,
  StatsView,
  UiActions,
  UpgradeView,
} from "../contract/types";
import { buildStatRows, REJECT_LABEL, UPGRADE_TIER_META } from "./labels";
import { PageBackdrop } from "./PageBackdrop";
import { UiIcon, UPGRADE_STAT_ICON } from "./UiIcon";

/** 每次新升级选项出现后及切入商店后的短暂防误触保护时长（ms） */
export const UPGRADE_INPUT_GUARD_MS = 280;

interface LevelUpScreenProps {
  hud: DeepReadonly<HudView>;
  stats: DeepReadonly<StatsView>;
  upgrade: DeepReadonly<UpgradeView>;
  actions: UiActions;
}

export const LevelUpScreen: FC<LevelUpScreenProps> = ({ hud, stats, upgrade, actions }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([null, null, null]);
  const [notice, setNotice] = useState<string | null>(null);

  // 每次挂载或新一批选项出现时同步开启短暂输入保护，防止双击/连点误选未看清的新选项
  const guardUntilRef = useRef<number>(Date.now() + UPGRADE_INPUT_GUARD_MS);
  const prevUpgradeRef = useRef({ remaining: upgrade.remaining, options: upgrade.options });
  const allowedSpaceDownRef = useRef(false);
  const ignoreNextSpaceClickRef = useRef(false);

  if (
    prevUpgradeRef.current.remaining !== upgrade.remaining ||
    prevUpgradeRef.current.options !== upgrade.options
  ) {
    prevUpgradeRef.current = { remaining: upgrade.remaining, options: upgrade.options };
    guardUntilRef.current = Date.now() + UPGRADE_INPUT_GUARD_MS;
    allowedSpaceDownRef.current = false;
  }

  // 打开升级页或连选进入下一次时，保证焦点落在选项内
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !container.contains(document.activeElement)) {
      optionRefs.current[0]?.focus();
    }
  }, [upgrade.remaining]);

  const isGuarded = () => Date.now() < guardUntilRef.current;

  const onChoose = (index: CardIndex) => {
    if (ignoreNextSpaceClickRef.current) {
      ignoreNextSpaceClickRef.current = false;
      return;
    }
    if (isGuarded()) return;

    const res = actions.dispatch({ type: "choose_upgrade", index });
    if (!res.ok) {
      actions.cue("denied");
      setNotice(REJECT_LABEL[res.reason]);
      return;
    }
    // 立即同步开启下一批选项的保护窗，挡住同一渲染周期内的连续点击
    guardUntilRef.current = Date.now() + UPGRADE_INPUT_GUARD_MS;
    allowedSpaceDownRef.current = false;
    // 升级选中声音由引擎事件 upgrade_chosen 触发，UI 不再发 click
    setNotice(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      if (e.repeat || isGuarded()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === " ") {
        allowedSpaceDownRef.current = true;
      }
      return;
    }

    const buttons = optionRefs.current.filter((el): el is HTMLButtonElement => el !== null);
    if (buttons.length === 0) return;

    const currentIdx = buttons.findIndex((btn) => btn === document.activeElement);

    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = currentIdx < 0 ? 0 : (currentIdx + 1) % buttons.length;
      buttons[next]?.focus();
      return;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = currentIdx <= 0 ? buttons.length - 1 : currentIdx - 1;
      buttons[prev]?.focus();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const next = e.shiftKey
        ? currentIdx <= 0
          ? buttons.length - 1
          : currentIdx - 1
        : currentIdx < 0 || currentIdx === buttons.length - 1
          ? 0
          : currentIdx + 1;
      buttons[next]?.focus();
    }
  };

  const onKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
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

  const statRows = buildStatRows(stats, hud.emp);

  return (
    <div
      className="ui-overlay ui-levelup-overlay"
      data-testid="levelup-root"
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    >
      <PageBackdrop page="shop" />
      <div
        ref={containerRef}
        className="ui-levelup-shell"
        role="dialog"
        aria-modal="true"
        aria-label="升级三选一"
      >
        <header className="ui-levelup-header">
          <div className="ui-levelup-title-group">
            <h2 className="ui-levelup-title">升级了，选一个</h2>
            <span className="ui-pill ui-pill-accent" data-testid="levelup-remaining">
              剩余 {upgrade.remaining} 次
            </span>
            <span className="ui-pill">Lv.{hud.level}</span>
            <span className={`ui-shop-notice ${notice ? "is-visible" : ""}`} role="status">
              {notice ?? ""}
            </span>
          </div>
          <span className="ui-levelup-hint">← / → 或 Tab 切换，回车 / 空格确认</span>
        </header>

        <div className="ui-levelup-body">
          <section className="ui-levelup-options" aria-label="升级选项">
            {upgrade.options.map((opt, idx) => {
              const tierMeta = UPGRADE_TIER_META[opt.tier];
              return (
                <button
                  key={`${opt.index}-${opt.stat}-${opt.tier}`}
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  type="button"
                  className="ui-upgrade-card"
                  style={{ borderColor: tierMeta.color }}
                  data-testid={`levelup-option-${opt.index}`}
                  onClick={() => onChoose(opt.index)}
                >
                  <div className="ui-upgrade-top">
                    <UiIcon
                      id={UPGRADE_STAT_ICON[opt.stat]}
                      size={36}
                      className="ui-upgrade-icon"
                    />
                    <span
                      className="ui-tier-badge"
                      style={{ color: tierMeta.color, backgroundColor: tierMeta.bg }}
                    >
                      {tierMeta.label}
                    </span>
                  </div>
                  <div className="ui-upgrade-name">{opt.name}</div>
                  <div className="ui-upgrade-value" style={{ color: tierMeta.color }}>
                    {opt.valueText}
                  </div>
                  {opt.stat === "pickupRadius" && hud.emp && (
                    <small className="ui-pickup-hint">扩大道具吸引范围和脉冲半径</small>
                  )}
                  <span className="ui-upgrade-cta">选择此项</span>
                </button>
              );
            })}
          </section>

          <aside className="ui-shop-stats ui-levelup-stats" aria-label="当前属性">
            <div className="ui-section-title">当前属性</div>
            <div className="ui-stat-list">
              {statRows.map((row, idx) => (
                <div key={row.label} className="ui-stat-row" data-testid={`levelup-stat-${idx}`}>
                  <span className="ui-stat-label">{row.label}</span>
                  <span className="ui-stat-value">{row.value}</span>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
