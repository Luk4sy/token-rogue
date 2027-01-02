import { initPhases } from "./targeting";
import { updateMounts } from "./formations";
import type {
  GameCommand, GameEngine, GameEvent, GamePhase, GameState, RunConfig, StatKey, UiSnapshot, UpgradeTier,
} from "../../contract/types";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../contract/types";
import type { Scene } from "../params";
import { type Battle, stepPlaying, stepSweep, WAVE_TICKS, xpNeed } from "./battle";
import { UPGRADE_STATS, upgradeOption } from "./catalog";
import { setupScene } from "./scenes";
import { rollCards, runShopCommand, shopBlock } from "./shop";
import { buildSnapshot } from "./snapshot";
import { EMP, syncEmpMeta } from "./pickups";
import { previewShardRules } from "./meta";

function initialState(runId: number, config: RunConfig | null): GameState {
  const seed = config?.seed ?? 0;
  const x = ARENA_WIDTH / 2;
  const y = ARENA_HEIGHT / 2;
  return {
    runId, config, tick: 0, phase: "title",
    // 假引擎只用一条随机流，其余三条仅为凑齐字段
    rng: { spawn: seed, combat: seed, levelup: seed, shop: seed },
    nextEntityId: 2,
    player: {
      id: 1, x, y, prevX: x, prevY: y, radius: 12, hp: 80,
      stats: {
        maxHp: 80, damagePct: 0, attackSpeedPct: 0, critChance: 10, moveSpeedPct: 0,
        pickupRadius: 100, goldDropPct: 0,
      },
      facingX: 1, facingY: 0, moving: false, invulnTicks: 0,
      knockbackTicks: 0, knockbackDirX: 0, knockbackDirY: 0,
      dashTicks: 0, dashDirX: 0, dashDirY: 0, dashCooldownTicks: 0,
      overclockTicks: 0, overclockTotal: 0,
      empCharge: 0, empMax: EMP.threshold, empCooldownTicks: 0, empCooldownTotal: 0,
      empWaveTriggers: 0, empWaveCap: EMP.waveCap, empRadius: EMP.baseRadius,
      shieldTicks: 0, shieldTotal: 0,
    },
    weapons: [
      { weaponId: "whale_gun", tier: 1, cooldownTicks: 0 },
      { weaponId: "whale_gun", tier: 1, cooldownTicks: 5 },
      null, null, null, null,
    ],
    items: { token_hp: 0, compute_dmg: 0, infer_spd: 0, crit_hit: 0, light_shoes: 0, big_magnet: 0 },
    gold: 0, goldCarry: 0, level: 1, xp: 0, xpNeed: xpNeed(1), pendingLevelUps: 0,
    wave: {
      wave: config ? 1 : 0, ticksLeft: config ? WAVE_TICKS : 0, ticksTotal: config ? WAVE_TICKS : 0,
      nextSpawnTicks: 30, bossesExpected: 0, bossesSpawned: 0,
      clearReason: null, sweepTicksLeft: 0, combatDropCooldownTicks: 0,
    },
    enemies: [], projectiles: [], turrets: [], pickups: [], spawnMarkers: [], telegraphs: [], obstacles: [],
    combatDrops: [], starMines: [], beams: [],
    dataNode: null,
    upgradeOptions: null, shop: null,
    stats: {
      ticksPlayed: 0, kills: 0, wallsDestroyed: 0, empTriggered: 0, combatDropsCollected: 0,
      killsByEnemy: { popup_bug: 0, ad_turret: 0, fat_slime: 0, grok_elite: 0, gemini_twin: 0, gpt_boss: 0 },
      spawnedByEnemy: { popup_bug: 0, ad_turret: 0, fat_slime: 0, grok_elite: 0, gemini_twin: 0, gpt_boss: 0 },
      goldCollected: 0, goldSpent: 0,
      damageByWeapon: { whale_gun: 0, think_ray: 0, boom_whale: 0, mini_turret: 0 },
      damageTaken: 0, dashCount: 0, killedBy: null, nodesCaptured: 0,
    },
  };
}

