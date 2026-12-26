import { type FC, useEffect, useRef } from "react";
import type { AppSettings, UiActions } from "../contract/types";

interface TitleScreenProps {
  settings: Readonly<AppSettings>;
  actions: UiActions;
}

export const TitleScreen: FC<TitleScreenProps> = ({ settings, actions }) => {
  const startRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    startRef.current?.focus();
  }, []);

  const onStart = () => {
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
    <div className="ui-overlay ui-title-overlay" data-testid="title-root">
      <div className="ui-modal ui-title-card">
        <div className="ui-badge-row">
          <span className="ui-pill ui-pill-accent">5 波生存挑战</span>
          <span className="ui-pill">纯走位自动割草</span>
        </div>
        <h1 className="ui-title-heading">大肥鱼战斗爽</h1>
        <p className="ui-title-sub">DeepSeek 算力突围 · 波次清怪与商店合武</p>
        <div className="ui-controls-hint">
          <span>WASD / 方向键移动</span>
          <span>按住左键或开启自动跟随</span>
          <span>Space / Shift 冲刺</span>
          <span>Esc / P 暂停</span>
        </div>
        <button
          ref={startRef}
          type="button"
          className="ui-btn ui-btn-primary ui-btn-lg"
          data-testid="title-start"
          onClick={onStart}
        >
          开始战斗
        </button>
        <div className="ui-title-toggles">
          <button
            type="button"
            className={`ui-btn ui-btn-ghost ${settings.followPointer ? "is-active" : ""}`}
            aria-pressed={settings.followPointer}
            onClick={onToggleFollow}
          >
            自动跟鼠标：{settings.followPointer ? "开" : "关"}
          </button>
          <button
            type="button"
            className={`ui-btn ui-btn-ghost ${settings.muted ? "is-muted" : ""}`}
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
