import type {
  GameCommand, GameEngine, GameEvent, GamePhase, GameState, RunConfig, UiSnapshot,
} from "../../contract/types";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../contract/types";
import type { Scene } from "../params";
import { type Battle, stepPlaying, stepSweep, WAVE_TICKS, xpNeed } from "./battle";
import { setupScene } from "./scenes";
import { rollCards, runShopCommand, shopBlock } from "./shop";
import { buildSnapshot } from "./snapshot";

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
      nextSpawnTicks: 30, bossesExpected: 0, bossesSpawned: 0, sweepTicksLeft: 0,
    },
    enemies: [], projectiles: [], turrets: [], pickups: [], spawnMarkers: [], telegraphs: [],
    upgradeOptions: null, shop: null,
    stats: {
      ticksPlayed: 0, kills: 0,
      killsByEnemy: { popup_bug: 0, ad_turret: 0, fat_slime: 0, grok_elite: 0, gemini_twin: 0 },
      spawnedByEnemy: { popup_bug: 0, ad_turret: 0, fat_slime: 0, grok_elite: 0, gemini_twin: 0 },
      goldCollected: 0, goldSpent: 0,
      damageByWeapon: { whale_gun: 0, think_ray: 0, boom_whale: 0, mini_turret: 0 },
      damageTaken: 0, dashCount: 0,
    },
  };
}

/** scene 只影响第一次开局；之后重开都是正常的一局 */
export function createFakeEngine(scene: Scene | null = null): GameEngine {
  let nextScene = scene;
  let snapshot: UiSnapshot | null = null;
  let snapshotJson = "";

  const newBattle = (state: GameState): Battle => ({
    state,
    mode: "normal",
    demoOrbId: null,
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

  const startRun = (config: RunConfig): GameEvent[] => {
    const { runId, phase: from } = battle.state;
    battle = newBattle(initialState(runId + 1, { ...config }));
    battle.state.phase = "playing";
    const events: GameEvent[] = [
      { type: "run_started", runId: runId + 1 },
      { type: "phase_changed", from, to: "playing" },
      { type: "wave_started", wave: 1 },
    ];
    if (nextScene) events.push(...setupScene(battle, nextScene));
    nextScene = null;
    return events;
  };

  return {
    step(input) {
      if (battle.state.phase === "playing") {
        const firstNewId = battle.state.nextEntityId;
        const events = stepPlaying(battle, input);
        const { enemies, projectiles, pickups } = battle.state;
        // 契约第 2 节：实体新建的那个 tick，prev 等于当前位置
        for (const body of [...enemies, ...projectiles, ...pickups]) {
          if (body.id < firstNewId) continue;
          body.prevX = body.x;
          body.prevY = body.y;
        }
        return events;
      }
      if (battle.state.phase !== "wave_sweep") return [];
      const events: GameEvent[] = [];
      if (stepSweep(battle, input, events)) {
        battle.state.shop = { cards: rollCards(battle.random), rerollCount: 0 };
        events.push(changePhase("shop"));
      }
      return events;
    },
    dispatch(command: GameCommand) {
      const { phase } = battle.state;
      switch (command.type) {
        case "start_run": {
          if (!["title", "paused", "victory", "gameover"].includes(phase)) break;
          const { seed, lastWave } = command.config;
          if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || lastWave !== 1) {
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
        case "choose_upgrade":
          break;
        case "leave_shop":
          if (phase !== "shop") break;
          battle.state.shop = null;
          return { ok: true, events: [changePhase("victory")] };
        default: {
          const reason = shopBlock(battle.state, command);
          if (reason) return { ok: false, reason };
          return { ok: true, events: runShopCommand(battle.state, command, battle.random) };
        }
      }
      return { ok: false, reason: "wrong_phase" };
    },
    getState: () => battle.state,
    getUiSnapshot() {
      const next = buildSnapshot(battle.state);
      const json = JSON.stringify(next);
      if (!snapshot || json !== snapshotJson) {
        snapshot = next;
        snapshotJson = json;
      }
      return snapshot;
    },
  };
}
