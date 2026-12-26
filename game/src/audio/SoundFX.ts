import type { BossId, EnemyId, GameEvent, SoundPlayer, Tier, UiCue, WeaponId } from "../contract/types";

/** 12 阶大调五声音阶（C5 ~ D7），用于 200ms 内连续吃豆升调 */
const PICKUP_PENTATONIC_HZ = [
  523.25, 587.33, 659.25, 783.99, 880.0, 1046.5,
  1174.66, 1318.51, 1567.98, 1760.0, 2093.0, 2349.32,
] as const;

const MASTER_VOLUME = 0.82;
const RUN_FADE_OUT_SEC = 0.015;
const STEAL_FADE_OUT_SEC = 0.008;
const OLD_BUS_DISCONNECT_DELAY_MS = 40;

const PICKUP_CHAIN_WINDOW_SEC = 0.2;
const PICKUP_MIN_GAP_SEC = 0.035;
const FIRE_MIN_GAP_SEC = 0.05;
const TURRET_MIN_GAP_SEC = 0.095;
const HIT_MIN_GAP_SEC = 0.045;
const EXPLOSION_MIN_GAP_SEC = 0.08;
const AD_FIRE_MIN_GAP_SEC = 0.14;
const TWIN_FIRE_MIN_GAP_SEC = 0.12;
const BOSS_SPAWN_MIN_GAP_SEC = 0.25;

/** 声部优先级：警报 > 受伤、阵亡 > Boss 出场、击杀 > 常规事件/UI > 普通战斗高频声 */
const PRIORITY_COMBAT = 1;
const PRIORITY_EVENT = 2;
const PRIORITY_BOSS = 3;
const PRIORITY_DAMAGE = 4;
const PRIORITY_ALARM = 5;

type VoicePriority =
  | typeof PRIORITY_COMBAT
  | typeof PRIORITY_EVENT
  | typeof PRIORITY_BOSS
  | typeof PRIORITY_DAMAGE
  | typeof PRIORITY_ALARM;

/** 并发声部上限：普通高频战斗声封顶 8，总上限 14，满额时高优先级主动抢占低优先级 */
const MAX_COMBAT_VOICES = 8;
const MAX_TOTAL_VOICES = 14;
const MAX_PICKUPS_PER_BATCH = 4;
const MAX_FIRES_PER_BATCH = 2;
const MAX_HITS_PER_BATCH = 2;

type VoiceChannel = "run" | "ui";

interface ActiveVoice {
  osc: OscillatorNode;
  gain: GainNode;
  channel: VoiceChannel;
  priority: VoicePriority;
  startTime: number;
  stopTime: number;
}

interface ToneSpec {
  freqStart: number;
  freqEnd?: number;
  duration: number;
  type: OscillatorType;
  volume: number;
  delay?: number;
  attack?: number;
  priority?: VoicePriority;
  channel?: VoiceChannel;
}

type AudioContextCtor = new () => AudioContext;

function resolveAudioContextCtor(): AudioContextCtor | null {
  const host = globalThis as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return host.AudioContext ?? host.webkitAudioContext ?? null;
}

function isBossId(id: EnemyId): id is BossId {
  return id === "grok_elite" || id === "gemini_twin";
}

