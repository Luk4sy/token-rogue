/** 开发面板：不等 UI 也能触发每一种操作和声音，并看到事件。不是游戏界面。 */
import { useState, useSyncExternalStore } from "react";
import type { CommandResult, GameUiProps } from "../../contract/types";
import type { EventLog } from "./eventLog";

export function DevPanel({ snapshot, settings, actions, eventLog }: GameUiProps & { eventLog: EventLog }) {
  const [lastResult, setLastResult] = useState("");
  const logText = useSyncExternalStore(eventLog.subscribe, eventLog.getText);
  const { hud, shop, phase } = snapshot;
  const run = (command: Parameters<typeof actions.dispatch>[0]) => {
    const result: CommandResult = actions.dispatch(command);
    if (!result.ok) actions.cue("denied");
    setLastResult(`${command.type}：${result.ok ? "成功" : result.reason}`);
  };
  return (
    <aside className="dev-panel" data-testid="dev-panel">
      <b>开发面板</b>
      <div data-testid="dev-status">
        {phase}｜血 {hud.hp}/{hud.maxHp}｜金币 {hud.gold}｜等级 {hud.level}｜剩余 {hud.secondsLeft}s
      </div>
      <div>
        <button onClick={actions.startRun}>开始 / 重开</button>
        <button onClick={() => run({ type: "pause" })}>暂停</button>
        <button onClick={() => run({ type: "resume" })}>继续</button>
      </div>
      <div>
        <button onClick={() => actions.setMuted(!settings.muted)}>静音：{settings.muted ? "开" : "关"}</button>
        <button onClick={() => actions.setFollowPointer(!settings.followPointer)}>
          跟鼠标：{settings.followPointer ? "开" : "关"}
        </button>
        <button onClick={() => actions.cue("click")}>点击声</button>
        <button onClick={() => actions.cue("denied")}>被拒声</button>
      </div>
      {shop && (
        <>
          {shop.cards.map((card) => (
            <div key={card.index}>
              <button onClick={() => run({ type: "buy_card", index: card.index })}>
                买 {card.icon}{card.name} {card.price}
              </button>
              {card.statLines.map((l) => `${l.label} ${l.value}`).join("｜")}
              {card.buyBlock && `（${card.buyBlock}）`}
            </div>
          ))}
          <div>
            <button onClick={() => run({ type: "reroll_shop" })}>刷新 {shop.rerollPrice}</button>
            <button onClick={() => run({ type: "merge_all" })}>一键合并</button>
            <button onClick={() => run({ type: "leave_shop" })}>离开</button>
          </div>
          <div>
            {snapshot.slots.map((slot) => slot && (
              <button key={slot.slot} onClick={() => run({ type: "sell_weapon", slot: slot.slot })}>
                卖 {slot.icon}{slot.tier} 阶 {slot.sellPrice}
              </button>
            ))}
          </div>
        </>
      )}
      <div>{lastResult}</div>
      <pre data-testid="dev-events">{logText}</pre>
    </aside>
  );
}
