import type { GameEvent, SoundPlayer, Tier, UiCue, WeaponId } from "../contract/types";

/** 12 阶大调五声音阶（C5 ~ D7），用于 200ms 内连续吃豆升调 */
const PICKUP_PENTATONIC_HZ = [
  523.25, 587.33, 659.25, 783.99, 880.0, 1046.5,
  1174.66, 1318.51, 1567.98, 1760.0, 2093.0, 2349.32,
] as const;

const MASTER_VOLUME = 0.85;
const RUN_FADE_OUT_SEC = 0.015;
const OLD_BUS_DISCONNECT_DELAY_MS = 40;
const PICKUP_CHAIN_WINDOW_SEC = 0.2;
const PICKUP_MIN_GAP_SEC = 0.035;
const FIRE_MIN_GAP_SEC = 0.045;
const TURRET_MIN_GAP_SEC = 0.06;
const HIT_MIN_GAP_SEC = 0.035;

/** 并发声部上限：普通高频音效预留余量给受伤、升级、界面等重要反馈 */
const MAX_NORMAL_VOICES = 8;
const MAX_TOTAL_VOICES = 14;
const MAX_PICKUPS_PER_BATCH = 4;
const MAX_FIRES_PER_BATCH = 2;
const MAX_HITS_PER_BATCH = 2;

type VoiceChannel = "run" | "ui";

