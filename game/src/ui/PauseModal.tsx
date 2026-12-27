import { type FC, type KeyboardEvent, useEffect, useRef } from "react";
import type { AppSettings, DeepReadonly, HudView, UiActions } from "../contract/types";
import { UiIcon } from "./UiIcon";

interface PauseModalProps {
  hud: DeepReadonly<HudView>;
  settings: Readonly<AppSettings>;
  actions: UiActions;
}

export const PauseModal: FC<PauseModalProps> = ({ hud, settings, actions }) => {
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
        className="ui-modal ui-pause-card"
        role="dialog"
        aria-modal="true"
        aria-label="暂停菜单"
      >
        <h2 className="ui-modal-title">已暂停</h2>
        <p className="ui-modal-sub">
          第 {hud.wave} / {hud.lastWave} 波 · 生命 {hud.hp}/{hud.maxHp} · 金币 {hud.gold}
        </p>
        <div className="ui-modal-actions">
          <button
            ref={resumeRef}
            type="button"
            className="ui-btn ui-btn-primary ui-btn-lg"
            data-testid="pause-resume"
            onClick={onResume}
          >
            继续战斗
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-danger ui-btn-lg"
            data-testid="pause-restart"
            onClick={onRestart}
          >
            重新开始
          </button>
        </div>
        <div className="ui-pause-toggles">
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
        </div>
      </div>
    </div>
  );
};
