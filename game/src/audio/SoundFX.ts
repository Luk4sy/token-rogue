import { createVolleyTracker, volleyDelay, volleyTone, VolleyWindow } from "./volleys";
import { combatTones, type CombatCue } from "./combatTones";
import type {
  BossId,
  BossPhase,
  EnemyId,
  GameEvent,
  MobId,
  SoundPlayer,
  Tier,
  UiCue,
  WeaponId,
} from "../contract/types";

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
const FIRE_MIN_GAP_SEC = 0.06;
const TURRET_MIN_GAP_SEC = 0.095;
const HIT_MIN_GAP_SEC = 0.045;
const MOB_KILL_MIN_GAP_SEC = 0.095;
const EXPLOSION_MIN_GAP_SEC = 0.08;
const AD_FIRE_MIN_GAP_SEC = 0.14;
const TWIN_FIRE_MIN_GAP_SEC = 0.12;
const BOSS_SPAWN_MIN_GAP_SEC = 0.25;
const IMMUNE_MIN_GAP_SEC = 0.14;
const VULN_BREAK_MIN_GAP_SEC = 0.075;
const NODE_LEFT_MIN_GAP_SEC = 0.25;
/** 对齐 render/spirit.ts：红阶水炮大鲸影整场共享冷却 4000ms，Boss 预警期间抑制 */
const SPIRIT_GAP_SEC = 4.0;
const SPIRIT_WARN_SUPPRESS_SEC = 0.9;
/** 对齐 render/confluence.ts：开波合流动画 460ms 在 MEET = 0.56（~258ms）汇合点亮 */
const CONFLUENCE_MEET_DELAY_SEC = 0.25;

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

const MOB_KILL_WEIGHT: Record<MobId, number> = {
  popup_bug: 1,
  ad_turret: 2,
  fat_slime: 3,
};

type GptCue = "warn" | "raised" | "destroyed" | "crossed" | "hit" | "fire";
type VoiceChannel = "run" | "ui" | "meta";
type MetaCue = "meta_buy" | "meta_refund" | "shards_earned";

// 只合并短时间内的同类重复通知，允许连续购买和立即洗点。
const META_REPEAT_SEC = 0.04;
const META_TONES: Record<MetaCue, readonly ToneSpec[]> = {
  meta_buy: [
    { freqStart: 554.37, freqEnd: 659.25, duration: 0.055, type: "triangle", volume: 0.075 },
    { freqStart: 1108.73, duration: 0.115, delay: 0.04, type: "sine", volume: 0.09 },
  ],
  meta_refund: [
    { freqStart: 987.77, freqEnd: 659.25, duration: 0.1, type: "sine", volume: 0.075 },
    { freqStart: 493.88, freqEnd: 523.25, duration: 0.14, delay: 0.075, type: "sine", volume: 0.08 },
  ],
  // 固定四次加速跳动后收束，声部数与结晶数量无关。
  shards_earned: [
    { freqStart: 784, duration: 0.045, type: "triangle", volume: 0.052 },
    { freqStart: 880, duration: 0.045, delay: 0.075, type: "triangle", volume: 0.055 },
    { freqStart: 987.77, duration: 0.045, delay: 0.135, type: "triangle", volume: 0.058 },
    { freqStart: 1174.66, duration: 0.045, delay: 0.18, type: "triangle", volume: 0.061 },
    { freqStart: 1567.98, duration: 0.14, delay: 0.215, type: "sine", volume: 0.075 },
  ],
};

interface ActiveVoice {
  osc: OscillatorNode;
  gain: GainNode;
  channel: VoiceChannel;
  priority: VoicePriority;
  startTime: number;
  stopTime: number;
  nodeExit?: boolean;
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
  nodeExit?: boolean;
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
  return id === "grok_elite" || id === "gemini_twin" || id === "gpt_boss";
}

