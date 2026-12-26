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

  // 打开升级页或连选进入下一次时，保证焦点落在选项内
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !container.contains(document.activeElement)) {
      optionRefs.current[0]?.focus();
    }
  }, [upgrade.remaining]);

  const onChoose = (index: CardIndex) => {
    const res = actions.dispatch({ type: "choose_upgrade", index });
    if (!res.ok) {
      actions.cue("denied");
      setNotice(REJECT_LABEL[res.reason]);
      return;
    }
    // 升级选中声音由引擎事件 upgrade_chosen 触发，UI 不再发 click
    setNotice(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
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

  const statRows = buildStatRows(stats);

  return (
    <div
      className="ui-overlay ui-levelup-overlay"
      data-testid="levelup-root"
      onKeyDown={onKeyDown}
    >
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
                    <span className="ui-upgrade-icon" aria-hidden="true">
                      {opt.icon}
                    </span>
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