/** 与契约「开波重置」一致，另把假引擎的波次计时器拨回开头 */
function startNextWave(state: GameState) {
  const { player, wave } = state;
  const x = ARENA_WIDTH / 2;
  const y = ARENA_HEIGHT / 2;
  Object.assign(player, {
    x, y, prevX: x, prevY: y, hp: player.stats.maxHp, moving: false,
    invulnTicks: 0, knockbackTicks: 0, dashTicks: 0, dashCooldownTicks: 0,
    overclockTicks: 0, overclockTotal: 0,
    empCharge: 0, empCooldownTicks: 0, empCooldownTotal: 0, empWaveTriggers: 0,
    shieldTicks: 0, shieldTotal: 0,
  });
  syncEmpMeta(state);
  Object.assign(wave, {
    wave: wave.wave + 1, ticksLeft: WAVE_TICKS, ticksTotal: WAVE_TICKS, nextSpawnTicks: 30,
    bossesExpected: 0, bossesSpawned: 0, clearReason: null, sweepTicksLeft: 0, combatDropCooldownTicks: 0,
  });
  Object.assign(state, {
    enemies: [], projectiles: [], turrets: [], pickups: [], spawnMarkers: [], telegraphs: [], obstacles: [],
    combatDrops: [], starMines: [], beams: [],
    dataNode: null, shop: null,
  });
}

