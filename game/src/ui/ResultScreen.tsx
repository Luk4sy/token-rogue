import type { FC } from "react";
import type { DeepReadonly, ResultView, UiActions } from "../contract/types";
import { formatDuration } from "./labels";

interface ResultScreenProps {
  result: DeepReadonly<ResultView>;
  actions: UiActions;
}

export const ResultScreen: FC<ResultScreenProps> = ({ result, actions }) => {
  const isVictory = result.outcome === "victory";
  const onRestart = () => {
    actions.cue("click");
    actions.startRun();
  };

  return (
    <div className="ui-overlay ui-result-overlay" data-testid="result-root">
      <div className={`ui-modal ui-result-card ${isVictory ? "is-victory" : "is-gameover"}`}>
        <div className="ui-result-tag">{isVictory ? "VICTORY" : "GAME OVER"}</div>
        <h2 className="ui-result-title">{isVictory ? "🎉 通关完成！" : "💀 挑战失败"}</h2>
        <p className="ui-modal-sub">
          {isVictory ? "大肥鱼突破封锁，灰盒流程已走通。" : "别灰心，再来一局试试不同走位与配装。"}
        </p>

        <dl className="ui-result-grid">
          <div className="ui-result-item">
            <dt>到达波次</dt>
            <dd>第 {result.waveReached} 波</dd>
          </div>
          <div className="ui-result-item">
            <dt>存活时长</dt>
            <dd>{formatDuration(result.secondsPlayed)}</dd>
          </div>
          <div className="ui-result-item">
            <dt>累计击杀</dt>
            <dd>{result.kills}</dd>
          </div>
          <div className="ui-result-item">
            <dt>累计金币</dt>
            <dd>💰 {result.goldCollected}</dd>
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
            <dt>最高输出武器</dt>
            <dd>
              {result.topWeapon
                ? `${result.topWeapon.name}（${result.topWeapon.damage} 伤害）`
                : "暂无输出"}
            </dd>
          </div>
        </dl>

        <button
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
