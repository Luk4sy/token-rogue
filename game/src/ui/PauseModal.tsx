import { type FC, type KeyboardEvent, useEffect, useState, useRef } from "react";
import type { StatsView, AppSettings, DeepReadonly, HudView, UiActions } from "../contract/types";
import { UiIcon } from "./UiIcon";

import { Arsenal, Fluke, Whale, type Loadout } from "./Tide";
import { buildStatRows } from "./labels";

interface PauseModalProps {
  slots?: Loadout;
  stats?: DeepReadonly<StatsView>;
  hud: DeepReadonly<HudView>;
  settings: Readonly<AppSettings>;
  actions: UiActions;
}

export const PauseModal: FC<PauseModalProps> = ({ hud, settings, actions, slots, stats }) => {
  const [panel, setPanel] = useState<"gear" | "settings" | null>(null);
  const toggle = (name: "gear" | "settings") => {
    actions.cue("click");
    setPanel(panel === name ? null : name);
  };
  const modalRef = useRef<HTMLDivElement>(null);
  const resumeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    resumeRef.current?.focus();
  }, []);

  const onResume = () => {
    const res = actions.dispatch({ type: "resume" });
    actions.cue(res.ok ? "click" : "denied");
  };
  const onRestart = () => {
    actions.cue("click");
    actions.startRun();
  };
  const onToggleMute = () => {
    actions.setMuted(!settings.muted);
    actions.cue("click");
  };
  const onToggleFollow = () => {
    actions.setFollowPointer(!settings.followPointer);
    actions.cue("click");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    const modal = modalRef.current;
    if (!modal) return;
    const focusables = Array.from(
      modal.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
    );
    if (focusables.length === 0) return;
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const active = document.activeElement as HTMLElement | null;

    if (!active || !modal.contains(active)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
      return;
    }
    if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="ui-overlay ui-pause-overlay" data-testid="pause-root" onKeyDown={onKeyDown}>
      <div
        ref={modalRef}
        className="pause-menu"
        role="dialog"
        aria-modal="true"
        aria-label="暂停菜单"
      >
        <Whale />
        <h2>暂停</h2>
        <p>第 {hud.wave} / {hud.lastWave} 波 · 生命 {hud.hp}/{hud.maxHp} · 金币 {hud.gold}</p>
        <nav aria-label="暂停操作">
          <button ref={resumeRef} data-testid="pause-resume" onClick={onResume}><Fluke />继续战斗</button>
          <button aria-expanded={panel === "gear"} data-testid="pause-gear" onClick={() => toggle("gear")}>
            <Fluke />查看装备与属性
          </button>
          <button aria-expanded={panel === "settings"} data-testid="pause-settings" onClick={() => toggle("settings")}>
            <Fluke />设置
          </button>
          <button data-testid="pause-restart" onClick={onRestart}><Fluke />重新开始</button>
          <svg className="ripple" viewBox="0 0 240 12" aria-hidden="true">
            <path fill="none" stroke="currentColor" d="M0 6C54 17 48-6 102 6S175-6 238 8M26 9Q67 1 101 8T212 5"/>
          </svg>
        </nav>
        {panel === "gear" && <section className="drawer" aria-label="装备与属性">
          <h3>当前武器</h3>
          <Arsenal slots={slots} />
          <h3>角色属性</h3>
          <dl>{stats && buildStatRows(stats, hud.emp).map(row =>
            <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>
          )}</dl>
        </section>}
        {panel === "settings" && <section className="drawer ui-pause-toggles" aria-label="设置">
          <button
            type="button"
            className={`ui-btn ui-btn-sm ${settings.followPointer ? "ui-btn-accent" : "ui-btn-ghost"}`}
            data-testid="pause-follow"
            aria-pressed={settings.followPointer}
            onClick={onToggleFollow}
          >
            自动跟鼠标：{settings.followPointer ? "开" : "关"}
          </button>
          <button
            type="button"
            className={`ui-btn ui-btn-sm ${settings.muted ? "ui-btn-muted" : "ui-btn-ghost"}`}
            data-testid="pause-mute"
            aria-pressed={settings.muted}
            onClick={onToggleMute}
          >
            <UiIcon id={settings.muted ? "sound_off" : "sound_on"} size={18} />
            <span>{settings.muted ? "已静音" : "音效开"}</span>
          </button>
        </section>}
      </div>
    </div>
  );
};