/** scene 只影响第一次开局；之后重开都是正常的一局 */
export function createFakeEngine(scene: Scene | null = null, shardRules = previewShardRules): GameEngine {
  let nextScene = scene;
  let snapshot: UiSnapshot | null = null;
  let snapshotJson = "";

  const newBattle = (state: GameState): Battle => ({
    state,
    mode: "normal",
    demoOrbId: null,
    hpMul: 3,
    maxMobs: 60,
    mobs: null,
    bossLoop: null,
    bossReturnTicks: 0,
    bossAwayTicks: null,
    nodeLoop: false,
    nodeRespawnTicks: 0,
    nodeSpawnedThisWave: false,
    dropLoop: false,
    dropLoopTicks: 0,
    pendingHazardHits: [],
    geminiCycle: true,
    random: () => {
      // mulberry32
      state.rng.spawn = (state.rng.spawn + 0x6d2b79f5) >>> 0;
      let t = state.rng.spawn;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  });
  let battle = newBattle(initialState(0, null));

  const changePhase = (to: GamePhase): GameEvent => {
    const from = battle.state.phase;
    battle.state.phase = to;
    return { type: "phase_changed", from, to };
  };

  const rollUpgrades = () => {
    const stats = [...UPGRADE_STATS];
    const pick = () => {
      const [stat] = stats.splice(Math.floor(battle.random() * stats.length), 1);
      const roll = battle.random();
      return upgradeOption(stat!, (roll < 0.5 ? 1 : roll < 0.85 ? 2 : 3) as UpgradeTier);
    };
    battle.state.upgradeOptions = [pick(), pick(), pick()];
  };
  /** 吸豆或选完一次升级之后去哪里：升级 → 商店 → 通关 */
  const afterWave = (): GameEvent[] => {
    const { state } = battle;
    const { lastWave, shopAfterLastWave } = state.config!;
    if (state.wave.wave === lastWave && !shopAfterLastWave) return [changePhase("victory")];
    if (state.pendingLevelUps > 0) {
      rollUpgrades();
      return state.phase === "levelup" ? [] : [changePhase("levelup")];
    }
    state.upgradeOptions = null;
    state.shop = { cards: rollCards(battle.random), rerollCount: 0 };
    return [changePhase("shop")];
  };

  const startRun = (config: RunConfig): GameEvent[] => {
    const { runId, phase: from } = battle.state;
    battle = newBattle(initialState(runId + 1, structuredClone(config)));
    const { player } = battle.state;
    const bonuses = config.metaBonuses ?? {};
    for (const key of Object.keys(bonuses) as StatKey[]) player.stats[key] += bonuses[key]!;
    player.hp = player.stats.maxHp;
    battle.state.gold = config.metaStartGold ?? 0;
    battle.state.phase = "playing";
    // 场景会改波次，所以先布置再写 wave_started
    const sceneEvents = nextScene ? setupScene(battle, nextScene) : [];
    if (battle.state.phase === "playing" && battle.mode !== "stress") {
      initPhases(battle.state);
      updateMounts(battle.state);
    }
    nextScene = null;
    return [
      { type: "run_started", runId: runId + 1 },
      { type: "phase_changed", from, to: "playing" },
      { type: "wave_started", wave: battle.state.wave.wave },
      ...sceneEvents,
    ];
  };

  return {
    step(input) {
      if (battle.state.phase === "playing") {
        const firstNewId = battle.state.nextEntityId;
        const events = stepPlaying(battle, input);
        const { enemies, projectiles, pickups, turrets, combatDrops } = battle.state;
        // 契约第 2 节：实体新建的那个 tick，prev 等于当前位置
        for (const body of [...enemies, ...projectiles, ...pickups, ...turrets, ...(combatDrops ?? [])]) {
          if (body.id < firstNewId) continue;
          body.prevX = body.x;
          body.prevY = body.y;
        }
        return events;
      }
      if (battle.state.phase !== "wave_sweep") return [];
      const events: GameEvent[] = [];
      if (stepSweep(battle, input, events)) events.push(...afterWave());
      return events;
    },
    dispatch(command: GameCommand) {
      const { phase } = battle.state;
      switch (command.type) {
        case "start_run": {
          if (!["title", "paused", "victory", "gameover"].includes(phase)) break;
          const { seed, lastWave } = command.config;
          if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff ||
            !Number.isInteger(lastWave) || lastWave < 1 || lastWave > 8) {
            return { ok: false, reason: "invalid_target" };
          }
          return { ok: true, events: startRun(command.config) };
        }
        case "pause":
          if (phase !== "playing") break;
          return { ok: true, events: [changePhase("paused")] };
        case "resume":
          if (phase !== "paused") break;
          return { ok: true, events: [changePhase("playing")] };
        case "choose_upgrade": {
          if (phase !== "levelup") break;
          const { state } = battle;
          const option = state.upgradeOptions![command.index];
          if (!option) return { ok: false, reason: "invalid_target" };
          state.player.stats[option.stat] += option.value;
          if (option.stat === "maxHp") state.player.hp += option.value;
          syncEmpMeta(state);
          state.pendingLevelUps--;
          return { ok: true, events: [{ type: "upgrade_chosen", option }, ...afterWave()] };
        }
        case "leave_shop": {
          if (phase !== "shop") break;
          const { state } = battle;
          if (state.wave.wave === state.config!.lastWave) {
            state.shop = null;
            return { ok: true, events: [changePhase("victory")] };
          }
          startNextWave(state);
          delete battle.coordination;
          initPhases(state);
          updateMounts(state);
          battle.nodeSpawnedThisWave = false;
          battle.nodeRespawnTicks = 0;
          return {
            ok: true, events: [changePhase("playing"), { type: "wave_started", wave: state.wave.wave }],
          };
        }
        default: {
          const reason = shopBlock(battle.state, command);
          if (reason) return { ok: false, reason };
          const events = runShopCommand(battle.state, command, battle.random);
          syncEmpMeta(battle.state);
          return { ok: true, events };
        }
      }
      return { ok: false, reason: "wrong_phase" };
    },
    getState: () => battle.state,
    getUiSnapshot() {
      const next = buildSnapshot(battle.state, shardRules);
      const json = JSON.stringify(next);
      if (!snapshot || json !== snapshotJson) {
        snapshot = next;
        snapshotJson = json;
      }
      return snapshot;
    },
  };
}
