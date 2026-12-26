import type { FC } from "react";
import type { GameUiProps } from "../contract/types";
import { BattleHud } from "./BattleHud";
import { PauseModal } from "./PauseModal";
import { ResultScreen } from "./ResultScreen";
import { ShopScreen } from "./ShopScreen";
import { TitleScreen } from "./TitleScreen";
import "./styles.css";

export const GameUi: FC<GameUiProps> = ({ snapshot, settings, actions }) => {
  const { phase } = snapshot;

  return (
    <div className="ui-root" data-testid="ui-root">
      {phase === "title" && <TitleScreen settings={settings} actions={actions} />}

      {(phase === "playing" || phase === "wave_sweep" || phase === "paused") && (
        <BattleHud
          phase={phase}
          hud={snapshot.hud}
          settings={settings}
          actions={actions}
          inert={phase === "paused"}
        />
      )}

      {phase === "paused" && (
        <PauseModal hud={snapshot.hud} settings={settings} actions={actions} />
      )}

      {phase === "shop" && snapshot.shop && (
        <ShopScreen
          runId={snapshot.runId}
          hud={snapshot.hud}
          stats={snapshot.stats}
          slots={snapshot.slots}
          shop={snapshot.shop}
          actions={actions}
        />
      )}

      {(phase === "victory" || phase === "gameover") && snapshot.result && (
        <ResultScreen result={snapshot.result} actions={actions} />
      )}
    </div>
  );
};
