import { Fluke, Whale } from "./Tide";
import { type FC, useEffect, useRef, useState } from "react";
import type { AppSettings, GameUiProps, UiActions } from "../contract/types";
import {
  assetUrl,
  type BackdropStatus,
  isBackdropLoaded,
  PageBackdrop,
} from "./PageBackdrop";
import { MetaEntry } from "./MetaRoom";
import { UiIcon } from "./UiIcon";

interface TitleScreenProps {
  lastWave?: number;
  settings: Readonly<AppSettings>;
  actions: UiActions;
  meta?: GameUiProps["meta"];
}

export const TitleScreen: FC<TitleScreenProps> = ({ settings, actions, meta, lastWave }) => {
  const startRef = useRef<HTMLButtonElement>(null);
  const [bgStatus, setBgStatus] = useState<BackdropStatus>(() =>
    isBackdropLoaded("title") ? "cached" : "loading",
  );
  const [heroFailed, setHeroFailed] = useState(false);


  const showFallbackHero = bgStatus === "failed" && !heroFailed;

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
      <PageBackdrop page="title" onStatusChange={setBgStatus} />

      <div className="title-water" style={{ backgroundImage: `url("${assetUrl("assets/pages/title_bg.webp")}")` }} />
      <Whale />
      <div className="ui-title-layout">
        <div className="ui-title-brand">
          {showFallbackHero && (
            <img
              src={assetUrl("assets/deepseek.png")}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="ui-title-fallback-hero"
              data-testid="title-fallback-hero"
              onError={() => setHeroFailed(true)}
            />
          )}
          <h1
            className="ui-title-heading"
            data-testid="title-heading"
          >
            <span className="ui-title-main">Token Rogue</span>
            <span className="ui-title-sep">：</span>
            <span className="ui-title-tagline">国模战斗爽</span>
          </h1>
        </div>

        <div className="ui-title-panel">
          <div className="ui-modal ui-title-card" data-testid="title-card">
            <div className="ui-badge-row">
              <span className="ui-pill ui-pill-accent">{lastWave ? `${lastWave} 波` : ""}生存挑战</span>
              <span className="ui-pill">纯走位自动割草</span>
            </div>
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
              <Fluke />开始战斗
            </button>
            {meta && <MetaEntry meta={meta} actions={actions} />}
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
                <UiIcon id={settings.muted ? "sound_off" : "sound_on"} size={18} />
                <span>{settings.muted ? "已静音" : "音效开"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
