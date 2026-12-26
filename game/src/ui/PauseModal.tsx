import type { FC } from "react";
import type { AppSettings, DeepReadonly, HudView, UiActions } from "../contract/types";

interface PauseModalProps {
  hud: DeepReadonly<HudView>;
  settings: Readonly<AppSettings>;
  actions: UiActions;
}

export const PauseModal: FC<PauseModalProps> = ({ hud, settings, actions }) => {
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

  return (
    <div className="ui-overlay ui-pause-overlay" data-testid="pause-root">
      <div className="ui-modal ui-pause-card" role="dialog" aria-label="暂停菜单">
        <h2 className="ui-modal-title">已暂停</h2>
        <p className="ui-modal-sub">
          第 {hud.wave} / {hud.lastWave} 波 · 生命 {hud.hp}/{hud.maxHp} · 金币 {hud.gold}
        </p>
        <div className="ui-modal-actions">
          <button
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
            aria-pressed={settings.followPointer}
            onClick={onToggleFollow}
          >
            自动跟鼠标：{settings.followPointer ? "开" : "关"}
          </button>
          <button
            type="button"
            className={`ui-btn ui-btn-sm ${settings.muted ? "ui-btn-muted" : "ui-btn-ghost"}`}
            aria-pressed={settings.muted}
            onClick={onToggleMute}
          >
            {settings.muted ? "🔇 已静音" : "🔊 音效开"}
          </button>
        </div>
      </div>
    </div>
  );
};
