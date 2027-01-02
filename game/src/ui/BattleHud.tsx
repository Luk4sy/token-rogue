import type { FC, MouseEvent } from "react";
import type {
  AppSettings,
  DeepReadonly,
  GamePhase,
  HudEmpView,
  HudView,
  UiActions,
  UiSnapshot,
} from "../contract/types";
import { BOSS_SKILLS, TIER_META, bossBarColor, formatPhaseSeconds, resolveBossPhase } from "./labels";
import { Minimap } from "./Minimap";
import { UiIcon } from "./UiIcon";

export interface WaveBannerInfo {
  readonly wave: number;
  readonly text: string;
}

export type HudAlertTone =
  | "boss-skill"
  | "boss-gpt"
  | "boss-god"
  | "boss-burnout"
  | "node-warn"
  | "node-active"
  | "node-captured";

export interface HudAlertInfo {
  readonly id: number;
  readonly tone: HudAlertTone;
  readonly text: string;
}

interface BattleHudProps {
  phase: GamePhase;
  slots?: DeepReadonly<UiSnapshot["slots"]>;
  hud: DeepReadonly<HudView>;
  settings: Readonly<AppSettings>;
  actions: UiActions;
  inert?: boolean;
  waveBanner?: WaveBannerInfo | null;
  hudAlert?: HudAlertInfo | null;
}

const clampPct = (value: number) => Math.max(0, Math.min(100, value));

// 战斗中只列当前形态。按实际槽号标记空缺，合并后直接跟随新快照。
const WeaponRack: FC<Pick<BattleHudProps, "slots">> = ({ slots }) => {
  if (!slots?.some(slot => slot?.form?.label?.trim())) return null;
  return (
    <ol className="ui-hud-weapons" aria-label="当前武器" data-testid="hud-weapons">
      {slots.map(slot => {
        if (!slot) return null;
        const tier = TIER_META[slot.tier];
        const current = slot.form?.label?.trim();
        const next = slot.tier < 4 && slot.nextForm?.label?.trim();
        const label = [`槽 ${slot.slot + 1}`, slot.name, tier.label, current, next && `合并后${next}`]
          .filter(Boolean).join("，");
        return (
          <li key={slot.slot} aria-label={label}>
            <span>{slot.slot + 1}</span>
            <UiIcon id={slot.weaponId} size={18} />
            {current && <span className="ui-hud-weapon-name">{slot.name}</span>}
            <b style={{ color: tier.color }}>{tier.label[0]}</b>
            <span>{current || slot.name}</span>
          </li>
        );
      })}
    </ol>
  );
};

const EmpMeter: FC<{ emp: DeepReadonly<HudEmpView> }> = ({ emp }) => {
  const cooling = emp.cooldownSecondsLeft > 0;
  const progress = cooling && emp.cooldownDurationSec > 0
    ? emp.cooldownSecondsLeft / emp.cooldownDurationSec
    : emp.ratio;
  return (
    <div className="ui-emp" data-testid="hud-emp">
      算力充能
      {emp.capped ? " · 本波已满载" : (
        <>
          <div className="ui-meter-track ui-emp-track">
            <div className={`ui-meter-fill ${cooling ? "is-cooling" : ""}`}
              style={{ width: `${clampPct(progress * 100)}%` }} />
          </div>
          {cooling ? `冷却 ${formatPhaseSeconds(emp.cooldownSecondsLeft)}` : `${emp.charge}/${emp.max}`}
        </>
      )}
    </div>
  );
};

const ShieldLockIcon: FC = () => (
  <svg
    className="ui-boss-phase-icon"
    viewBox="0 0 16 16"
    width="12"
    height="12"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M8 1.5L13.5 3.6V7.6C13.5 11.1 11.2 13.7 8 14.8C4.8 13.7 2.5 11.1 2.5 7.6V3.6L8 1.5Z"
      fill="rgba(251, 191, 36, 0.24)"
      stroke="#fde68a"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
    <rect x="5.7" y="7.4" width="4.6" height="3.6" rx="0.9" fill="#fef3c7" />
    <path
      d="M6.6 7.4V6.2C6.6 5.4 7.2 4.8 8 4.8C8.8 4.8 9.4 5.4 9.4 6.2V7.4"
      stroke="#fef3c7"
      strokeWidth="1.3"
      strokeLinecap="round"
    />
  </svg>
);

