import { type FC, useEffect, useRef, useState } from "react";
import type { BossPhase, DataNodePhase, GamePhase, GameUiProps } from "../contract/types";
import { BattleHud, type HudAlertInfo, type HudAlertTone, type WaveBannerInfo } from "./BattleHud";
import { LevelUpScreen, UPGRADE_INPUT_GUARD_MS } from "./LevelUpScreen";
import { scheduleBattleBackdropPreload } from "./PageBackdrop";
import { PauseModal } from "./PauseModal";
import { ResultScreen } from "./ResultScreen";
import { ShopScreen } from "./ShopScreen";
import { TitleScreen } from "./TitleScreen";
import { preloadIconAtlas } from "./UiIcon";
import { BOSS_PHASE_ALERT_TEXT, BOSS_SKILLS, NODE_ALERT_TEXT, resolveBossPhase, waveBannerText } from "./labels";
import "./styles.css";
import "./glass.css";
import "./hud.css";

const WAVE_BANNER_MS = 1500;
export const HUD_ALERT_MS = 1200;
const GAMEOVER_HOLD_MS = 600;

export const GameUi: FC<GameUiProps> = ({ snapshot, settings, actions, meta }) => {
  const { phase, runId } = snapshot;
  const { wave, lastWave } = snapshot.hud;
  const bannerText = waveBannerText(snapshot.hud);
  const gptPhase = snapshot.hud.bosses.find(b => b.enemyId === "gpt_boss")?.gptPhase;

  const enraged = snapshot.hud.bosses.some(b => b.grokEnraged);
  const skill = snapshot.hud.bosses.find(b => b.activeSkill)?.activeSkill ?? null;
  const geminiBoss = snapshot.hud.bosses.find((b) => b.enemyId === "gemini_twin");
  const geminiPhase = geminiBoss ? resolveBossPhase(geminiBoss) : "normal";
  const dataNodeId = snapshot.hud.dataNode?.id ?? null;
  const dataNodeState: DataNodePhase | null = snapshot.hud.dataNode?.state ?? null;
  const nodesCaptured = snapshot.hud.nodesCaptured;

  // 从升级或波末吸豆切入商店时同步开启短暂防误触保护，避免最后一次升级双击穿透买卡
  const prevPhaseRef = useRef<GamePhase | null>(null);
  const shopEntryGuardUntilRef = useRef<number>(0);
  if (prevPhaseRef.current !== phase) {
    if (
      phase === "shop" &&
      (prevPhaseRef.current === "levelup" || prevPhaseRef.current === "wave_sweep")
    ) {
      shopEntryGuardUntilRef.current = Date.now() + UPGRADE_INPUT_GUARD_MS;
    } else if (phase !== "shop") {
      shopEntryGuardUntilRef.current = 0;
    }
    prevPhaseRef.current = phase;
  }

  // 每波开波横幅：按 (runId, wave) 去重，暂停恢复不重复，重开或进下一波再次出现，停 1.5s
  const lastBannerKeyRef = useRef<string | null>(null);
  const [waveBanner, setWaveBanner] = useState<WaveBannerInfo | null>(null);

  useEffect(() => {
    if (phase !== "playing" || wave <= 0) {
      setWaveBanner(null);
      return;
    }
    const key = `${runId}:${wave}:${bannerText}`;
    if (lastBannerKeyRef.current === key) return;
    lastBannerKeyRef.current = key;
    setWaveBanner(bannerText ? { wave, text: bannerText } : null);
    const timer = window.setTimeout(() => {
      setWaveBanner(null);
    }, WAVE_BANNER_MS);
    return () => window.clearTimeout(timer);
  }, [phase, runId, wave, bannerText]);

  // 顶部安全区轻量短横幅（1.2s 淡出）：监测 Boss 切态、数据节点激活与占满
  const alertSeqRef = useRef(0);
  const alertTrackerRef = useRef<{
    runId: number;
    skill: typeof skill;
    enraged: boolean;
    geminiPhase: BossPhase;
    gptPhase: typeof gptPhase;
    nodeId: number | null;
    nodeState: DataNodePhase | null;
    nodesCaptured: number;
  } | null>(null);
  const [alerts, setAlerts] = useState<HudAlertInfo[]>([]);
  const hudAlert = alerts[0];

  useEffect(() => {
    if (phase !== "playing") {
      setAlerts([]);
      return;
    }

    const previous = alertTrackerRef.current?.runId === runId ? alertTrackerRef.current : null;
    alertTrackerRef.current = {
      runId, skill, enraged, geminiPhase, gptPhase, nodeId: dataNodeId, nodeState: dataNodeState,
      nodesCaptured: nodesCaptured ?? previous?.nodesCaptured ?? 0,
    };
    const makeAlert = (tone: HudAlertTone, text: string): HudAlertInfo => ({
      id: ++alertSeqRef.current, tone, text,
    });
    const skillInfo = skill && skill !== previous?.skill ? BOSS_SKILLS[skill] : null;
    const danger = skillInfo
      ? makeAlert("boss-skill", `${skillInfo.name} · ${skillInfo.hint}`)
      : enraged && !previous?.enraged
        ? makeAlert("boss-skill", "女王狂暴 · 小心折返连冲")
        : null;
    const phaseAlert = gptPhase === 2 && previous?.gptPhase !== 2
      ? makeAlert("boss-gpt", "GPT 全面免责！躲开扇形弹")
      : geminiPhase !== "normal" && geminiPhase !== previous?.geminiPhase
        ? makeAlert(`boss-${geminiPhase}`, BOSS_PHASE_ALERT_TEXT[geminiPhase])
        : null;
    const boss = danger ?? phaseAlert;
    const captured = previous && nodesCaptured != null && nodesCaptured > previous.nodesCaptured;
    const nodeChanged = dataNodeId !== previous?.nodeId || dataNodeState !== previous?.nodeState;
    const node = captured
      ? makeAlert("node-captured", NODE_ALERT_TEXT.captured)
      : dataNodeState && nodeChanged
        ? makeAlert(dataNodeState === "warning" ? "node-warn" : "node-active", NODE_ALERT_TEXT[dataNodeState])
        : null;

    // 最多保留一条 Boss 警示和一条节点提示。更新排队内容时保留警示引用，避免重启计时。
    setAlerts((current) => {
      const queue = previous ? current : [];
      const warning = boss ?? (queue[0]?.tone.startsWith("boss-") ? queue[0] : null);
      if (warning) {
        if (node) return [warning, node];
        if (boss || nodeChanged) return [warning];
      }
      return node ? [node] : queue;
    });
  }, [phase, runId, skill, enraged, geminiPhase, gptPhase, dataNodeId, dataNodeState, nodesCaptured]);

  useEffect(() => {
    if (!hudAlert) return;
    const timer = window.setTimeout(() => {
      setAlerts((current) => current[0] === hudAlert ? current.slice(1) : current);
    }, HUD_ALERT_MS);
    return () => window.clearTimeout(timer);
  }, [hudAlert]);

  // 图标图集仅 68KB，在进入游戏（含开始页）时即刻加载
  useEffect(() => {
    preloadIconAtlas();
  }, []);

  // 进入战斗后在后台空闲预加载商店/升级、通关、阵亡背景图，不拖慢开始页首开，也不在战斗中造成卡顿
  useEffect(() => {
    if (phase === "playing") {
      scheduleBattleBackdropPreload();
    }
  }, [phase]);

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
      {phase === "title" && <TitleScreen key={runId} lastWave={lastWave} meta={meta} settings={settings} actions={actions} />}

      {showHud && (
        <BattleHud
          phase={phase}
          hud={snapshot.hud}
          slots={snapshot.slots}
          settings={settings}
          actions={actions}
          inert={phase === "paused" || gameoverWaiting}
          waveBanner={phase === "playing" ? waveBanner : null}
          hudAlert={phase === "playing" ? hudAlert : null}
        />
      )}

      {gameoverWaiting && <div className="ui-gameover-hold" data-testid="gameover-hold" />}

      {phase === "paused" && (
        <PauseModal slots={snapshot.slots} stats={snapshot.stats} hud={snapshot.hud} settings={settings} actions={actions} />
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
          entryGuardUntil={shopEntryGuardUntilRef.current}
        />
      )}

      {showResult && snapshot.result && (
        <ResultScreen slots={snapshot.slots} key={runId} lastWave={lastWave} runId={runId} meta={meta} result={snapshot.result} actions={actions} />
      )}
    </div>
  );
};
