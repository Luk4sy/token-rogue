import type { FC, MouseEvent } from "react";
import type { AppSettings, DeepReadonly, GamePhase, HudView, UiActions } from "../contract/types";
import { bossBarColor } from "./labels";
import { UiIcon } from "./UiIcon";

export interface WaveBannerInfo {
  readonly wave: number;
  readonly text: string;
}

interface BattleHudProps {
  phase: GamePhase;
  hud: DeepReadonly<HudView>;
  settings: Readonly<AppSettings>;
  actions: UiActions;
  inert?: boolean;
  waveBanner?: WaveBannerInfo | null;
}

const clampPct = (value: number) => Math.max(0, Math.min(100, value));

export const BattleHud: FC<BattleHudProps> = ({
  phase,
  hud,
  settings,
  actions,
  inert = false,
  waveBanner = null,
}) => {
  const hpPct = hud.maxHp > 0 ? clampPct((hud.hp / hud.maxHp) * 100) : 0;
  const xpPct = hud.xpNeed > 0 ? clampPct((hud.xp / hud.xpNeed) * 100) : 0;
  const dashReady = hud.dashCooldownRatio <= 0;
  const dashFillPct = clampPct((1 - hud.dashCooldownRatio) * 100);
  const lowTime = phase === "playing" && hud.secondsLeft <= 5;
  const isSweep = phase === "wave_sweep";
  const isTwins = hud.bosses.some((boss) => boss.enemyId === "gemini_twin");

  const blurThen = (fn: () => void) => (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    fn();
  };

  const onToggleMute = blurThen(() => {
    actions.setMuted(!settings.muted);
    actions.cue("click");
  });

  const onToggleFollow = blurThen(() => {
    actions.setFollowPointer(!settings.followPointer);
    actions.cue("click");
  });

  const onPause = blurThen(() => {
    const res = actions.dispatch({ type: "pause" });
    actions.cue(res.ok ? "click" : "denied");
  });

  return (
    <div className="ui-hud" data-testid="hud-root" inert={inert} aria-hidden={inert || undefined}>
      <div className="ui-hud-top">
        <div className="ui-hud-panel ui-hud-vitals" data-testid="hud-vitals">
          <div className="ui-meter-inline">
            <span className="ui-meter-label">生命</span>
            <div className="ui-meter-track ui-meter-track-hp">
              <div className="ui-meter-fill ui-meter-hp" style={{ width: `${hpPct}%` }} />
            </div>
            <span className="ui-meter-val" data-testid="hud-hp">
              {hud.hp} / {hud.maxHp}
            </span>
          </div>
          <span className="ui-hud-sep" aria-hidden="true" />
          <div className="ui-meter-inline">
            <UiIcon id="xp" size={18} />
            <span className="ui-meter-label" data-testid="hud-level">
              Lv.{hud.level}
            </span>
            <div className="ui-meter-track ui-meter-track-xp">
              <div className="ui-meter-fill ui-meter-xp" style={{ width: `${xpPct}%` }} />
            </div>
            <span className="ui-meter-val" data-testid="hud-xp">
              {hud.xp} / {hud.xpNeed}
            </span>
          </div>
          <span className="ui-hud-sep" aria-hidden="true" />
          <span className="ui-gold-badge" data-testid="hud-gold">
            <UiIcon id="gold" size={18} />
            <span>{hud.gold}</span>
          </span>
        </div>

        <div className="ui-hud-center">
          <div
            className={`ui-hud-panel ui-hud-wave ${lowTime ? "is-urgent" : ""}`}
            data-testid="hud-wave-panel"
          >
            <span className="ui-wave-label" data-testid="hud-wave">
              第 {hud.wave} / {hud.lastWave} 波
            </span>
            <span className="ui-wave-timer" data-testid="hud-timer">
              {hud.secondsLeft}s
            </span>
          </div>
          {isSweep && (
            <div className="ui-sweep-banner" data-testid="hud-sweep">
              波次结束 · 全图吸豆中…
            </div>
          )}
        </div>

        <div className="ui-hud-actions" data-testid="hud-actions">
          <button
            type="button"
            className={`ui-btn ui-btn-sm ${settings.followPointer ? "ui-btn-accent" : "ui-btn-ghost"}`}
            data-testid="hud-follow"
            aria-pressed={settings.followPointer}
            tabIndex={inert ? -1 : undefined}
            onClick={onToggleFollow}
          >
            跟鼠标：{settings.followPointer ? "开" : "关"}
          </button>
          <button
            type="button"
            className={`ui-btn ui-btn-sm ${settings.muted ? "ui-btn-muted" : "ui-btn-ghost"}`}
            data-testid="hud-mute"
            aria-pressed={settings.muted}
            tabIndex={inert ? -1 : undefined}
            onClick={onToggleMute}
          >
            <UiIcon id={settings.muted ? "sound_off" : "sound_on"} size={18} />
            <span>{settings.muted ? "静音" : "声音"}</span>
          </button>
          <button
            type="button"
            className={`ui-btn ui-btn-sm ui-btn-ghost ${isSweep ? "is-blocked" : ""}`}
            data-testid="hud-pause"
            aria-disabled={isSweep}
            tabIndex={inert ? -1 : undefined}
            onClick={onPause}
          >
            <UiIcon id="pause" size={18} />
            <span>暂停</span>
          </button>
        </div>
      </div>

      {waveBanner && (
        <div className="ui-wave-banner" data-testid="wave-banner" role="status">
          <span className="ui-wave-banner-tag">第 {waveBanner.wave} 波</span>
          <span className="ui-wave-banner-text">{waveBanner.text}</span>
        </div>
      )}

      <div className="ui-hud-bottom">
        <div
          className={`ui-hud-panel ui-dash-box ${dashReady ? "is-ready" : ""}`}
          data-testid="hud-dash"
        >
          <span className="ui-dash-label">冲刺 [Space]</span>
          <div className="ui-meter-track ui-meter-track-dash">
            <div className="ui-meter-fill ui-meter-dash" style={{ width: `${dashFillPct}%` }} />
          </div>
          <span className="ui-dash-state">{dashReady ? "就绪" : "冷却中"}</span>
        </div>

        {hud.bosses.length > 0 && (
          <div
            className={`ui-boss-list ${isTwins ? "is-twins" : "is-single"}`}
            data-testid="hud-boss-list"
          >
            {hud.bosses.map((boss) => {
              const pct = boss.maxHp > 0 ? clampPct((boss.hp / boss.maxHp) * 100) : 0;
              const color = bossBarColor(boss.enemyId, boss.index);
              return (
                <div
                  key={boss.id}
                  className="ui-hud-panel ui-boss-bar"
                  style={{
                    borderColor: color,
                    gridColumn: isTwins ? boss.index + 1 : undefined,
                  }}
                  data-testid={`hud-boss-${boss.index}`}
                  data-boss-color={color}
                >
                  <div className="ui-boss-head">
                    <span className="ui-boss-name" style={{ color }}>
                      {boss.name}
                    </span>
                    <span className="ui-boss-hp">
                      {Math.ceil(boss.hp)} / {boss.maxHp}
                    </span>
                  </div>
                  <div className="ui-meter-track ui-boss-track">
                    <div
                      className="ui-meter-fill"
                      style={{ width: `${pct}%`, backgroundColor: color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
