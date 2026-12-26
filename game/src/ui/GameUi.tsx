import { type FC, useEffect, useRef, useState } from "react";
import type { GameUiProps } from "../contract/types";
import { BattleHud, type WaveBannerInfo } from "./BattleHud";
import { LevelUpScreen } from "./LevelUpScreen";
import { PauseModal } from "./PauseModal";
import { ResultScreen } from "./ResultScreen";
import { ShopScreen } from "./ShopScreen";
import { TitleScreen } from "./TitleScreen";
import { WAVE_BANNER_TEXT } from "./labels";
import "./styles.css";

const WAVE_BANNER_MS = 1500;
const GAMEOVER_HOLD_MS = 600;

export const GameUi: FC<GameUiProps> = ({ snapshot, settings, actions }) => {
  const { phase, runId } = snapshot;
  const wave = snapshot.hud.wave;

  // 每波开波横幅：按 (runId, wave) 去重，暂停恢复不重复，重开或进下一波再次出现，停 1.5s
  const lastBannerKeyRef = useRef<string | null>(null);
  const [waveBanner, setWaveBanner] = useState<WaveBannerInfo | null>(null);

  useEffect(() => {
    if (phase !== "playing" || wave <= 0) {
      setWaveBanner(null);
      return;
    }
    const key = `${runId}:${wave}`;
    if (lastBannerKeyRef.current === key) return;
    lastBannerKeyRef.current = key;
    const text = WAVE_BANNER_TEXT[wave];
    if (!text) return;
    setWaveBanner({ wave, text });
    const timer = window.setTimeout(() => {
      setWaveBanner(null);
    }, WAVE_BANNER_MS);
    return () => window.clearTimeout(timer);
  }, [phase, runId, wave]);

  // 阵亡后先停 0.6 秒再弹出结算页，期间保留战斗 HUD 且拦截按键和点击
  const [gameoverReadyRunId, setGameoverReadyRunId] = useState<number | null>(null);

  useEffect(() => {
    if (phase !== "gameover") {
      setGameoverReadyRunId(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setGameoverReadyRunId(runId);
    }, GAMEOVER_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [phase, runId]);

  const gameoverWaiting = phase === "gameover" && gameoverReadyRunId !== runId;

  useEffect(() => {
    if (!gameoverWaiting) return;
    const blockKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", blockKey, true);
    window.addEventListener("keyup", blockKey, true);
    return () => {
      window.removeEventListener("keydown", blockKey, true);
      window.removeEventListener("keyup", blockKey, true);
    };
  }, [gameoverWaiting]);

  const showHud =
    phase === "playing" || phase === "wave_sweep" || phase === "paused" || gameoverWaiting;
  const showResult =
    (phase === "victory" || (phase === "gameover" && !gameoverWaiting)) && snapshot.result !== null;

  return (
    <div className="ui-root" data-testid="ui-root">
      {phase === "title" && <TitleScreen settings={settings} actions={actions} />}

      {showHud && (
        <BattleHud
          phase={phase}
          hud={snapshot.hud}
          settings={settings}
          actions={actions}
          inert={phase === "paused" || gameoverWaiting}
          waveBanner={phase === "playing" ? waveBanner : null}
        />
      )}

      {gameoverWaiting && <div className="ui-gameover-hold" data-testid="gameover-hold" />}

      {phase === "paused" && (
        <PauseModal hud={snapshot.hud} settings={settings} actions={actions} />
      )}

      {phase === "levelup" && snapshot.upgrade && (
        <LevelUpScreen
          hud={snapshot.hud}
          stats={snapshot.stats}
          upgrade={snapshot.upgrade}
          actions={actions}
        />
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

      {showResult && snapshot.result && (
        <ResultScreen result={snapshot.result} actions={actions} />
      )}
    </div>
  );
};