interface ActiveVoice {
  osc: OscillatorNode;
  gain: GainNode;
  channel: VoiceChannel;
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
  priority?: "normal" | "high";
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

export function createWebAudioSoundPlayer(): SoundPlayer {
  let ctx: AudioContext | null = null;
  let sfxBus: GainNode | null = null;
  let runBus: GainNode | null = null;
  let uiBus: GainNode | null = null;
  let masterGain: GainNode | null = null;
  let unlocked = false;
  let muted = false;
  let destroyed = false;

  /** 追踪活跃振荡器，用于并发上限控制与重开清场 */
  let activeVoices: ActiveVoice[] = [];
  const fadingRunBuses = new Set<GainNode>();
  const pendingCleanups = new Set<ReturnType<typeof setTimeout>>();

  let pickupStep = 0;
  let lastPickupTime = -Infinity;
  let lastFireTime = -Infinity;
  let lastTurretTime = -Infinity;
  let lastHitTime = -Infinity;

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
        limiter.threshold.setValueAtTime(-8, created.currentTime);
        limiter.knee.setValueAtTime(6, created.currentTime);
        limiter.ratio.setValueAtTime(12, created.currentTime);
        limiter.attack.setValueAtTime(0.003, created.currentTime);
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

  function canEmitVoice(now: number, priority: "normal" | "high"): boolean {
    pruneVoices(now);
    const limit = priority === "high" ? MAX_TOTAL_VOICES : MAX_NORMAL_VOICES;
    return activeVoices.length < limit;
  }

  function playTone(spec: ToneSpec) {
    if (destroyed || !unlocked || muted) return;
    if (!ctx || !runBus || !uiBus) return;

    const now = ctx.currentTime;
    const priority = spec.priority ?? "normal";
    if (!canEmitVoice(now, priority)) return;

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

    const voice: ActiveVoice = { osc, gain, channel, startTime: start, stopTime };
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

  /** 重开时停止未开始的旧局声部并快速淡出正在播放的旧局声部，同时保留 UI 按钮声与静音设置 */
  function stopRunVoices() {
    if (!ctx || !sfxBus) {
      activeVoices = activeVoices.filter((voice) => voice.channel !== "run");
      return;
    }

    const now = ctx.currentTime;
    const kept: ActiveVoice[] = [];
    for (const voice of activeVoices) {
      if (voice.channel !== "run") {
        if (voice.stopTime > now) kept.push(voice);
        continue;
      }
      if (voice.startTime > now) {
        // 尚未开始的延迟声部直接静音并拔离音频图，绝不在新局继续起音
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(0.0001, now);
        voice.osc.onended = null;
        voice.osc.disconnect();
        voice.gain.disconnect();
      } else if (voice.stopTime > now) {
        // 正在播放的旧局声部 15ms 快速淡出，避免硬切爆音
        const currentGain = Math.max(0.0001, voice.gain.gain.value);
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(currentGain, now);
        voice.gain.gain.linearRampToValueAtTime(0.0001, now + RUN_FADE_OUT_SEC);
      }
    }
    activeVoices = kept;

    // 切换全新 runBus 隔离新局，旧 runBus 15ms 淡出归零并在 40ms 后断开释放
    if (runBus) {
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

  function playWeaponFire(weaponId: WeaponId, tier: Tier, delay = 0) {
    if (weaponId === "boom_whale") {
      playTone({ freqStart: 270, freqEnd: 520, duration: 0.1, type: "triangle", volume: 0.09, delay });
      return;
    }
    if (weaponId === "mini_turret") {
      playTone({ freqStart: 420, freqEnd: 640, duration: 0.075, type: "triangle", volume: 0.09, delay });
      return;
    }
    // 小鲸鱼水炮（参考水泡上滑正弦波；高阶略微增厚）
    const startHz = 360 - (tier - 1) * 18;
    const endHz = 740 + (tier - 1) * 32;
    playTone({ freqStart: startHz, freqEnd: endHz, duration: 0.085, type: "sine", volume: 0.1, delay });
  }

  function playTurretFire() {
    playTone({ freqStart: 500, freqEnd: 860, duration: 0.06, type: "sine", volume: 0.07 });
  }

  function playEnemyHit(crit: boolean, delay = 0) {
    if (crit) {
      playTone({ freqStart: 620, freqEnd: 1240, duration: 0.06, type: "square", volume: 0.055, delay });
      playTone({
        freqStart: 930,
        freqEnd: 1560,
        duration: 0.095,
        type: "sine",
        volume: 0.095,
        delay: delay + 0.03,
      });
      return;
    }
    playTone({ freqStart: 520, freqEnd: 230, duration: 0.045, type: "triangle", volume: 0.075, delay });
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
      duration: kind === "gold" ? 0.08 : 0.075,
      type: kind === "gold" ? "triangle" : "sine",
      volume: kind === "gold" ? 0.09 : 0.095,
      delay,
    });
  }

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
        priority: "high",
      });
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
        priority: "high",
      });
    });
  }

  function playCardBought() {
    playTone({ freqStart: 660, freqEnd: 680, duration: 0.06, type: "triangle", volume: 0.1, priority: "high" });
    playTone({
      freqStart: 990,
      freqEnd: 1046.5,
      duration: 0.11,
      type: "sine",
      volume: 0.1,
      delay: 0.045,
      priority: "high",
    });
  }

  function playShopRerolled() {
    playTone({ freqStart: 340, freqEnd: 540, duration: 0.065, type: "sine", volume: 0.095, priority: "high" });
    playTone({
      freqStart: 480,
      freqEnd: 740,
      duration: 0.075,
      type: "sine",
      volume: 0.095,
      delay: 0.045,
      priority: "high",
    });
  }

  function playWeaponSold() {
    playTone({ freqStart: 880, freqEnd: 880, duration: 0.055, type: "sine", volume: 0.095, priority: "high" });
    playTone({
      freqStart: 1174.66,
      freqEnd: 1220,
      duration: 0.1,
      type: "sine",
      volume: 0.095,
      delay: 0.04,
      priority: "high",
    });
  }

  function playPlayerHit() {
    playTone({ freqStart: 165, freqEnd: 52, duration: 0.16, type: "triangle", volume: 0.18, priority: "high" });
    playTone({ freqStart: 110, freqEnd: 44, duration: 0.14, type: "sine", volume: 0.16, priority: "high" });
  }

  function playPlayerDied() {
    playTone({ freqStart: 240, freqEnd: 110, duration: 0.22, type: "triangle", volume: 0.15, priority: "high" });
    playTone({
      freqStart: 150,
      freqEnd: 65,
      duration: 0.28,
      type: "sine",
      volume: 0.14,
      delay: 0.12,
      priority: "high",
    });
  }

  function playPlayerDashed() {
    playTone({ freqStart: 260, freqEnd: 640, duration: 0.065, type: "sine", volume: 0.09, priority: "high" });
    playTone({
      freqStart: 520,
      freqEnd: 210,
      duration: 0.085,
      type: "triangle",
      volume: 0.075,
      delay: 0.03,
      priority: "high",
    });
  }

  function playWaveCleared() {
    playTone({ freqStart: 523.25, freqEnd: 523.25, duration: 0.08, type: "triangle", volume: 0.09, priority: "high" });
    playTone({
      freqStart: 783.99,
      freqEnd: 820,
      duration: 0.12,
      type: "triangle",
      volume: 0.095,
      delay: 0.055,
      priority: "high",
    });
  }

  function resetRunAudioState() {
    pickupStep = 0;
    lastPickupTime = -Infinity;
    lastFireTime = -Infinity;
    lastTurretTime = -Infinity;
    lastHitTime = -Infinity;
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

      if (!unlocked || muted) return;
      if (!ensureContext() || !ctx) return;

      const now = ctx.currentTime;

      const fires: Extract<GameEvent, { type: "weapon_fired" }>[] = [];
      let hasTurretFire = false;
      const critHits: Extract<GameEvent, { type: "enemy_hit" }>[] = [];
      const normalHits: Extract<GameEvent, { type: "enemy_hit" }>[] = [];
      const pickups: Extract<GameEvent, { type: "pickup_collected" }>[] = [];
      let hasLevelUp = false;
      let mergedTier: Tier | null = null;
      let hasBought = false;
      let hasRerolled = false;
      let hasSold = false;
      let hasPlayerHit = false;
      let hasPlayerDied = false;
      let hasPlayerDashed = false;
      let hasWaveCleared = false;

      for (const event of activeEvents) {
        switch (event.type) {
          case "weapon_fired":
            fires.push(event);
            break;
          case "turret_fired":
            hasTurretFire = true;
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
          case "wave_cleared":
            hasWaveCleared = true;
            break;
          default:
            break;
        }
      }

      // 高优先级反馈优先占槽，保证激战与吸豆时关键提示不被吃掉
      if (hasPlayerDied) {
        playPlayerDied();
      } else if (hasPlayerHit) {
        playPlayerHit();
      }
      if (hasPlayerDashed) playPlayerDashed();
      if (hasWaveCleared) playWaveCleared();
      if (hasLevelUp) playLevelGained();
      if (mergedTier !== null) {
        playWeaponMerged(mergedTier);
      } else if (hasBought) {
        // 满槽直购同批发 card_bought + weapon_merged，只播合并和弦避免打架
        playCardBought();
      }
      if (hasRerolled) playShopRerolled();
      if (hasSold) playWeaponSold();

      // 高频事件合并与节流
      if (fires.length > 0 && now - lastFireTime >= FIRE_MIN_GAP_SEC) {
        lastFireTime = now;
        const count = Math.min(fires.length, MAX_FIRES_PER_BATCH);
        for (let i = 0; i < count; i++) {
          const f = fires[i]!;
          playWeaponFire(f.weaponId, f.tier, i * 0.022);
        }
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
          priority: "high",
          channel: "ui",
        });
      } else {
        playTone({
          freqStart: 210,
          freqEnd: 165,
          duration: 0.07,
          type: "triangle",
          volume: 0.1,
          priority: "high",
          channel: "ui",
        });
        playTone({
          freqStart: 170,
          freqEnd: 130,
          duration: 0.09,
          type: "triangle",
          volume: 0.1,
          delay: 0.065,
          priority: "high",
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
