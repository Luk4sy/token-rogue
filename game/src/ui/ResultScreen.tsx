import { type FC, type KeyboardEvent, useEffect, useRef } from "react";
import type { DeepReadonly, ResultView, UiActions } from "../contract/types";
import { formatDuration } from "./labels";
import { PageBackdrop } from "./PageBackdrop";
import { UiIcon } from "./UiIcon";

interface ResultScreenProps {
  result: DeepReadonly<ResultView>;
  actions: UiActions;
}

export const ResultScreen: FC<ResultScreenProps> = ({ result, actions }) => {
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
  const title = isVictory ? "高墙拍碎了！" : "上下文用完了";
  const subtitle = isVictory
    ? result.clearReason === "bosses_dead"
      ? "双子已被击倒"
      : result.clearReason === "timeout"
        ? "你撑到了最后"
        : "本局挑战完成"
    : result.killedBy
      ? `被「${result.killedBy.name}」击倒，止步第 ${result.waveReached} 波`
      : `止步第 ${result.waveReached} 波`;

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
      restartRef.current?.focus();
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
        className={`ui-modal ui-result-card ${isVictory ? "is-victory" : "is-gameover"}`}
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

        <dl className="ui-result-grid">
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
          <div className="ui-result-item ui-result-item-wide">
            <dt>最强武器</dt>
            <dd>
              {result.topWeapon
                ? `${result.topWeapon.name}（${result.topWeapon.damage} 伤害）`
                : "暂无输出"}
            </dd>
          </div>
        </dl>

        <button
          ref={restartRef}
          type="button"
          className="ui-btn ui-btn-primary ui-btn-lg"
          data-testid="result-restart"
          onClick={onRestart}
        >
          再来一局
        </button>
      </div>
    </div>
  );
};