export function createWebAudioSoundPlayer(): SoundPlayer {
  let ctx: AudioContext | null = null;
  let sfxBus: GainNode | null = null;
  let runBus: GainNode | null = null;
  let uiBus: GainNode | null = null;
  let masterGain: GainNode | null = null;
  let unlocked = false;
  let muted = false;
  let destroyed = false;

  /** 追踪活跃振荡器，用于优先级抢占、并发上限控制与重开/切波清场 */
  let activeVoices: ActiveVoice[] = [];
  const fadingRunBuses = new Set<GainNode>();
  const pendingCleanups = new Set<ReturnType<typeof setTimeout>>();

  let pickupStep = 0;
  let lastPickupTime = -Infinity;
  let lastFireTime = -Infinity;
  let lastTurretTime = -Infinity;
  let lastHitTime = -Infinity;
  let lastExplosionTime = -Infinity;
  let lastAdFireTime = -Infinity;
  let lastTwinFireTime = -Infinity;
  let lastBossSpawnTime: Record<BossId, number> = {
    grok_elite: -Infinity,
    gemini_twin: -Infinity,
  };

  function applyMasterGain() {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(muted ? 0 : MASTER_VOLUME, now);
  }

  function ensureContext(): boolean {
    if (destroyed || !unlocked) return false;
    if (ctx) return true;
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) return false;

    try {
      const created = new Ctor();
      const bus = created.createGain();
      bus.gain.setValueAtTime(1, created.currentTime);

      const nextRunBus = created.createGain();
      nextRunBus.gain.setValueAtTime(1, created.currentTime);
      nextRunBus.connect(bus);

      const nextUiBus = created.createGain();
      nextUiBus.gain.setValueAtTime(1, created.currentTime);
      nextUiBus.connect(bus);

      const master = created.createGain();
      master.gain.setValueAtTime(muted ? 0 : MASTER_VOLUME, created.currentTime);

      if (typeof created.createDynamicsCompressor === "function") {
        const limiter = created.createDynamicsCompressor();
        limiter.threshold.setValueAtTime(-10, created.currentTime);
        limiter.knee.setValueAtTime(6, created.currentTime);
        limiter.ratio.setValueAtTime(14, created.currentTime);
        limiter.attack.setValueAtTime(0.002, created.currentTime);
        limiter.release.setValueAtTime(0.08, created.currentTime);
        bus.connect(limiter);
        limiter.connect(master);
      } else {
        bus.connect(master);
      }
      master.connect(created.destination);

      ctx = created;
      sfxBus = bus;
      runBus = nextRunBus;
      uiBus = nextUiBus;
      masterGain = master;
      return true;
    } catch {
      return false;
    }
  }

  function pruneVoices(now: number) {
    if (activeVoices.length === 0) return;
    activeVoices = activeVoices.filter((voice) => voice.stopTime > now);
  }

  function silenceVoice(voice: ActiveVoice, now: number, fadeSec: number) {
    if (voice.startTime > now) {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setValueAtTime(0.0001, now);
      voice.osc.onended = null;
      voice.osc.disconnect();
      voice.gain.disconnect();
    } else if (voice.stopTime > now) {
      const currentGain = Math.max(0.0001, voice.gain.gain.value);
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setValueAtTime(currentGain, now);
      voice.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
    }
  }

  /** 为新声部腾出槽位；普通战斗声上限 8，总上限 14，满额时高优先级主动抢占最低优先级声部 */
  function allocateVoiceSlot(now: number, priority: VoicePriority): boolean {
    pruneVoices(now);
    if (priority === PRIORITY_COMBAT) {
      return activeVoices.length < MAX_COMBAT_VOICES;
    }
    if (activeVoices.length < MAX_TOTAL_VOICES) {
      return true;
    }
    // 满额时挑选优先级最低、且严格低于当前新声部的最早声部进行抢占
    let victimIndex = -1;
    let lowestPriority: VoicePriority = priority;
    for (let i = 0; i < activeVoices.length; i++) {
      const candidate = activeVoices[i]!;
      if (candidate.priority < lowestPriority) {
        lowestPriority = candidate.priority;
        victimIndex = i;
        if (lowestPriority === PRIORITY_COMBAT) break;
      }
    }
    if (victimIndex === -1) return false;
    const [victim] = activeVoices.splice(victimIndex, 1);
    if (victim) silenceVoice(victim, now, STEAL_FADE_OUT_SEC);
    return true;
  }

  function playTone(spec: ToneSpec) {
    if (destroyed || !unlocked || muted) return;
    if (!ctx || !runBus || !uiBus) return;

    const now = ctx.currentTime;
    const priority = spec.priority ?? PRIORITY_COMBAT;
    if (!allocateVoiceSlot(now, priority)) return;

    const channel = spec.channel ?? "run";
    const targetBus = channel === "ui" ? uiBus : runBus;
    const start = now + Math.max(0, spec.delay ?? 0);
    const dur = Math.max(0.02, spec.duration);
    const attack = Math.min(spec.attack ?? 0.006, dur * 0.4);
    const freqStart = Math.max(30, spec.freqStart);
    const freqEnd = Math.max(30, spec.freqEnd ?? spec.freqStart);
    const volume = Math.min(0.35, Math.max(0.001, spec.volume));
    const stopTime = start + dur + 0.015;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = spec.type;
    osc.frequency.setValueAtTime(freqStart, start);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, start + dur);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(gain);
    gain.connect(targetBus);

    const voice: ActiveVoice = { osc, gain, channel, priority, startTime: start, stopTime };
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      const idx = activeVoices.indexOf(voice);
      if (idx !== -1) activeVoices.splice(idx, 1);
    };

    osc.start(start);
    osc.stop(stopTime);
    activeVoices.push(voice);
  }

  /** 重开或切波时停止未开始的旧单局声部并快速淡出正在播放的旧单局声部，同时保留 UI 按钮声与静音设置 */
  function stopRunVoices() {
    if (!ctx || !sfxBus) {
      activeVoices = activeVoices.filter((voice) => voice.channel !== "run");
      return;
    }

    const now = ctx.currentTime;
    let hadRunVoice = false;
    const kept: ActiveVoice[] = [];
    for (const voice of activeVoices) {
      if (voice.channel !== "run") {
        if (voice.stopTime > now) kept.push(voice);
        continue;
      }
      hadRunVoice = true;
      silenceVoice(voice, now, RUN_FADE_OUT_SEC);
    }
    activeVoices = kept;

    // 仅当确实有活跃单局声部时才替换 runBus，避免同批 run_started + wave_started 重复建节点
    if (hadRunVoice && runBus) {
      const oldRunBus = runBus;
      oldRunBus.gain.cancelScheduledValues(now);
      oldRunBus.gain.setValueAtTime(oldRunBus.gain.value, now);
      oldRunBus.gain.linearRampToValueAtTime(0, now + RUN_FADE_OUT_SEC);
      fadingRunBuses.add(oldRunBus);

      const timer = setTimeout(() => {
        pendingCleanups.delete(timer);
        fadingRunBuses.delete(oldRunBus);
        oldRunBus.disconnect();
      }, OLD_BUS_DISCONNECT_DELAY_MS);
      pendingCleanups.add(timer);

      const nextRunBus = ctx.createGain();
      nextRunBus.gain.setValueAtTime(1, now);
      nextRunBus.connect(sfxBus);
      runBus = nextRunBus;
    }
  }

  // ───────────── 武器与战斗音效 ─────────────

  function playWeaponFire(weaponId: WeaponId, tier: Tier, delay = 0) {
    switch (weaponId) {
      case "think_ray": {
        // 深度思考射线：清脆高频下行激光
        const startHz = 1180 + (tier - 1) * 60;
        playTone({ freqStart: startHz, freqEnd: 320, duration: 0.12, type: "triangle", volume: 0.085, delay });
        return;
      }
      case "boom_whale": {
        // 回旋大肥鱼：低中频宽厚回旋呼啸
        const startHz = 210 + (tier - 1) * 14;
        playTone({ freqStart: startHz, freqEnd: startHz * 2, duration: 0.12, type: "triangle", volume: 0.075, delay });
        playTone({
          freqStart: 135,
          freqEnd: 215,
          duration: 0.11,
          type: "sine",
          volume: 0.055,
          delay: delay + 0.015,
        });
        return;
      }
      case "mini_turret": {
        // 迷你分身炮台放置：清脆机械双短咔嗒落位
        playTone({ freqStart: 460, freqEnd: 460, duration: 0.032, type: "square", volume: 0.045, delay });
        playTone({
          freqStart: 690,
          freqEnd: 740,
          duration: 0.052,
          type: "triangle",
          volume: 0.065,
          delay: delay + 0.032,
        });
        return;
      }
      case "whale_gun":
      default: {
        // 小鲸鱼水炮：短促上滑水泡正弦波
        const startHz = 360 - (tier - 1) * 18;
        const endHz = 740 + (tier - 1) * 32;
        playTone({ freqStart: startHz, freqEnd: endHz, duration: 0.08, type: "sine", volume: 0.085, delay });
      }
    }
  }

  function playTurretFire() {
    // 刻意轻而短，10 座炮台齐射也不吵
    playTone({ freqStart: 560, freqEnd: 880, duration: 0.042, type: "sine", volume: 0.038 });
  }

  function playExplosion() {
    // 红阶射线小爆破：低而短，音量刻意低于玩家受伤声
    playTone({ freqStart: 135, freqEnd: 48, duration: 0.09, type: "triangle", volume: 0.095 });
  }

  function playEnemyFire(enemyId: EnemyId) {
    if (enemyId === "gemini_twin") {
      // 双子扇形星弹（五颗只响一次）：科技闪烁双音
      playTone({ freqStart: 760, freqEnd: 410, duration: 0.095, type: "sawtooth", volume: 0.06 });
      playTone({ freqStart: 1120, freqEnd: 640, duration: 0.08, type: "sine", volume: 0.055, delay: 0.025 });
      return;
    }
    // 广告炮台：偏鼻音下行锯齿，明显不同于玩家水泡与激光
    playTone({ freqStart: 310, freqEnd: 195, duration: 0.07, type: "sawtooth", volume: 0.048 });
  }

  function playEnemyHit(crit: boolean, delay = 0) {
    if (crit) {
      playTone({ freqStart: 620, freqEnd: 1240, duration: 0.058, type: "square", volume: 0.05, delay });
      playTone({
        freqStart: 930,
        freqEnd: 1560,
        duration: 0.09,
        type: "sine",
        volume: 0.085,
        delay: delay + 0.03,
      });
      return;
    }
    playTone({ freqStart: 520, freqEnd: 230, duration: 0.042, type: "triangle", volume: 0.06, delay });
  }

  function playPickup(kind: "xp" | "gold", delay = 0) {
    if (!ctx) return;
    const eventTime = ctx.currentTime + delay;
    if (lastPickupTime > -Infinity && eventTime - lastPickupTime <= PICKUP_CHAIN_WINDOW_SEC) {
      pickupStep = Math.min(PICKUP_PENTATONIC_HZ.length - 1, pickupStep + 1);
    } else {
      pickupStep = 0;
    }
    lastPickupTime = eventTime;

    const baseHz = PICKUP_PENTATONIC_HZ[pickupStep] ?? PICKUP_PENTATONIC_HZ[0];
    playTone({
      freqStart: baseHz,
      freqEnd: baseHz * (kind === "gold" ? 1.07 : 1.05),
      duration: kind === "gold" ? 0.075 : 0.07,
      type: kind === "gold" ? "triangle" : "sine",
      volume: kind === "gold" ? 0.082 : 0.085,
      delay,
    });
  }

  // ───────────── Boss 警报、出场与击杀 ─────────────

  function playBossSpawn(enemyId: BossId) {
    if (enemyId === "grok_elite") {
      // Grok 精英出场：低沉威压号角上扬
      playTone({
        freqStart: 130,
        freqEnd: 195,
        duration: 0.24,
        type: "sawtooth",
        volume: 0.11,
        priority: PRIORITY_BOSS,
      });
      playTone({
        freqStart: 195,
        freqEnd: 260,
        duration: 0.26,
        type: "triangle",
        volume: 0.12,
        delay: 0.1,
        priority: PRIORITY_BOSS,
      });
      return;
    }
    // Gemini 双子出场（同 tick 两条只响一次）：空灵双声部共振上扬
    playTone({
      freqStart: 293.66,
      freqEnd: 440,
      duration: 0.22,
      type: "triangle",
      volume: 0.1,
      priority: PRIORITY_BOSS,
    });
    playTone({
      freqStart: 440,
      freqEnd: 659.25,
      duration: 0.26,
      type: "sine",
      volume: 0.11,
      delay: 0.07,
      priority: PRIORITY_BOSS,
    });
  }

  function playDashWarned(enemyId: BossId) {
    if (enemyId === "grok_elite") {
      // Grok 红线双短警报：最高优先级，中高频锯齿穿透战斗声
      playTone({
        freqStart: 520,
        freqEnd: 680,
        duration: 0.11,
        type: "sawtooth",
        volume: 0.115,
        delay: 0,
        priority: PRIORITY_ALARM,
      });
      playTone({
        freqStart: 520,
        freqEnd: 680,
        duration: 0.11,
        type: "sawtooth",
        volume: 0.115,
        delay: 0.15,
        priority: PRIORITY_ALARM,
      });
      return;
    }
    // Gemini 双子换位预警：高频三音交叉科技锁定，与 Grok 鲜明区分
    playTone({
      freqStart: 880,
      freqEnd: 1320,
      duration: 0.085,
      type: "square",
      volume: 0.085,
      delay: 0,
      priority: PRIORITY_ALARM,
    });
    playTone({
      freqStart: 1320,
      freqEnd: 990,
      duration: 0.1,
      type: "triangle",
      volume: 0.11,
      delay: 0.11,
      priority: PRIORITY_ALARM,
    });
    playTone({
      freqStart: 990,
      freqEnd: 1480,
      duration: 0.11,
      type: "sine",
      volume: 0.11,
      delay: 0.21,
      priority: PRIORITY_ALARM,
    });
  }

  function playBossDashed(enemyId: BossId) {
    if (enemyId === "grok_elite") {
      // Grok 冲锋破风低吼
      playTone({
        freqStart: 320,
        freqEnd: 85,
        duration: 0.18,
        type: "sawtooth",
        volume: 0.125,
        priority: PRIORITY_ALARM,
      });
      playTone({
        freqStart: 160,
        freqEnd: 58,
        duration: 0.18,
        type: "triangle",
        volume: 0.12,
        priority: PRIORITY_ALARM,
      });
      return;
    }
    // Gemini 双子换位突进（同 tick 两条只响一次）：高速交叉闪现扫频
    playTone({
      freqStart: 960,
      freqEnd: 280,
      duration: 0.15,
      type: "triangle",
      volume: 0.11,
      priority: PRIORITY_ALARM,
    });
    playTone({
      freqStart: 540,
      freqEnd: 1180,
      duration: 0.13,
      type: "sine",
      volume: 0.095,
      delay: 0.025,
      priority: PRIORITY_ALARM,
    });
  }

  function playBossKilled(enemyId: BossId, delay = 0) {
    if (enemyId === "grok_elite") {
      // Grok 击杀：重磅崩解 + 胜利号角回响
      playTone({
        freqStart: 260,
        freqEnd: 65,
        duration: 0.22,
        type: "sawtooth",
        volume: 0.12,
        delay,
        priority: PRIORITY_BOSS,
      });
      playTone({
        freqStart: 392,
        freqEnd: 415,
        duration: 0.16,
        type: "triangle",
        volume: 0.11,
        delay: delay + 0.08,
        priority: PRIORITY_BOSS,
      });
      playTone({
        freqStart: 523.25,
        freqEnd: 535,
        duration: 0.24,
        type: "triangle",
        volume: 0.12,
        delay: delay + 0.16,
        priority: PRIORITY_BOSS,
      });
      return;
    }
    // Gemini 双子击杀（每只各响一次，同批同时死亡时错开起音）：高能晶碎消散和弦
    playTone({
      freqStart: 440,
      freqEnd: 140,
      duration: 0.2,
      type: "triangle",
      volume: 0.11,
      delay,
      priority: PRIORITY_BOSS,
    });
    playTone({
      freqStart: 659.25,
      freqEnd: 680,
      duration: 0.16,
      type: "sine",
      volume: 0.11,
      delay: delay + 0.07,
      priority: PRIORITY_BOSS,
    });
    playTone({
      freqStart: 880,
      freqEnd: 910,
      duration: 0.24,
      type: "sine",
      volume: 0.12,
      delay: delay + 0.14,
      priority: PRIORITY_BOSS,
    });
  }

  // ───────────── 升级、商店、受伤与结算 ─────────────

  function playLevelGained() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((hz, i) => {
      playTone({
        freqStart: hz,
        freqEnd: hz * 1.02,
        duration: 0.17,
        type: "triangle",
        volume: 0.11,
        delay: i * 0.055,
        priority: PRIORITY_EVENT,
      });
    });
  }

  function playUpgradeChosen() {
    playTone({
      freqStart: 587.33,
      freqEnd: 610,
      duration: 0.07,
      type: "triangle",
      volume: 0.1,
      priority: PRIORITY_EVENT,
    });
    playTone({
      freqStart: 880,
      freqEnd: 920,
      duration: 0.12,
      type: "sine",
      volume: 0.105,
      delay: 0.045,
      priority: PRIORITY_EVENT,
    });
  }

  function playWeaponMerged(tier: Tier) {
    // 按合并后品阶微升调性，升蓝/紫/红逐级更华丽
    const scaleMul = tier >= 4 ? 1.25 : tier === 3 ? 1.122 : 1.0;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((hz, i) => {
      const f = hz * scaleMul;
      playTone({
        freqStart: f,
        freqEnd: f,
        duration: 0.2,
        type: "triangle",
        volume: 0.115,
        delay: i * 0.05,
        priority: PRIORITY_EVENT,
      });
    });
  }

  function playCardBought() {
    playTone({
      freqStart: 660,
      freqEnd: 680,
      duration: 0.06,
      type: "triangle",
      volume: 0.1,
      priority: PRIORITY_EVENT,
    });
    playTone({
      freqStart: 990,
      freqEnd: 1046.5,
      duration: 0.11,
      type: "sine",
      volume: 0.1,
      delay: 0.045,
      priority: PRIORITY_EVENT,
    });
  }

  function playShopRerolled() {
    playTone({
      freqStart: 340,
      freqEnd: 540,
      duration: 0.065,
      type: "sine",
      volume: 0.095,
      priority: PRIORITY_EVENT,
    });
    playTone({
      freqStart: 480,
      freqEnd: 740,
      duration: 0.075,
      type: "sine",
      volume: 0.095,
      delay: 0.045,
      priority: PRIORITY_EVENT,
    });
  }

  function playWeaponSold() {
    playTone({
      freqStart: 880,
      freqEnd: 880,
      duration: 0.055,
      type: "sine",
      volume: 0.095,
      priority: PRIORITY_EVENT,
    });
    playTone({
      freqStart: 1174.66,
      freqEnd: 1220,
      duration: 0.1,
      type: "sine",
      volume: 0.095,
      delay: 0.04,
      priority: PRIORITY_EVENT,
    });
  }

  function playPlayerHit() {
    playTone({
      freqStart: 165,
      freqEnd: 52,
      duration: 0.16,
      type: "triangle",
      volume: 0.175,
      priority: PRIORITY_DAMAGE,
    });
    playTone({
      freqStart: 110,
      freqEnd: 44,
      duration: 0.14,
      type: "sine",
      volume: 0.155,
      priority: PRIORITY_DAMAGE,
    });
  }

  function playPlayerDied() {
    playTone({
      freqStart: 240,
      freqEnd: 110,
      duration: 0.22,
      type: "triangle",
      volume: 0.15,
      priority: PRIORITY_DAMAGE,
    });
    playTone({
      freqStart: 150,
      freqEnd: 65,
      duration: 0.28,
      type: "sine",
      volume: 0.14,
      delay: 0.12,
      priority: PRIORITY_DAMAGE,
    });
  }

  function playPlayerDashed() {
    playTone({
      freqStart: 260,
      freqEnd: 640,
      duration: 0.065,
      type: "sine",
      volume: 0.09,
      priority: PRIORITY_EVENT,
    });
    playTone({
      freqStart: 520,
      freqEnd: 210,
      duration: 0.085,
      type: "triangle",
      volume: 0.075,
      delay: 0.03,
      priority: PRIORITY_EVENT,
    });
  }

  function playWaveCleared() {
    playTone({
      freqStart: 523.25,
      freqEnd: 523.25,
      duration: 0.08,
      type: "triangle",
      volume: 0.09,
      priority: PRIORITY_EVENT,
    });
    playTone({
      freqStart: 783.99,
      freqEnd: 820,
      duration: 0.12,
      type: "triangle",
      volume: 0.095,
      delay: 0.055,
      priority: PRIORITY_EVENT,
    });
  }

  function playVictory() {
    // 明亮欢快的 C 大调五音胜利和弦
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((hz, i) => {
      const isLast = i === notes.length - 1;
      playTone({
        freqStart: hz,
        freqEnd: hz * 1.01,
        duration: isLast ? 0.34 : 0.16,
        type: "triangle",
        volume: isLast ? 0.125 : 0.105,
        delay: i * 0.072,
        priority: PRIORITY_EVENT,
      });
    });
    playTone({
      freqStart: 659.25,
      freqEnd: 665,
      duration: 0.32,
      type: "sine",
      volume: 0.09,
      delay: 4 * 0.072,
      priority: PRIORITY_EVENT,
    });
  }

  function resetRunAudioState() {
    pickupStep = 0;
    lastPickupTime = -Infinity;
    lastFireTime = -Infinity;
    lastTurretTime = -Infinity;
    lastHitTime = -Infinity;
    lastExplosionTime = -Infinity;
    lastAdFireTime = -Infinity;
    lastTwinFireTime = -Infinity;
    lastBossSpawnTime = { grok_elite: -Infinity, gemini_twin: -Infinity };
  }

  return {
    unlock() {
      if (destroyed) return;
      unlocked = true;
      if (!ensureContext() || !ctx) return;
      applyMasterGain();
      // 除 suspended 外，Safari 来电等打断后的 interrupted 状态也需要 resume 恢复
      if (ctx.state !== "running" && ctx.state !== "closed") {
        void Promise.resolve(ctx.resume()).catch(() => {});
      }
    },

    setMuted(nextMuted: boolean) {
      if (destroyed) return;
      muted = nextMuted;
      applyMasterGain();
    },

    handle(events: readonly GameEvent[]) {
      if (destroyed || events.length === 0) return;

      // 找到最后一次 run_started：清旧局残留声部与计时，只消费其后的新局事件（绝不改 muted）
      let lastRunStartIndex = -1;
      for (let i = 0; i < events.length; i++) {
        if (events[i]?.type === "run_started") {
          lastRunStartIndex = i;
        }
      }
      if (lastRunStartIndex !== -1) {
        stopRunVoices();
        resetRunAudioState();
      }

      const activeEvents = lastRunStartIndex === -1 ? events : events.slice(lastRunStartIndex + 1);
      if (activeEvents.length === 0) return;

      // 切波（离开商店进下一波）或波末结束时清掉上一波残留声部，避免警报/商店尾音串波
      const hasWaveStarted = activeEvents.some((e) => e.type === "wave_started");
      let lastWaveClearedIndex = -1;
      let hasWaveCleared = false;
      let hasVictory = false;
      for (let i = 0; i < activeEvents.length; i++) {
        const e = activeEvents[i]!;
        if (e.type === "wave_cleared") {
          hasWaveCleared = true;
          lastWaveClearedIndex = i;
        } else if (e.type === "phase_changed" && e.to === "victory") {
          hasVictory = true;
          lastWaveClearedIndex = i;
        }
      }

      if (hasWaveStarted && lastRunStartIndex === -1) {
        stopRunVoices();
        resetRunAudioState();
      } else if (hasWaveCleared || hasVictory) {
        stopRunVoices();
      }

      if (!unlocked || muted) return;
      if (!ensureContext() || !ctx) return;

      const now = ctx.currentTime;

      const fires: Extract<GameEvent, { type: "weapon_fired" }>[] = [];
      let hasTurretFire = false;
      let hasExplosion = false;
      const enemyFires = new Set<EnemyId>();
      const bossSpawns = new Set<BossId>();
      const dashWarns = new Set<BossId>();
      const bossDashes = new Set<BossId>();
      const bossKills: BossId[] = [];
      const seenBossKillIds = new Set<number>();
      const critHits: Extract<GameEvent, { type: "enemy_hit" }>[] = [];
      const normalHits: Extract<GameEvent, { type: "enemy_hit" }>[] = [];
      const pickups: Extract<GameEvent, { type: "pickup_collected" }>[] = [];
      let hasLevelUp = false;
      let hasUpgradeChosen = false;
      let mergedTier: Tier | null = null;
      let hasBought = false;
      let hasRerolled = false;
      let hasSold = false;
      let hasPlayerHit = false;
      let hasPlayerDied = false;
      let hasPlayerDashed = false;

      for (let i = 0; i < activeEvents.length; i++) {
        const event = activeEvents[i]!;
        const beforeWaveClear = lastWaveClearedIndex !== -1 && i < lastWaveClearedIndex;
        switch (event.type) {
          case "weapon_fired":
            fires.push(event);
            break;
          case "turret_fired":
            hasTurretFire = true;
            break;
          case "explosion":
            hasExplosion = true;
            break;
          case "enemy_fired":
            enemyFires.add(event.enemyId);
            break;
          case "spawn_warned":
            if (!beforeWaveClear && isBossId(event.enemyId)) bossSpawns.add(event.enemyId);
            break;
          case "dash_warned":
            if (!beforeWaveClear) dashWarns.add(event.enemyId);
            break;
          case "boss_dashed":
            if (!beforeWaveClear) bossDashes.add(event.enemyId);
            break;
          case "enemy_killed":
            if (isBossId(event.enemyId) && !seenBossKillIds.has(event.id)) {
              seenBossKillIds.add(event.id);
              bossKills.push(event.enemyId);
            }
            break;
          case "enemy_hit":
            if (event.crit) critHits.push(event);
            else normalHits.push(event);
            break;
          case "pickup_collected":
            pickups.push(event);
            break;
          case "level_gained":
            hasLevelUp = true;
            break;
          case "upgrade_chosen":
            hasUpgradeChosen = true;
            break;
          case "weapon_merged":
            mergedTier = mergedTier === null ? event.tier : (Math.max(mergedTier, event.tier) as Tier);
            break;
          case "card_bought":
            hasBought = true;
            break;
          case "shop_rerolled":
            hasRerolled = true;
            break;
          case "weapon_sold":
            hasSold = true;
            break;
          case "player_hit":
            hasPlayerHit = true;
            break;
          case "player_died":
            hasPlayerDied = true;
            break;
          case "player_dashed":
            hasPlayerDashed = true;
            break;
          default:
            break;
        }
      }

      // 1. 最高优先级：Boss 预警与冲锋突进（警报 > 受伤/阵亡 > Boss 出场/击杀 > 其他）
      for (const bossId of dashWarns) playDashWarned(bossId);
      for (const bossId of bossDashes) playBossDashed(bossId);

      // 2. 次高优先级：玩家阵亡 / 受伤
      if (hasPlayerDied) {
        playPlayerDied();
      } else if (hasPlayerHit) {
        playPlayerHit();
      }

      // 3. Boss 出场与击杀
      for (const bossId of bossSpawns) {
        if (now - lastBossSpawnTime[bossId] >= BOSS_SPAWN_MIN_GAP_SEC) {
          lastBossSpawnTime[bossId] = now;
          playBossSpawn(bossId);
        }
      }
      bossKills.forEach((bossId, i) => playBossKilled(bossId, i * 0.09));

      // 4. 常规反馈（通关、过波、冲刺、升级、商店）
      if (hasVictory) {
        playVictory();
      } else if (hasWaveCleared) {
        playWaveCleared();
      }
      if (hasPlayerDashed) playPlayerDashed();
      if (hasLevelUp) playLevelGained();
      if (hasUpgradeChosen) playUpgradeChosen();
      if (mergedTier !== null) {
        playWeaponMerged(mergedTier);
      } else if (hasBought) {
        // 满槽直购同批发 card_bought + weapon_merged，只播合并和弦避免打架
        playCardBought();
      }
      if (hasRerolled) playShopRerolled();
      if (hasSold) playWeaponSold();

      // 5. 高频战斗事件（合并 + 节流 + 低于普通声部上限才播，满额先丢开火、命中和吃豆）
      if (hasExplosion && now - lastExplosionTime >= EXPLOSION_MIN_GAP_SEC) {
        lastExplosionTime = now;
        playExplosion();
      }

      if (enemyFires.has("gemini_twin") && now - lastTwinFireTime >= TWIN_FIRE_MIN_GAP_SEC) {
        lastTwinFireTime = now;
        playEnemyFire("gemini_twin");
      }
      if (enemyFires.has("ad_turret") && now - lastAdFireTime >= AD_FIRE_MIN_GAP_SEC) {
        lastAdFireTime = now;
        playEnemyFire("ad_turret");
      }

      if (fires.length > 0 && now - lastFireTime >= FIRE_MIN_GAP_SEC) {
        lastFireTime = now;
        // 优先挑选不同种类的武器各发一声，避免多种武器同帧齐射时永远只响第一种
        const chosen: Extract<GameEvent, { type: "weapon_fired" }>[] = [];
        const seenKinds = new Set<WeaponId>();
        for (const f of fires) {
          if (!seenKinds.has(f.weaponId)) {
            seenKinds.add(f.weaponId);
            chosen.push(f);
            if (chosen.length >= MAX_FIRES_PER_BATCH) break;
          }
        }
        if (chosen.length < MAX_FIRES_PER_BATCH) {
          for (const f of fires) {
            if (!chosen.includes(f)) {
              chosen.push(f);
              if (chosen.length >= MAX_FIRES_PER_BATCH) break;
            }
          }
        }
        chosen.forEach((f, i) => playWeaponFire(f.weaponId, f.tier, i * 0.022));
      }

      if (hasTurretFire && now - lastTurretTime >= TURRET_MIN_GAP_SEC) {
        lastTurretTime = now;
        playTurretFire();
      }

      if ((critHits.length > 0 || normalHits.length > 0) && now - lastHitTime >= HIT_MIN_GAP_SEC) {
        lastHitTime = now;
        const selected: boolean[] = [];
        if (critHits.length > 0) selected.push(true);
        if (selected.length < MAX_HITS_PER_BATCH && normalHits.length > 0) selected.push(false);
        else if (selected.length < MAX_HITS_PER_BATCH && critHits.length > 1) selected.push(true);
        selected.forEach((isCrit, i) => playEnemyHit(isCrit, i * 0.02));
      }

      if (pickups.length > 0 && now - lastPickupTime >= PICKUP_MIN_GAP_SEC) {
        const count = Math.min(pickups.length, MAX_PICKUPS_PER_BATCH);
        for (let i = 0; i < count; i++) {
          const p = pickups[i]!;
          playPickup(p.kind, i * PICKUP_MIN_GAP_SEC);
        }
      }
    },

    playCue(cue: UiCue) {
      if (destroyed || !unlocked || muted) return;
      if (!ensureContext() || !ctx) return;

      if (cue === "click") {
        playTone({
          freqStart: 720,
          freqEnd: 920,
          duration: 0.035,
          type: "sine",
          volume: 0.08,
          priority: PRIORITY_EVENT,
          channel: "ui",
        });
      } else {
        playTone({
          freqStart: 210,
          freqEnd: 165,
          duration: 0.07,
          type: "triangle",
          volume: 0.1,
          priority: PRIORITY_EVENT,
          channel: "ui",
        });
        playTone({
          freqStart: 170,
          freqEnd: 130,
          duration: 0.09,
          type: "triangle",
          volume: 0.1,
          delay: 0.065,
          priority: PRIORITY_EVENT,
          channel: "ui",
        });
      }
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      unlocked = false;
      for (const timer of pendingCleanups) clearTimeout(timer);
      pendingCleanups.clear();
      for (const bus of fadingRunBuses) bus.disconnect();
      fadingRunBuses.clear();
      for (const voice of activeVoices) {
        voice.osc.onended = null;
        voice.osc.disconnect();
        voice.gain.disconnect();
      }
      activeVoices = [];
      if (ctx) {
        const closing = ctx;
        ctx = null;
        sfxBus = null;
        runBus = null;
        uiBus = null;
        masterGain = null;
        if (closing.state !== "closed") {
          void Promise.resolve(closing.close()).catch(() => {});
        }
      }
    },
  };
}
