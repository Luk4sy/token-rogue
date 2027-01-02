import { Arsenal, Fluke, type Loadout } from "./Tide";
import { type FC, type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { DeepReadonly, GameUiProps, MetaView, ResultView, UiActions } from "../contract/types";
import { formatDuration } from "./labels";
import { PageBackdrop } from "./PageBackdrop";
import { MetaEntry } from "./MetaRoom";
import { UiIcon } from "./UiIcon";

const rewardLabels = {
  waves: "波次", kills: "击杀", nodes: "占点", grok: "Grok", gemini: "双子",
  gpt: "GPT", victory: "通关", bonus: "回流加成",
} as const;

const settlementLabels: Record<NonNullable<MetaView["settlement"]>["status"], string> = {
  pending: "入账处理中",
  credited: "已到账并保存",
  session: "仅本页有效，未保存",
  failed: "入账失败",
  cleared: "已清档",
};

interface ResultScreenProps {
  slots?: Loadout;
  runId?: number;
  lastWave?: number;
  result: DeepReadonly<ResultView>;
  actions: UiActions;
  meta?: GameUiProps["meta"];
}

export const ResultScreen: FC<ResultScreenProps> = ({ slots, runId, lastWave, result, actions, meta }) => {
  // 旧局事务可以迟到，不能从余额或产出推断本局已到账。
  const incoming = meta?.settlement;
  const [lastMatch, setLastMatch] = useState<MetaView["settlement"]>();
  useEffect(() => {
    if (!incoming || incoming.runId === runId) setLastMatch(incoming);
  }, [incoming, runId]);
  const current = incoming && incoming.runId !== runId ? lastMatch : incoming;
  const settlement = current && current.runId === runId ? current.status : undefined;
  const restartRef = useRef<HTMLButtonElement>(null);
  // 记录结算页挂载后新按下的 Enter / Space：此前一直按住的键必须松开再重新按下才算确认重开
  const freshKeyDownRef = useRef<Set<string>>(new Set());
  const ignoreNextClickRef = useRef(false);

  useEffect(() => {
    restartRef.current?.focus();
    const clearKeys = () => {
      freshKeyDownRef.current.clear();
    };
    window.addEventListener("blur", clearKeys);
    return () => window.removeEventListener("blur", clearKeys);
  }, []);

  const isVictory = result.outcome === "victory";
  const gptKills = result.gptKills ?? 0;
  const hasGptStats = result.gptKills != null || result.wallsDestroyed != null || lastWave === 8;
  const survived = result.clearReason === "timeout";
  const title = !isVictory ? "上下文用完了" : survived ? "生存通关！" : "高墙拍碎了！";
  let subtitle = "本局挑战完成";
  if (!isVictory) {
    const cause = result.killedBy ? `被「${result.killedBy.name}」击倒，` : "";
    subtitle = `${cause}止步第 ${result.waveReached} 波`;
  } else if (survived) {
    subtitle = "你撑到了最后";
  } else if (result.clearReason === "bosses_dead") {
    if (gptKills > 0) subtitle = "已击败合规总裁 GPT";
    else if (!hasGptStats && lastWave === 5) subtitle = "双子已被击倒";
    else subtitle = "已击败关底 Boss";
  }

  const onRestart = () => {
    if (ignoreNextClickRef.current) {
      ignoreNextClickRef.current = false;
      return;
    }
    actions.cue("click");
    actions.startRun();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const entry = e.currentTarget.querySelector<HTMLButtonElement>('[data-testid="meta-open"]');
      if (entry && e.target === restartRef.current) entry.focus();
      else restartRef.current?.focus();
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      if (e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      freshKeyDownRef.current.add(e.key);
    }
  };

  const onKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === " ") {
      if (!freshKeyDownRef.current.has(" ")) {
        e.preventDefault();
        e.stopPropagation();
        ignoreNextClickRef.current = true;
        queueMicrotask(() => {
          ignoreNextClickRef.current = false;
        });
        return;
      }
      freshKeyDownRef.current.delete(" ");
      return;
    }
    if (e.key === "Enter") {
      freshKeyDownRef.current.delete("Enter");
    }
  };

  return (
    <div
      className="ui-overlay ui-result-overlay"
      data-testid="result-root"
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    >
      <PageBackdrop page={isVictory ? "victory" : "gameover"} />
      <div
        className={`ui-modal ui-result-card ${meta ? "has-meta" : ""} ${isVictory ? "is-victory" : "is-gameover"}`}
        role="dialog"
        aria-modal="true"
        aria-label={isVictory ? "通关结算" : "阵亡结算"}
      >
        <div className="ui-result-tag">{isVictory ? "VICTORY" : "GAME OVER"}</div>
        <h2 className="ui-result-title" data-testid="result-title">
          {title}
        </h2>
        <p className="ui-modal-sub ui-result-subtitle" data-testid="result-subtitle">
          {subtitle}
        </p>

        <dl className={`ui-result-grid${hasGptStats ? " has-gpt-stats" : ""}`}>
          <div className="ui-result-item">
            <dt>到达波次</dt>
            <dd>第 {result.waveReached} 波</dd>
          </div>
          <div className="ui-result-item">
            <dt>用时</dt>
            <dd>{formatDuration(result.secondsPlayed)}</dd>
          </div>
          <div className="ui-result-item">
            <dt>击杀数</dt>
            <dd>{result.kills}</dd>
          </div>
          <div className="ui-result-item">
            <dt>获得金币</dt>
            <dd className="ui-result-gold">
              <UiIcon id="gold" size={18} />
              <span>{result.goldCollected}</span>
            </dd>
          </div>
          <div className="ui-result-item">
            <dt>最终等级</dt>
            <dd>Lv.{result.level}</dd>
          </div>
          <div className="ui-result-item">
            <dt>冲刺次数</dt>
            <dd>{result.dashCount}</dd>
          </div>
          {hasGptStats && (
            <>
              <div className="ui-result-item">
                <dt>击杀 GPT</dt>
                <dd data-testid="result-gpt-kills">{gptKills}</dd>
              </div>
              <div className="ui-result-item">
                <dt>拆毁免责墙</dt>
                <dd data-testid="result-walls">{result.wallsDestroyed ?? 0} 段</dd>
              </div>
            </>
          )}
          <div className="ui-result-item ui-result-item-wide">
            <dt>最强武器</dt>
            <dd>
              {result.topWeapon
                ? `${result.topWeapon.name}（${result.topWeapon.damage} 伤害）`
                : "暂无输出"}
            </dd>
          </div>
        </dl>
        <Arsenal slots={slots} compact />

        {result.shardsEarned != null && (
          <section className="ui-shards" aria-label="本局结晶明细">
            <div className="ui-shard-heading">
              <strong>本局产出 {result.shardsEarned} 算力结晶</strong>
              <span role="status" data-testid="shard-settlement" data-status={settlement}>
                {settlement ? settlementLabels[settlement] : "入账状态未确认"}
              </span>
            </div>
            {result.shardBreakdown && (
              <div className="ui-shard-grid">
                {(Object.keys(rewardLabels) as (keyof typeof rewardLabels)[]).map(key => (
                  <span key={key}>{rewardLabels[key]} <b>+{result.shardBreakdown?.[key] ?? 0}</b></span>
                ))}
              </div>
            )}
          </section>
        )}
        {meta && <MetaEntry meta={meta} actions={actions} result />}
        <button
          ref={restartRef}
          type="button"
          className="ui-btn ui-btn-primary ui-btn-lg"
          data-testid="result-restart"
          onClick={onRestart}
        >
          <Fluke />再来一局
        </button>
      </div>
    </div>
  );
};