export function createWebAudioSoundPlayer(): SoundPlayer {
  let ctx: AudioContext | null = null;
  let sfxBus: GainNode | null = null;
  let runBus: GainNode | null = null;
  let uiBus: GainNode | null = null;
  let masterGain: GainNode | null = null;
  let unlocked = false;
  let muted = false;
  let settlementSeen = false;
  const lastMetaTime = { meta_buy: -Infinity, meta_refund: -Infinity };
  let destroyed = false;

  /** 追踪活跃振荡器，用于优先级抢占、并发上限控制与重开/切波/暂停清场 */
  let activeVoices: ActiveVoice[] = [];
  const fadingRunBuses = new Set<GainNode>();
  const pendingCleanups = new Set<ReturnType<typeof setTimeout>>();

  let pickupStep = 0;
  let lastPickupTime = -Infinity;
  const collectVolleys = createVolleyTracker();
  const volleyWindow = new VolleyWindow();
  let lastFireTime = -Infinity;
  let lastTurretTime = -Infinity;
  let lastHitTime = -Infinity;
  let lastMobKillTime = -Infinity;
  let lastExplosionTime = -Infinity;
  let lastAdFireTime = -Infinity;
  let lastTwinFireTime = -Infinity;
  let lastSpiritTime = -Infinity;
  let lastDashWarnTime = -Infinity;
  // 假场景同波可重生。按实体保留击杀记录，旧通知不能重新激活已死亡的 GPT。
  const combatTimes = new Map<CombatCue | BossId | `warn_${BossId}`, number>();
  const deadBossIds = new Set<number>();
  const spawnedBossIds = new Set<number>();
  const gptTimes = new Map<GptCue, number>();
  let gptId: number | null = null;
  let gptRaged = false;
  let lastImmuneTime = -Infinity;
  let lastVulnerableHitTime = -Infinity;
  let lastNodeLeftTime = -Infinity;
  let lastBossSpawnTime: Record<BossId, number> = {
    grok_elite: -Infinity,
    gemini_twin: -Infinity,
    gpt_boss: -Infinity,
  };
  /** 商店合成记录最高阶，下一波 wave_started 时仅在 250ms 汇合点轻点呼应，不重播整段 */
  let pendingConfluenceTier: Tier | null = null;
  /** 本波双子击杀数，对齐 Twins 首杀六成规模、终杀整套 */
  let twinsKilledInWave = 0;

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

  function playTone(spec: ToneSpec, scheduledStart?: number) {
    if (destroyed || !unlocked || muted) return;
    if (!ctx || !runBus || !uiBus) return;

    const now = ctx.currentTime;
    const priority = spec.priority ?? PRIORITY_COMBAT;
    if (!allocateVoiceSlot(now, priority)) return;

    const channel = spec.channel ?? "run";
    const targetBus = channel === "run" ? runBus : uiBus;
    const start = scheduledStart ?? (now + Math.max(0, spec.delay ?? 0));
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

    const voice: ActiveVoice = { osc, gain, channel, priority, startTime: start, stopTime, nodeExit: spec.nodeExit };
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

  // 成长提示走 UI 总线，但重开或静音时应取消余下的滚动音，保留普通按钮声。
  function stopMetaVoices() {
    if (!ctx) return;
    const now = ctx.currentTime;
    activeVoices = activeVoices.filter((voice) => {
      if (voice.channel !== "meta") return true;
      voice.osc.onended = null;
      voice.osc.stop(now);
      voice.osc.disconnect();
      voice.gain.disconnect();
      return false;
    });
  }

  /** 重开、切波或暂停时停止未开始的旧单局声部并快速淡出正在播放的旧单局声部，保留 UI 按钮声与静音设置 */
  function stopRunVoices() {
    volleyWindow.clear();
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

  function playWeaponFire(weaponId: WeaponId, tier: Tier, delay = 0, allowSpirit = false) {
    switch (weaponId) {
      case "think_ray": {
        // 深度思考射线：对齐 Ray.ts（RAY_MS = 180ms，前 32ms 射到头 + 额前宝石闪光）
        const startHz = 1180 + (tier - 1) * 60;
        playTone({ freqStart: startHz, freqEnd: 320, duration: 0.15, type: "triangle", volume: 0.08, delay });
        playTone({
          freqStart: 1640 + (tier - 1) * 50,
          freqEnd: 1320,
          duration: 0.032,
          type: "sine",
          volume: 0.038,
          delay,
        });
        return;
      }
      case "boom_whale": {
        // 回旋大肥鱼：对齐 WaterFx.jet（170ms 掌心水柱），低中频双层宽厚回旋呼啸
        const startHz = 210 + (tier - 1) * 14;
        playTone({ freqStart: startHz, freqEnd: startHz * 2, duration: 0.135, type: "triangle", volume: 0.072, delay });
        playTone({
          freqStart: 135,
          freqEnd: 215,
          duration: 0.12,
          type: "sine",
          volume: 0.052,
          delay: delay + 0.018,
        });
        return;
      }
      case "mini_turret": {
        // 迷你分身炮台放置：清脆机械双短咔嗒落位
        playTone({ freqStart: 460, freqEnd: 460, duration: 0.032, type: "square", volume: 0.042, delay });
        playTone({
          freqStart: 690,
          freqEnd: 740,
          duration: 0.052,
          type: "triangle",
          volume: 0.062,
          delay: delay + 0.032,
        });
        return;
      }
      case "whale_gun":
      default: {
        // 小鲸鱼水炮：短促上滑水泡正弦波；红阶每 4s 随 Spirit 大鲸影叠一层柔和鲸吟
        const startHz = 360 - (tier - 1) * 18;
        const endHz = 740 + (tier - 1) * 32;
        playTone({ freqStart: startHz, freqEnd: endHz, duration: 0.085, type: "sine", volume: 0.082, delay });
        if (tier === 4 && allowSpirit) playSpirit(delay);
      }
    }
  }

  function playSpirit(delay: number) {
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - lastSpiritTime < SPIRIT_GAP_SEC || now - lastDashWarnTime < SPIRIT_WARN_SUPPRESS_SEC) return;
    lastSpiritTime = now;
    playTone({
      freqStart: 195, freqEnd: 310, duration: 0.24, type: "sine",
      volume: 0.055, delay: delay + 0.02, attack: 0.025,
    });
  }

  function playTurretFire() {
    // 刻意轻而短，10 座炮台齐射也不吵
    playTone({ freqStart: 560, freqEnd: 880, duration: 0.042, type: "sine", volume: 0.038 });
  }

  function playExplosion() {
    // 红阶射线小爆破：低而短，音量刻意低于玩家受伤声
    playTone({ freqStart: 135, freqEnd: 48, duration: 0.09, type: "triangle", volume: 0.092 });
  }

  function playEnemyFire(enemyId: EnemyId) {
    if (enemyId === "gpt_boss") {
      playTone({ freqStart: 480, freqEnd: 205, duration: 0.105, type: "triangle", volume: 0.072 });
      playTone({ freqStart: 960, freqEnd: 360, duration: 0.065, delay: 0.018, type: "sine", volume: 0.044 });
      return;
    }
    if (enemyId === "gemini_twin") {
      // 双子扇形星弹（五颗只响一次）：科技闪烁双音
      playTone({ freqStart: 760, freqEnd: 410, duration: 0.095, type: "sawtooth", volume: 0.058 });
      playTone({ freqStart: 1120, freqEnd: 640, duration: 0.08, type: "sine", volume: 0.052, delay: 0.025 });
      return;
    }
    // 广告炮台：偏鼻音下行锯齿，明显不同于玩家水泡与激光
    playTone({ freqStart: 310, freqEnd: 195, duration: 0.07, type: "sawtooth", volume: 0.046 });
  }

  function playEnemyHit(crit: boolean, tier: Tier, delay = 0, vulnerableBreak = false) {
    if (crit) {
      playTone({ freqStart: 620, freqEnd: 1240, duration: 0.058, type: "square", volume: 0.048, delay });
      playTone({
        freqStart: 930,
        freqEnd: 1560,
        duration: 0.09,
        type: "sine",
        volume: 0.082,
        delay: delay + 0.03,
      });
    } else {
      // 高阶武器命中略微增厚基频但不提高音量，避免高频红武刺耳
      const startHz = 520 - (tier - 1) * 26;
      const endHz = 230 - (tier - 1) * 14;
      playTone({ freqStart: startHz, freqEnd: endHz, duration: 0.042, type: "triangle", volume: 0.058, delay });
    }
    if (vulnerableBreak) {
      // 歇菜易伤 1.5× 命中叠加清脆破甲层，仅多占 1 个普通战斗声部
      playTone({
        freqStart: 1760,
        freqEnd: 1174.66,
        duration: 0.048,
        type: "triangle",
        volume: 0.055,
        delay: delay + 0.008,
        attack: 0.002,
      });
    }
  }

  function playEnemyImmune() {
    // 成神无敌金属格挡叮当声：非谐高泛音短促脆响，归入普通战斗优先级并受节流保护不爆音
    playTone({ freqStart: 1480, freqEnd: 1390, duration: 0.052, type: "triangle", volume: 0.056, attack: 0.002 });
    playTone({ freqStart: 2280, freqEnd: 2120, duration: 0.042, type: "sine", volume: 0.042, delay: 0.006, attack: 0.002 });
  }

  // ───────────── KOTH 数据节点占点与 Gemini 双子三态音效（v3） ─────────────

  function playNodeWarned() {
    // 1.5s 定位预告：柔和深水雷达扫描双脉冲，预告节点即将激活
    playTone({ freqStart: 660, freqEnd: 880, duration: 0.075, type: "sine", volume: 0.068, attack: 0.008, priority: PRIORITY_EVENT });
    playTone({ freqStart: 880, freqEnd: 880, duration: 0.095, type: "sine", volume: 0.048, delay: 0.11, attack: 0.01, priority: PRIORITY_EVENT });
  }

  function playNodeSpawned() {
    // 节点激活：比 node_warned 更清亮明确的五度→八度雷达锁定提示
    playTone({ freqStart: 783.99, freqEnd: 1174.66, duration: 0.075, type: "triangle", volume: 0.088, attack: 0.005, priority: PRIORITY_EVENT });
    playTone({ freqStart: 1174.66, freqEnd: 1567.98, duration: 0.13, type: "sine", volume: 0.092, delay: 0.06, attack: 0.006, priority: PRIORITY_EVENT });
    playTone({ freqStart: 1567.98, freqEnd: 1567.98, duration: 0.09, type: "sine", volume: 0.055, delay: 0.13, attack: 0.005, priority: PRIORITY_EVENT });
  }

  function playNodeProgress(milestone: 25 | 50 | 75) {
    // 占点进度里程碑（25 / 50 / 75%）：随里程碑音高微弱递升的确认脉冲
    if (milestone === 25) {
      playTone({ freqStart: 587.33, freqEnd: 622.25, duration: 0.075, type: "sine", volume: 0.058, attack: 0.008, priority: PRIORITY_EVENT });
      playTone({ freqStart: 880, freqEnd: 880, duration: 0.055, type: "sine", volume: 0.032, delay: 0.025, attack: 0.006, priority: PRIORITY_EVENT });
      return;
    }
    if (milestone === 50) {
      playTone({ freqStart: 739.99, freqEnd: 783.99, duration: 0.08, type: "sine", volume: 0.064, attack: 0.008, priority: PRIORITY_EVENT });
      playTone({ freqStart: 1108.73, freqEnd: 1108.73, duration: 0.06, type: "sine", volume: 0.036, delay: 0.025, attack: 0.006, priority: PRIORITY_EVENT });
      return;
    }
    playTone({ freqStart: 880, freqEnd: 987.77, duration: 0.085, type: "triangle", volume: 0.072, attack: 0.007, priority: PRIORITY_EVENT });
    playTone({ freqStart: 1318.51, freqEnd: 1318.51, duration: 0.065, type: "sine", volume: 0.042, delay: 0.025, attack: 0.006, priority: PRIORITY_EVENT });
  }

  function playNodeLeft() {
    // 轻短温和离圈提示：中高频柔和正弦滑落，频段与音量远避玩家低频受伤声
    playTone({ freqStart: 540, freqEnd: 430, duration: 0.085, type: "sine", volume: 0.048, attack: 0.01, nodeExit: true, priority: PRIORITY_EVENT });
  }

  function playNodeExpired() {
    // 轻短温和节点关闭提示：柔和二阶下行正弦，绝不与玩家受伤低频撞车
    playTone({ freqStart: 587.33, freqEnd: 493.88, duration: 0.09, type: "sine", volume: 0.052, attack: 0.01, nodeExit: true, priority: PRIORITY_EVENT });
    playTone({ freqStart: 440, freqEnd: 369.99, duration: 0.12, type: "sine", volume: 0.042, delay: 0.075, attack: 0.012, nodeExit: true, priority: PRIORITY_EVENT });
  }

  function playNodeCaptured() {
    // 清脆明亮的 D 大调占满奖励和弦（紧致柱式绽放 + 超频高光，与 C 大调缓步升级琶音区分）
    playTone({ freqStart: 587.33, freqEnd: 592, duration: 0.24, type: "sine", volume: 0.095, attack: 0.005, priority: PRIORITY_EVENT });
    playTone({ freqStart: 739.99, freqEnd: 746, duration: 0.22, type: "triangle", volume: 0.088, delay: 0.025, attack: 0.005, priority: PRIORITY_EVENT });
    playTone({ freqStart: 880, freqEnd: 888, duration: 0.23, type: "sine", volume: 0.092, delay: 0.05, attack: 0.005, priority: PRIORITY_EVENT });
    playTone({ freqStart: 1174.66, freqEnd: 1479.98, duration: 0.26, type: "sine", volume: 0.105, delay: 0.075, attack: 0.006, priority: PRIORITY_EVENT });
  }

  function playBossPhaseChanged(to: BossPhase) {
    if (to === "god") {
      // 成神暴走无敌：低→中→高三层升调蓄力与星辉护盾展开音
      playTone({ freqStart: 185, freqEnd: 440, duration: 0.24, type: "sawtooth", volume: 0.088, attack: 0.02, priority: PRIORITY_BOSS });
      playTone({ freqStart: 369.99, freqEnd: 739.99, duration: 0.26, type: "triangle", volume: 0.105, delay: 0.06, attack: 0.015, priority: PRIORITY_BOSS });
      playTone({ freqStart: 739.99, freqEnd: 1479.98, duration: 0.28, type: "sine", volume: 0.095, delay: 0.14, attack: 0.015, priority: PRIORITY_BOSS });
      return;
    }
    if (to === "burnout") {
      // 算力过载歇菜虚弱：下行过载泄气 + 清脆破防开启输出窗
      playTone({ freqStart: 640, freqEnd: 160, duration: 0.26, type: "sawtooth", volume: 0.092, attack: 0.008, priority: PRIORITY_BOSS });
      playTone({ freqStart: 420, freqEnd: 130, duration: 0.28, type: "triangle", volume: 0.1, delay: 0.05, attack: 0.012, priority: PRIORITY_BOSS });
      playTone({ freqStart: 1046.5, freqEnd: 783.99, duration: 0.11, type: "sine", volume: 0.082, delay: 0.14, attack: 0.004, priority: PRIORITY_BOSS });
      return;
    }
    // 回到常规期 normal：极轻短中性复位音，不打断节奏
    playTone({ freqStart: 330, freqEnd: 440, duration: 0.09, type: "sine", volume: 0.055, attack: 0.01, priority: PRIORITY_EVENT });
  }

  function playMobKilled(mobId: MobId) {
    // 对齐 MobFx.kill（弹窗碎裂 + 50~85ms 胀破）：极轻短促，强节流不抢战斗主频
    if (mobId === "fat_slime") {
      playTone({ freqStart: 240, freqEnd: 115, duration: 0.072, type: "sine", volume: 0.054 });
      return;
    }
    if (mobId === "ad_turret") {
      playTone({ freqStart: 480, freqEnd: 220, duration: 0.058, type: "triangle", volume: 0.048 });
      return;
    }
    playTone({ freqStart: 680, freqEnd: 380, duration: 0.048, type: "sine", volume: 0.042 });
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
      volume: kind === "gold" ? 0.08 : 0.082,
      delay,
    });
  }

  // ───────────── Boss 警报、出场与击杀（含沉水） ─────────────

  function playWallWarning(intercept: boolean) {
    // 拦截墙的第二声更高，预警不按墙段数量叠放。
    playTone({ freqStart: 610, freqEnd: 780, duration: 0.095, type: "triangle", volume: 0.1, priority: PRIORITY_ALARM });
    playTone({ freqStart: 780, freqEnd: intercept ? 1320 : 980, duration: 0.13, delay: 0.13,
      type: "sine", volume: 0.11, priority: PRIORITY_ALARM });
  }

  function playGptRage() {
    playTone({ freqStart: 147, freqEnd: 294, duration: 0.24, type: "sawtooth", volume: 0.072, priority: PRIORITY_BOSS });
    playTone({ freqStart: 294, freqEnd: 880, duration: 0.25, delay: 0.08, type: "triangle", volume: 0.105, priority: PRIORITY_BOSS });
    playTone({ freqStart: 1175, freqEnd: 980, duration: 0.14, delay: 0.24, type: "sine", volume: 0.08, priority: PRIORITY_BOSS });
  }

  function playWallRaised() {
    playTone({ freqStart: 88, freqEnd: 176, duration: 0.17, type: "triangle", volume: 0.12, priority: PRIORITY_EVENT });
    playTone({ freqStart: 330, freqEnd: 110, duration: 0.145, delay: 0.06, type: "sine", volume: 0.09, priority: PRIORITY_EVENT });
  }

  function playWallDestroyed() {
    playTone({ freqStart: 1920, freqEnd: 680, duration: 0.075, type: "triangle", volume: 0.067, priority: PRIORITY_EVENT });
    playTone({ freqStart: 1280, freqEnd: 490, duration: 0.09, delay: 0.025, type: "sine", volume: 0.06, priority: PRIORITY_EVENT });
    playTone({ freqStart: 1175, freqEnd: 1397, duration: 0.12, delay: 0.09, type: "sine", volume: 0.078, priority: PRIORITY_EVENT });
  }

  function playBossSpawn(enemyId: BossId) {
    if (enemyId === "gpt_boss") {
      playTone({ freqStart: 98, freqEnd: 147, duration: 0.32, type: "triangle", volume: 0.12, priority: PRIORITY_BOSS });
      playTone({ freqStart: 392, freqEnd: 294, duration: 0.24, delay: 0.1, type: "sine", volume: 0.1, priority: PRIORITY_BOSS });
      return;
    }
    if (enemyId === "grok_elite") {
      // Grok 女王出水落地（RISE_MS = 250ms）：低沉威压号角上扬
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
    // 黑心双子出水（TWIN_RISE_MS = 250ms，同 tick 两条只响一次）：空灵双声部共振上扬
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
    // 黑心双子换位预警：高频三音交叉科技锁定，与 Grok 鲜明区分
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
      // Grok 冲锋破风低吼（贴合 420ms 冲锋水墙）
      playTone({
        freqStart: 320,
        freqEnd: 82,
        duration: 0.25,
        type: "sawtooth",
        volume: 0.125,
        priority: PRIORITY_ALARM,
      });
      playTone({
        freqStart: 160,
        freqEnd: 56,
        duration: 0.25,
        type: "triangle",
        volume: 0.12,
        priority: PRIORITY_ALARM,
      });
      return;
    }
    // 黑心双子换位突进（同 tick 两条只响一次，贴合 350ms 换位水痕）
    playTone({
      freqStart: 960,
      freqEnd: 260,
      duration: 0.21,
      type: "triangle",
      volume: 0.11,
      priority: PRIORITY_ALARM,
    });
    playTone({
      freqStart: 540,
      freqEnd: 1200,
      duration: 0.19,
      type: "sine",
      volume: 0.095,
      delay: 0.03,
      priority: PRIORITY_ALARM,
    });
  }

  function playBossKilled(enemyId: BossId, delay = 0) {
    if (enemyId === "gpt_boss") {
      // 只有真实击杀才叠加低频崩解和高频收束，存活通关沿用普通胜利音。
      playTone({ freqStart: 220, freqEnd: 48, duration: 0.31, type: "sawtooth", volume: 0.09, delay, priority: PRIORITY_BOSS });
      playTone({ freqStart: 1568, freqEnd: 392, duration: 0.17, type: "triangle", volume: 0.08, delay: delay + 0.05, priority: PRIORITY_BOSS });
      playTone({ freqStart: 587, freqEnd: 880, duration: 0.26, type: "sine", volume: 0.1, delay: delay + 0.16, priority: PRIORITY_BOSS });
      playTone({ freqStart: 1175, duration: 0.32, type: "sine", volume: 0.085, delay: delay + 0.28, priority: PRIORITY_BOSS });
      return;
    }
    if (enemyId === "grok_elite") {
      // 暴走女王击杀：0ms 裂框爆水 + 90/180ms 崩解号角 + 500ms 精准对齐 MELT_AT 化泡沉水（收在 DEATH_MS 830ms 内）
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
        delay: delay + 0.09,
        priority: PRIORITY_BOSS,
      });
      playTone({
        freqStart: 523.25,
        freqEnd: 535,
        duration: 0.24,
        type: "triangle",
        volume: 0.12,
        delay: delay + 0.18,
        priority: PRIORITY_BOSS,
      });
      playTone({
        freqStart: 300,
        freqEnd: 155,
        duration: 0.24,
        type: "sine",
        volume: 0.075,
        delay: delay + 0.5,
        attack: 0.02,
        priority: PRIORITY_BOSS,
      });
      return;
    }
    // 黑心双子击杀：对齐 Twins 首杀六成规模（FIRST_FALL = 0.6）、终杀整套，200ms 精准对齐 SINK_AT 沉水白沫
    const isFinalTwin = twinsKilledInWave >= 1;
    twinsKilledInWave++;
    const volMul = isFinalTwin ? 1.0 : 0.76;
    const tailDur = isFinalTwin ? 0.25 : 0.18;

    playTone({
      freqStart: 440,
      freqEnd: 140,
      duration: 0.19,
      type: "triangle",
      volume: 0.115 * volMul,
      delay,
      priority: PRIORITY_BOSS,
    });
    playTone({
      freqStart: 659.25,
      freqEnd: 680,
      duration: 0.16,
      type: "sine",
      volume: 0.115 * volMul,
      delay: delay + 0.07,
      priority: PRIORITY_BOSS,
    });
    playTone({
      freqStart: 880,
      freqEnd: 910,
      duration: tailDur,
      type: "sine",
      volume: 0.125 * volMul,
      delay: delay + 0.14,
      priority: PRIORITY_BOSS,
    });
    playTone({
      freqStart: 370,
      freqEnd: 170,
      duration: 0.22,
      type: "sine",
      volume: 0.075 * volMul,
      delay: delay + 0.2,
      attack: 0.02,
      priority: PRIORITY_BOSS,
    });
  }

  // ───────────── 升级、商店、合成红武合流、受伤与结算 ─────────────

  function playLevelGained() {
    // 对齐 HeroMotion / Reactions 庆祝动作：50ms 换正面起跳，总长 ~470ms 贴合 CHEER = 480ms 落地压弹
    playTone({
      freqStart: 440,
      freqEnd: 494,
      duration: 0.05,
      type: "sine",
      volume: 0.06,
      delay: 0,
      priority: PRIORITY_EVENT,
    });
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((hz, i) => {
      const isLast = i === notes.length - 1;
      playTone({
        freqStart: hz,
        freqEnd: hz * 1.02,
        duration: isLast ? 0.195 : 0.15,
        type: "triangle",
        volume: isLast ? 0.115 : 0.105,
        delay: 0.05 + i * 0.07,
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
    if (tier >= 4) {
      // 合成红武（商店内）：汇流上扬 + 金红高亮四音琶音 + 温暖低音托底，明显比普武更隆重
      playTone({
        freqStart: 392,
        freqEnd: 659.25,
        duration: 0.14,
        type: "sine",
        volume: 0.09,
        delay: 0,
        priority: PRIORITY_EVENT,
      });
      const redNotes = [659.25, 830.61, 987.77, 1318.51];
      redNotes.forEach((hz, i) => {
        const isLast = i === redNotes.length - 1;
        playTone({
          freqStart: hz,
          freqEnd: hz * 1.01,
          duration: isLast ? 0.26 : 0.18,
          type: "triangle",
          volume: isLast ? 0.125 : 0.11,
          delay: 0.06 + i * 0.055,
          priority: PRIORITY_EVENT,
        });
      });
      playTone({
        freqStart: 329.63,
        freqEnd: 332,
        duration: 0.28,
        type: "sine",
        volume: 0.095,
        delay: 0.225,
        priority: PRIORITY_EVENT,
      });
      return;
    }
    // 蓝/紫武合成：按品阶微升调性
    const scaleMul = tier === 3 ? 1.122 : 1.0;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((hz, i) => {
      const f = hz * scaleMul;
      playTone({
        freqStart: f,
        freqEnd: f,
        duration: 0.2,
        type: "triangle",
        volume: 0.112,
        delay: i * 0.05,
        priority: PRIORITY_EVENT,
      });
    });
  }

  /** 开波合流点睛呼应：严格不重播整段合成声，仅在 Confluence 汇合点（~250ms）轻点 1~2 声水光/鲸影 */
  function playConfluenceMeetAccent(tier: Tier) {
    if (tier >= 4) {
      playTone({
        freqStart: 1318.51,
        freqEnd: 1760,
        duration: 0.12,
        type: "sine",
        volume: 0.078,
        delay: CONFLUENCE_MEET_DELAY_SEC,
        priority: PRIORITY_EVENT,
      });
      playTone({
        freqStart: 220,
        freqEnd: 330,
        duration: 0.18,
        type: "sine",
        volume: 0.055,
        delay: CONFLUENCE_MEET_DELAY_SEC,
        attack: 0.02,
        priority: PRIORITY_EVENT,
      });
      return;
    }
    playTone({
      freqStart: 1046.5,
      freqEnd: 1318.51,
      duration: 0.09,
      type: "sine",
      volume: 0.065,
      delay: CONFLUENCE_MEET_DELAY_SEC,
      priority: PRIORITY_EVENT,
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
    // 对齐 HeroMotion HIT = 260ms 与 SurgeFx.hurt 35ms 水珠溅散：总长 225ms，压过红阶爆破
    playTone({
      freqStart: 165,
      freqEnd: 50,
      duration: 0.19,
      type: "triangle",
      volume: 0.17,
      priority: PRIORITY_DAMAGE,
    });
    playTone({
      freqStart: 108,
      freqEnd: 42,
      duration: 0.21,
      type: "sine",
      volume: 0.15,
      priority: PRIORITY_DAMAGE,
    });
    playTone({
      freqStart: 340,
      freqEnd: 170,
      duration: 0.11,
      type: "sine",
      volume: 0.058,
      delay: 0.035,
      priority: PRIORITY_DAMAGE,
    });
  }

  function playPlayerDied() {
    // 对齐 Reactions.fall：50ms 换正面 + 150ms 跌落 = 200ms 坐地弹跳，450ms 定格（早于 600ms 结算页）
    playTone({
      freqStart: 250,
      freqEnd: 125,
      duration: 0.19,
      type: "triangle",
      volume: 0.145,
      priority: PRIORITY_DAMAGE,
    });
    playTone({
      freqStart: 135,
      freqEnd: 52,
      duration: 0.235,
      type: "sine",
      volume: 0.145,
      delay: 0.2,
      priority: PRIORITY_DAMAGE,
    });
  }

  function playPlayerDashed() {
    // 对齐 HeroMotion.glide 180ms：前 60ms 扑下上扬 + 45..180ms 贴地滑水下潜
    playTone({
      freqStart: 240,
      freqEnd: 620,
      duration: 0.06,
      type: "sine",
      volume: 0.085,
      priority: PRIORITY_EVENT,
    });
    playTone({
      freqStart: 520,
      freqEnd: 185,
      duration: 0.12,
      type: "triangle",
      volume: 0.075,
      delay: 0.045,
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
    // 明亮欢快的 C 大调五音胜利号角（对齐举杯定格高光）
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((hz, i) => {
      const isLast = i === notes.length - 1;
      playTone({
        freqStart: hz,
        freqEnd: hz * 1.01,
        duration: isLast ? 0.32 : 0.15,
        type: "triangle",
        volume: isLast ? 0.122 : 0.102,
        delay: i * 0.065,
        priority: PRIORITY_EVENT,
      });
    });
    playTone({
      freqStart: 659.25,
      freqEnd: 665,
      duration: 0.3,
      type: "sine",
      volume: 0.088,
      delay: 4 * 0.065,
      priority: PRIORITY_EVENT,
    });
    playTone({
      freqStart: 523.25,
      freqEnd: 525,
      duration: 0.28,
      type: "sine",
      volume: 0.072,
      delay: 4 * 0.065,
      priority: PRIORITY_EVENT,
    });
  }

  function resetCombatCueTimers() {
    gptTimes.clear();
    combatTimes.clear();
    lastDashWarnTime = -Infinity;
    lastHitTime = -Infinity;
    lastImmuneTime = -Infinity;
    lastVulnerableHitTime = -Infinity;
    lastNodeLeftTime = -Infinity;
  }

  function resetRunAudioState(resetCrossWave = false) {
    pickupStep = 0;
    lastPickupTime = -Infinity;
    lastFireTime = -Infinity;
    lastTurretTime = -Infinity;
    lastMobKillTime = -Infinity;
    lastExplosionTime = -Infinity;
    lastAdFireTime = -Infinity;
    lastTwinFireTime = -Infinity;
    resetCombatCueTimers();
    deadBossIds.clear();
    spawnedBossIds.clear();
    gptId = null;
    gptRaged = false;
    lastBossSpawnTime = { grok_elite: -Infinity, gemini_twin: -Infinity, gpt_boss: -Infinity };
    twinsKilledInWave = 0;
    if (resetCrossWave) {
      lastSpiritTime = -Infinity;
      pendingConfluenceTier = null;
    }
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
      if (muted) stopMetaVoices();
    },

    handle(events: readonly GameEvent[]) {
      if (destroyed || events.length === 0) return;

      const { weapons, towers } = collectVolleys(events);

      // 找到最后一次 run_started：清旧局残留声部与计时，只消费其后的新局事件（绝不改 muted）
      let lastRunStartIndex = -1;
      for (let i = 0; i < events.length; i++) {
        if (events[i]?.type === "run_started") {
          lastRunStartIndex = i;
        }
      }
      if (lastRunStartIndex !== -1) {
        stopMetaVoices();
        settlementSeen = false;
        lastMetaTime.meta_buy = lastMetaTime.meta_refund = -Infinity;
        stopRunVoices();
        resetRunAudioState(true);
      }

      const activeEvents = lastRunStartIndex === -1 ? events : events.slice(lastRunStartIndex + 1);
      if (activeEvents.length === 0) return;

      // 切波（离开商店进下一波）、波末结束或暂停时清掉残留声部，避免警报/商店/战斗尾音串波或暂停续响
      const hasWaveStarted = activeEvents.some((e) => e.type === "wave_started");
      let lastWaveClearedIndex = -1;
      let lastPauseIndex = -1;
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
        } else if (e.type === "phase_changed" && e.to === "paused") {
          lastPauseIndex = i;
        }
      }

      // 记录待播的商店合流品阶（即便当前静音也保持状态与画布一致）
      for (const e of activeEvents) {
        if (e.type === "weapon_merged") {
          pendingConfluenceTier =
            pendingConfluenceTier === null ? e.tier : (Math.max(pendingConfluenceTier, e.tier) as Tier);
        }
      }

      let waveConfluenceTier: Tier | null = null;
      if (hasWaveStarted && lastRunStartIndex === -1) {
        waveConfluenceTier = pendingConfluenceTier;
        pendingConfluenceTier = null;
        stopRunVoices();
        resetRunAudioState(false);
      } else if (hasWaveCleared || hasVictory || lastPauseIndex !== -1) {
        stopRunVoices();
      }

      if (lastPauseIndex !== -1) resetCombatCueTimers();

      // 即使静音也跟踪实体交替。首次出场沿用预告，重生以带新 ID 的落地事件为准。
      let gptKillIndex = -1;
      for (let i = 0; i < activeEvents.length; i++) {
        const e = activeEvents[i]!;
        if (e.type === "enemy_killed" && isBossId(e.enemyId) && e.enemyId !== "gpt_boss") deadBossIds.add(e.id);
        if (e.type === "enemy_spawned" && isBossId(e.enemyId) && !deadBossIds.has(e.id) && !spawnedBossIds.has(e.id)) {
          spawnedBossIds.add(e.id);
          // 同波重生只开放对应 Boss 的音效，不能冲掉道具或其他 Boss 的节流。
          const prefix = e.enemyId === "grok_elite" ? "grok_" : e.enemyId === "gemini_twin" ? "twin_" : "gpt_";
          for (const key of combatTimes.keys()) {
            if (key.startsWith(prefix) || key.startsWith(`warn_${prefix}`)) combatTimes.delete(key);
          }
          if (e.enemyId === "gemini_twin") combatTimes.delete("star_mine_detonated");
          combatTimes.delete(e.enemyId);
          combatTimes.delete(`warn_${e.enemyId}`);
        }
        if (e.type === "enemy_spawned" && e.enemyId === "gpt_boss") {
          if (deadBossIds.has(e.id) || gptId === e.id) continue;
          if (gptId !== null) {
            gptTimes.clear();
            gptRaged = false;
            lastBossSpawnTime.gpt_boss = -Infinity;
          }
          gptId = e.id;
        } else if (e.type === "enemy_killed" && e.enemyId === "gpt_boss") {
          if (deadBossIds.has(e.id) || (gptId !== null && e.id !== gptId)) continue;
          gptId = e.id;
          deadBossIds.add(e.id);
          gptKillIndex = i;
        }
      }

      if (!unlocked || muted) {
        if (hasWaveCleared) twinsKilledInWave = 0;
        return;
      }
      if (!ensureContext() || !ctx) return;

      const now = ctx.currentTime;

      const fires: Extract<GameEvent, { type: "weapon_fired" }>[] = [];
      let hasTurretFire = false;
      let hasExplosion = false;
      const enemyFires = new Set<EnemyId>();
      const bossSpawns = new Set<BossId>();
      let wallWarning: Extract<GameEvent, { type: "gpt_wall_warned" }> | undefined;
      let rage = false;
      let wallRaised = false;
      let wallHit = false;
      let wallCrossed = false;
      let wallDestroyed = false;
      let sweep = false;
      const combatCues = new Set<CombatCue>();
      const dashWarns = new Set<BossId>();
      const bossDashes = new Set<BossId>();
      let bossPhaseTo: BossPhase | null = null;
      const bossKills: BossId[] = [];
      const seenBossKillIds = new Set<number>();
      let mobKill: MobId | null = null;
      const critHits: Extract<GameEvent, { type: "enemy_hit" }>[] = [];
      const normalHits: Extract<GameEvent, { type: "enemy_hit" }>[] = [];
      let hasEnemyImmune = false;
      let hasNodeWarned = false;
      let hasNodeSpawned = false;
      let nodeProgressMilestone: 25 | 50 | 75 | null = null;
      let hasNodeLeft = false;
      let hasNodeCaptured = false;
      let hasNodeExpired = false;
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
        const beforePause = lastPauseIndex !== -1 && i < lastPauseIndex;
        if (beforePause) continue;
        // 按事件顺序截断拾取反馈，清场后不再接收电容或 EMP。
        if (event.type === "wave_cleared" || (event.type === "phase_changed" && event.to === "wave_sweep")) sweep = true;
        switch (event.type) {
          case "emp_triggered":
          case "shield_blocked":
          case "combat_drop_spawned":
            if (!sweep) combatCues.add(event.type);
            break;
          case "combat_drop_collected":
            if (!sweep) combatCues.add(event.kind);
            break;
          case "grok_enraged":
            if (!deadBossIds.has(event.id)) combatCues.add(event.type);
            break;
          case "star_mine_detonated":
            if (!deadBossIds.has(event.ownerId)) combatCues.add(event.type);
            break;
          case "obstacle_charge_started":
            if (gptId === null || event.ownerId === gptId) combatCues.add("warn_gpt_wall_pulse");
            break;
          case "boss_skill_warned":
          case "boss_skill_triggered": {
            if (deadBossIds.has(event.ownerId)) break;
            if (event.enemyId === "gpt_boss" && gptId !== null && event.ownerId !== gptId) break;
            const warn = event.type === "boss_skill_warned";
            const skill = event.skill;
            // 换位与连冲兼容专用事件，筑墙继续使用带阵型信息的专用事件。
            if (skill === "twin_swap" || skill === "grok_dash" || skill === "grok_dash2") {
              if (!beforeWaveClear) (warn ? dashWarns : bossDashes).add(event.enemyId);
            } else if (skill !== "gpt_wall") {
              combatCues.add(warn ? `warn_${skill}` : skill);
            }
            break;
          }
          case "weapon_fired":
            if (!event.volley) fires.push(event);
            break;
          case "turret_fired":
            if (!event.volley) hasTurretFire = true;
            break;
          case "explosion":
            hasExplosion = true;
            break;
          case "gpt_phase_changed":
            if (gptId === null || event.id === gptId) rage = true;
            break;
          case "gpt_wall_warned":
            if (gptId === null || event.ownerId === gptId) wallWarning = event;
            break;
          case "obstacle_spawned":
            if (gptId === null || event.obstacle.ownerId === gptId) wallRaised = true;
            break;
          case "obstacle_hit":
            if (event.hp > 0) wallHit = true;
            break;
          case "obstacle_crossed":
            wallCrossed = true;
            break;
          case "obstacle_broken":
            if (event.reason === "destroyed") wallDestroyed = true;
            if (event.reason === "detonated") combatCues.add("gpt_wall_pulse");
            break;
          case "enemy_spawned":
            if (!beforeWaveClear && event.enemyId === "gpt_boss" && event.id === gptId) bossSpawns.add(event.enemyId);
            break;
          case "enemy_fired":
            if (event.enemyId === "gpt_boss" && gptId !== null && event.id !== gptId) break;
            enemyFires.add(event.enemyId);
            break;
          case "spawn_warned":
            if (!beforeWaveClear && isBossId(event.enemyId)) bossSpawns.add(event.enemyId);
            break;
          case "dash_warned":
            if (event.enemyId === "gpt_boss" || deadBossIds.has(event.ownerId)) break;
            if (!beforeWaveClear) dashWarns.add(event.enemyId);
            break;
          case "boss_dashed":
            if (event.enemyId === "gpt_boss" || deadBossIds.has(event.id)) break;
            if (!beforeWaveClear) bossDashes.add(event.enemyId);
            break;
          case "boss_phase_changed":
            if (!beforeWaveClear && event.enemyId === "gemini_twin") bossPhaseTo = event.to;
            break;
          case "enemy_immune":
            if (!beforeWaveClear) hasEnemyImmune = true;
            break;
          case "node_warned":
            if (!beforeWaveClear) hasNodeWarned = true;
            break;
          case "node_spawned":
            if (!beforeWaveClear) hasNodeSpawned = true;
            break;
          case "node_progress":
            if (!beforeWaveClear) {
              if (nodeProgressMilestone === null || event.milestone > nodeProgressMilestone) {
                nodeProgressMilestone = event.milestone;
              }
            }
            break;
          case "node_left":
            if (!beforeWaveClear) hasNodeLeft = true;
            break;
          case "node_captured":
            hasNodeCaptured = true;
            break;
          case "node_expired":
            if (!beforeWaveClear) hasNodeExpired = true;
            break;
          case "enemy_killed":
            if (event.enemyId === "gpt_boss") {
              if (i === gptKillIndex) bossKills.push(event.enemyId);
            } else if (isBossId(event.enemyId)) {
              if (!seenBossKillIds.has(event.id)) {
                seenBossKillIds.add(event.id);
                bossKills.push(event.enemyId);
              }
            } else if (!beforeWaveClear) {
              if (mobKill === null || MOB_KILL_WEIGHT[event.enemyId] > MOB_KILL_WEIGHT[mobKill]) {
                mobKill = event.enemyId;
              }
            }
            break;
          case "enemy_hit":
            if (event.enemyId === "gpt_boss" && gptId !== null && event.id !== gptId) break;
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
      const gptActive = (gptId === null || !deadBossIds.has(gptId)) &&
        !hasWaveCleared && !hasVictory && !sweep && !hasPlayerDied;
      function allowGpt(key: GptCue, gap: number) {
        if (now - (gptTimes.get(key) ?? -Infinity) < gap) return false;
        gptTimes.set(key, now);
        return true;
      }
      if (gptActive && wallWarning && !wallRaised && allowGpt("warn", 0.3)) {
        lastDashWarnTime = now;
        playWallWarning(wallWarning.formation === "intercept");
      }
      function allowCombat(key: CombatCue | BossId | `warn_${BossId}`) {
        if (now - (combatTimes.get(key) ?? -Infinity) < 0.12) return false;
        combatTimes.set(key, now);
        return true;
      }
      for (const bossId of dashWarns) {
        if (!allowCombat(`warn_${bossId}`)) continue;
        lastDashWarnTime = now;
        playDashWarned(bossId);
      }
      for (const bossId of bossDashes) {
        if (!allowCombat(bossId)) continue;
        playBossDashed(bossId);
      }

      // 同帧多落点、多墙和星雷共享一次音型，跨帧按类别限频，预警与落点分别计时。
      if (!hasVictory && !hasPlayerDied) {
        for (const key of combatCues) {
          // 末击可能直接结束本波。只保留清场前已触发的两种范围攻击，墙体自爆仍静默。
          if (sweep && key !== "drop_bomb" && key !== "emp_triggered") continue;
          if (key.includes("gpt_") && !gptActive) continue;
          if (!allowCombat(key)) continue;
          const alarm = key.startsWith("warn_");
          if (alarm) lastDashWarnTime = now;
          const priority = alarm ? PRIORITY_ALARM : key === "shield_blocked" ? PRIORITY_DAMAGE
            : key.startsWith("drop_") || key === "combat_drop_spawned" || key === "emp_triggered"
              ? PRIORITY_EVENT : PRIORITY_BOSS;
          for (const tone of combatTones[key]) playTone({ ...tone, priority });
        }
      }

      // 2. 次高优先级：玩家阵亡 / 受伤
      // 相邻帧受伤也要让出提示声，尚未起音的过期尾音直接断开。
      if (hasPlayerDied || hasPlayerHit) {
        for (const voice of activeVoices) {
          if (voice.nodeExit) silenceVoice(voice, now, STEAL_FADE_OUT_SEC);
        }
      }
      if (hasPlayerDied) {
        playPlayerDied();
      } else if (hasPlayerHit) {
        playPlayerHit();
      }

      // 3. Boss 出场、三态切换与击杀（双子同批死亡错开 90ms 起音，先播放后再清波次计数）
      for (const bossId of bossSpawns) {
        // GPT 的预告与实际出场可能跨帧，每个实体只播一次。
        if (bossId === "gpt_boss" && (!gptActive || lastBossSpawnTime[bossId] !== -Infinity)) continue;
        if (now - lastBossSpawnTime[bossId] >= BOSS_SPAWN_MIN_GAP_SEC) {
          lastBossSpawnTime[bossId] = now;
          playBossSpawn(bossId);
        }
      }
      if (gptActive && rage && !gptRaged) {
        gptRaged = true;
        playGptRage();
      }
      if (bossPhaseTo !== null) {
        playBossPhaseChanged(bossPhaseTo);
      }
      bossKills.forEach((bossId, i) => playBossKilled(bossId, i * 0.09));
      if (hasWaveCleared) twinsKilledInWave = 0;

      // 4. 常规反馈（通关、过波、数据节点占点、开波合流点睛、冲刺、升级、商店）
      if (hasVictory) {
        playVictory();
      } else if (hasWaveCleared) {
        playWaveCleared();
      }
      if (gptActive && wallRaised && allowGpt("raised", 0.2)) playWallRaised();
      if (wallDestroyed && allowGpt("destroyed", 0.12)) playWallDestroyed();
      if (gptActive && wallCrossed && allowGpt("crossed", 0.16)) {
        playTone({ freqStart: 420, freqEnd: 1260, duration: 0.085, type: "sine", volume: 0.06, priority: PRIORITY_EVENT });
      }
      if (hasNodeCaptured) {
        playNodeCaptured();
      } else {
        if (hasNodeSpawned) {
          playNodeSpawned();
        } else if (hasNodeWarned) {
          playNodeWarned();
        }
        if (nodeProgressMilestone !== null) {
          playNodeProgress(nodeProgressMilestone);
        }
        if ((hasNodeExpired || hasNodeLeft) && !hasPlayerDied && !hasPlayerHit &&
            !activeVoices.some((v) => v.priority === PRIORITY_DAMAGE && v.stopTime > now)) {
          if (hasNodeExpired) playNodeExpired();
          else if (now - lastNodeLeftTime >= NODE_LEFT_MIN_GAP_SEC) {
            lastNodeLeftTime = now;
            playNodeLeft();
          }
        }
      }
      if (waveConfluenceTier !== null) {
        playConfluenceMeetAccent(waveConfluenceTier);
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

      // 5. 高频战斗事件（合并 + 节流 + 普通声部上限 8，满额先丢开火、命中、杂兵击杀和吃豆）
      if (hasExplosion && now - lastExplosionTime >= EXPLOSION_MIN_GAP_SEC) {
        lastExplosionTime = now;
        playExplosion();
      }

      if (gptActive && wallHit && !wallDestroyed && allowGpt("hit", 0.085)) {
        playTone({ freqStart: 245, freqEnd: 92, duration: 0.065, type: "triangle", volume: 0.069 });
      }
      if (gptActive && enemyFires.has("gpt_boss") && allowGpt("fire", 0.15)) playEnemyFire("gpt_boss");
      if (enemyFires.has("gemini_twin") && now - lastTwinFireTime >= TWIN_FIRE_MIN_GAP_SEC) {
        lastTwinFireTime = now;
        playEnemyFire("gemini_twin");
      }
      if (enemyFires.has("ad_turret") && now - lastAdFireTime >= AD_FIRE_MIN_GAP_SEC) {
        lastAdFireTime = now;
        playEnemyFire("ad_turret");
      }

      // 先保留暴击重音，再排武器和塔。已消费的轮次超限即丢弃，不占后续异种武器的位置。
      if (weapons.length || towers.length) {
        pruneVoices(now);
        const critReserve = critHits.length && now - lastHitTime >= HIT_MIN_GAP_SEC ? 2 : 0;
        const budget = Math.max(0, MAX_COMBAT_VOICES - activeVoices.length - critReserve);
        const total = weapons.length + towers.length;
        const gain = 1 / Math.sqrt(Math.max(1, Math.min(budget, total) + activeVoices.length));
        const firstTick = Math.min(weapons[0]?.tick ?? Infinity, towers[0]?.tick ?? Infinity);
        let spiritDelay: number | undefined;
        let count = 0;
        for (let i = 0; i < total && count < budget; i++) {
          const tower = i >= weapons.length;
          const v = tower ? towers[i - weapons.length]! : weapons[i]!;
          const delay = volleyDelay(v.tick, firstTick, count);
          const start = now + delay;
          if (!volleyWindow.reserve(v.weaponId, now, start)) continue;
          playTone(volleyTone(v, tower, gain), start);
          count++;
          if (v.weaponId === "whale_gun" && v.tier === 4) spiritDelay ??= delay;
        }
        if (spiritDelay !== undefined && count < budget) playSpirit(spiritDelay);
      }

      if (fires.length > 0 && now - lastFireTime >= FIRE_MIN_GAP_SEC) {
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
        chosen.forEach((f, i) => {
          const delay = i * 0.022;
          if (!volleyWindow.reserve(f.weaponId, now, now + delay)) return;
          lastFireTime = now;
          playWeaponFire(f.weaponId, f.tier, delay, dashWarns.size === 0);
        });
      }

      if (hasTurretFire && now - lastTurretTime >= TURRET_MIN_GAP_SEC &&
          volleyWindow.reserve("mini_turret", now, now)) {
        lastTurretTime = now;
        playTurretFire();
      }

      if (hasEnemyImmune && now - lastImmuneTime >= IMMUNE_MIN_GAP_SEC) {
        lastImmuneTime = now;
        playEnemyImmune();
      }

      if ((critHits.length > 0 || normalHits.length > 0) && now - lastHitTime >= HIT_MIN_GAP_SEC) {
        lastHitTime = now;
        const selected: Extract<GameEvent, { type: "enemy_hit" }>[] = [];
        // 同一类命中优先保留易伤目标，仍然先播暴击。
        const firstCrit = critHits.find((hit) => hit.vulnerable) ?? critHits[0];
        if (firstCrit) selected.push(firstCrit);
        if (selected.length < MAX_HITS_PER_BATCH) {
          const second = normalHits.find((hit) => hit.vulnerable) ?? normalHits[0] ??
            critHits.find((hit) => hit !== firstCrit);
          if (second) selected.push(second);
        }

        selected.forEach((hit, i) => {
          const canPlayVulnLayer = hit.vulnerable === true && now - lastVulnerableHitTime >= VULN_BREAK_MIN_GAP_SEC;
          if (canPlayVulnLayer) lastVulnerableHitTime = now;
          playEnemyHit(hit.crit, hit.tier, i * 0.02, canPlayVulnLayer);
        });
      }

      if (mobKill !== null && now - lastMobKillTime >= MOB_KILL_MIN_GAP_SEC) {
        lastMobKillTime = now;
        playMobKilled(mobKill);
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
      if (destroyed || !unlocked) return;
      // v4 的 cue 不带 runId。静音时也消费结算通知，防止解除静音后重复入账提示。
      if (cue === "shards_earned") {
        if (settlementSeen) return;
        settlementSeen = true;
      }
      if (muted) return;
      if (!ensureContext() || !ctx) return;

      if (cue === "meta_buy" || cue === "meta_refund" || cue === "shards_earned") {
        if (cue !== "shards_earned") {
          const now = ctx.currentTime;
          if (now - lastMetaTime[cue] < META_REPEAT_SEC) return;
          lastMetaTime[cue] = now;
        }
        for (const tone of META_TONES[cue]) {
          playTone({ ...tone, priority: PRIORITY_EVENT, channel: "meta" });
        }
        return;
      }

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