const BrokenShieldIcon: FC = () => (
  <svg
    className="ui-boss-phase-icon"
    viewBox="0 0 16 16"
    width="12"
    height="12"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M8 1.5L13.5 3.6V7.6C13.5 11.1 11.2 13.7 8 14.8C4.8 13.7 2.5 11.1 2.5 7.6V3.6L8 1.5Z"
      fill="rgba(56, 189, 248, 0.22)"
      stroke="#7dd3fc"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
    <path
      d="M9.1 2.8L6.7 6.8L9.2 8.2L6.9 13.2"
      stroke="#e0f2fe"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const BattleHud: FC<BattleHudProps> = ({
  phase,
  slots,
  hud,
  settings,
  actions,
  inert = false,
  waveBanner = null,
  hudAlert = null,
}) => {
  const hpPct = hud.maxHp > 0 ? clampPct((hud.hp / hud.maxHp) * 100) : 0;
  const xpPct = hud.xpNeed > 0 ? clampPct((hud.xp / hud.xpNeed) * 100) : 0;
  const dashReady = hud.dashCooldownRatio <= 0;
  const dashFillPct = clampPct((1 - hud.dashCooldownRatio) * 100);
  const lowTime = phase === "playing" && hud.secondsLeft <= 5;
  const isSweep = phase === "wave_sweep";
  const isTwins = hud.bosses.some((boss) => boss.enemyId === "gemini_twin");

  const shield = hud.shieldSecondsLeft ?? 0;
  const shieldPct = hud.shieldDurationSec && hud.shieldDurationSec > 0
    ? clampPct(100 * shield / hud.shieldDurationSec) : 100;
  const overclockSec = hud.overclockSecondsLeft ?? 0;
  const showOverclock = overclockSec > 0;
  const overclockDuration =
    hud.overclockDurationSec && hud.overclockDurationSec > 0
      ? hud.overclockDurationSec
      : overclockSec;
  const overclockPct = showOverclock ? clampPct((overclockSec / overclockDuration) * 100) : 0;

  const dataNode = hud.dataNode ?? null;
  const progress = dataNode?.progress ?? 0;
  const wholePct = Math.floor(clampPct(progress * 100));
  // 0.29 × 100 会略小于 29。用原始比例核对下一档，避免把真正未达标的进度向上取整。
  const nodeProgressPct = progress === (wholePct + 1) / 100 ? wholePct + 1 : wholePct;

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
          {(hud.emp || shield > 0) && (
            <div className="ui-pickup-status">
              {shield > 0 && (
                <span className="ui-shield" data-testid="hud-shield"
                  style={{ backgroundSize: `${shieldPct}% 100%` }}>
                  护盾 {formatPhaseSeconds(shield)}
                </span>
              )}
              {hud.emp && <EmpMeter emp={hud.emp} />}
            </div>
          )}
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
          {hudAlert && (
            <div
              key={hudAlert.id}
              className={`ui-hud-alert is-${hudAlert.tone}`}
              data-testid="hud-alert-banner"
              data-alert-tone={hudAlert.tone}
              role="status"
            >
              {hudAlert.tone === "boss-god" && <ShieldLockIcon />}
              {hudAlert.tone === "boss-burnout" && <BrokenShieldIcon />}
              <span className="ui-hud-alert-text">{hudAlert.text}</span>
            </div>
          )}
          {!hudAlert && waveBanner && (
            <div className="ui-hud-alert ui-wave-banner" data-testid="wave-banner" role="status">
              <span className="ui-wave-banner-tag">第 {waveBanner.wave} 波</span>
              {waveBanner.text}
            </div>
          )}
          {isSweep && (
            <div className="ui-sweep-banner" data-testid="hud-sweep">
              波次结束 · 全图吸豆中…
            </div>
          )}
        </div>

        <div className="ui-hud-right">
          {showOverclock && (
            <div className="ui-hud-panel ui-overclock-bar" data-testid="hud-overclock">
              <div className="ui-overclock-head">
                <span className="ui-overclock-label">算力超频 <span>+25% 伤害/攻速</span></span>
                <span className="ui-overclock-timer" data-testid="hud-overclock-timer">
                  {formatPhaseSeconds(overclockSec)}
                </span>
              </div>
              <div className="ui-meter-track ui-overclock-track">
                <div
                  className="ui-meter-fill ui-meter-overclock"
                  style={{ width: `${overclockPct}%` }}
                />
              </div>
            </div>
          )}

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
      </div>

      <WeaponRack slots={slots} />
      {hud.minimap && <Minimap map={hud.minimap} />}

      <div className="ui-hud-bottom">
        <div
          className={`ui-hud-panel ui-dash-box ${dashReady ? "is-ready" : ""}`}
          data-testid="hud-dash"
        >
          <span className="ui-dash-label">冲刺<span> [Space]</span></span>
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
              const bossPhase = resolveBossPhase(boss);
              const isGpt = boss.enemyId === "gpt_boss";
              const phaseClass =
                bossPhase === "god"
                  ? " is-phase-god"
                  : bossPhase === "burnout"
                    ? " is-phase-burnout"
                    : "";
              return (
                <div
                  key={boss.id}
                  className={`ui-hud-panel ui-boss-bar${phaseClass}`}
                  style={{
                    borderColor: color,
                    gridColumn: isTwins ? boss.index + 1 : undefined,
                  }}
                  data-testid={`hud-boss-${boss.index}`}
                  data-boss-color={color}
                  data-boss-phase={isGpt ? undefined : bossPhase}
                  data-gpt-phase={isGpt ? boss.gptPhase : undefined}
                >
                  <div className="ui-boss-head">
                    <div className="ui-boss-title-group">
                      <span className="ui-boss-identity" style={{ color }}>
                        {boss.enemyId === "gemini_twin" && (
                          <span className="ui-twin-label">{boss.index === 0 ? "金" : "紫"}</span>
                        )}
                        <span className="ui-boss-name">{boss.name}</span>
                      </span>
                      {(boss.grokEnraged || boss.activeSkill) && (
                        <span className="ui-boss-skill">
                          {boss.grokEnraged && "狂暴"}
                          {boss.grokEnraged && boss.activeSkill && " · "}
                          {boss.activeSkill && BOSS_SKILLS[boss.activeSkill].name}
                        </span>
                      )}
                      {isGpt && boss.gptPhase != null && (
                        <span className="ui-boss-phase-badge is-gpt" data-testid="hud-gpt-phase">
                          {boss.gptPhase === 2 ? "二阶段 · 全面免责" : "一阶段 · 甩锅弹"}
                        </span>
                      )}
                      {isGpt && (hud.obstacleCount ?? 0) > 0 && (
                        <span className="ui-wall-hint" data-testid="hud-wall-hint">
                          免责墙 ×{hud.obstacleCount} · <kbd>Space</kbd> 冲刺穿墙
                        </span>
                      )}
                      {bossPhase === "god" && (
                        <span
                          className="ui-boss-phase-badge is-god"
                          data-testid={`hud-boss-phase-${boss.index}`}
                        >
                          <ShieldLockIcon />
                          <span>⚡ 成神无敌 {formatPhaseSeconds(boss.bossPhaseSecondsLeft)}</span>
                        </span>
                      )}
                      {bossPhase === "burnout" && (
                        <span
                          className="ui-boss-phase-badge is-burnout"
                          data-testid={`hud-boss-phase-${boss.index}`}
                        >
                          <BrokenShieldIcon />
                          <span>
                            💦 歇菜易伤 {boss.damageTakenMul != null && `×${boss.damageTakenMul}`}
                            {boss.bossPhaseSecondsLeft != null && " · "}
                            {formatPhaseSeconds(boss.bossPhaseSecondsLeft)}
                          </span>
                        </span>
                      )}
                    </div>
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

        {dataNode && (
          <div
            className={`ui-hud-panel ui-node-box is-${dataNode.state}${dataNode.playerInside ? " is-inside" : ""}${dataNode.decaying ? " is-decaying" : ""}${hud.bosses.length > 0 ? " has-bosses" : ""}`}
            data-testid="hud-data-node"
            data-node-state={dataNode.state}
          >
            <span className="ui-node-label">
              节点{dataNode.state === "warning" && "定位"}
            </span>
            <span className="ui-node-timer" data-testid="hud-node-timer">{dataNode.secondsLeft}s</span>
            {dataNode.state === "active" && (
              <div className="ui-meter-track ui-meter-track-node">
                <div
                  className="ui-meter-fill ui-meter-node"
                  style={{ width: `${nodeProgressPct}%` }}
                />
              </div>
            )}
            {dataNode.state === "active" && (
              <span className="ui-node-state" data-testid="hud-data-node-status">
                {dataNode.decaying && "衰减 "}{nodeProgressPct}%
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
