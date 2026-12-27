import { afterEach, describe, expect, test } from "vitest";
import type { GameEvent, WeaponId } from "../contract/types";
import { createSoundPlayer } from "./index";

interface ParamCall {
  op: "set" | "linear" | "exp" | "cancel";
  value?: number;
  time: number;
}

class FakeAudioParam {
  value: number;
  readonly calls: ParamCall[] = [];

  constructor(initial = 0) {
    this.value = initial;
  }

  setValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ op: "set", value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ op: "linear", value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ op: "exp", value, time });
    return this;
  }

  cancelScheduledValues(time: number) {
    this.calls.push({ op: "cancel", time });
    return this;
  }
}

class FakeAudioNode {
  readonly outputs = new Set<FakeAudioNode>();

  connect(target: FakeAudioNode) {
    this.outputs.add(target);
    return target;
  }

  disconnect() {
    this.outputs.clear();
  }
}

class FakeGainNode extends FakeAudioNode {
  readonly gain = new FakeAudioParam(1);
}

class FakeCompressorNode extends FakeAudioNode {
  readonly threshold = new FakeAudioParam(-24);
  readonly knee = new FakeAudioParam(30);
  readonly ratio = new FakeAudioParam(12);
  readonly attack = new FakeAudioParam(0.003);
  readonly release = new FakeAudioParam(0.25);
}

class FakeOscillatorNode extends FakeAudioNode {
  type: OscillatorType = "sine";
  readonly frequency = new FakeAudioParam(440);
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;

  start(when = 0) {
    this.startedAt = when;
  }

  stop(when = 0) {
    this.stoppedAt = when;
  }

  initialFrequency(): number {
    const first = this.frequency.calls.find((c) => c.op === "set");
    return first?.value ?? this.frequency.value;
  }
}

class FakeAudioContext {
  currentTime = 0;
  state: AudioContextState | "interrupted" = "suspended";
  readonly destination = new FakeAudioNode();
  readonly gains: FakeGainNode[] = [];
  readonly compressors: FakeCompressorNode[] = [];
  readonly oscillators: FakeOscillatorNode[] = [];
  resumeCalls = 0;
  closeCalls = 0;

  resume() {
    this.resumeCalls++;
    this.state = "running";
    return Promise.resolve();
  }

  close() {
    this.closeCalls++;
    this.state = "closed";
    return Promise.resolve();
  }

  createGain() {
    const node = new FakeGainNode();
    this.gains.push(node);
    return node;
  }

  createDynamicsCompressor() {
    const node = new FakeCompressorNode();
    this.compressors.push(node);
    return node;
  }

  createOscillator() {
    const node = new FakeOscillatorNode();
    this.oscillators.push(node);
    return node;
  }

  /** 计算所有已启动振荡器中，任意时间点上同时发声的最大数量 */
  maxConcurrentOscillators(): number {
    const points: { time: number; delta: number }[] = [];
    for (const osc of this.oscillators) {
      if (osc.startedAt === null) continue;
      const start = osc.startedAt;
      const stop = osc.stoppedAt ?? start + 1;
      points.push({ time: start, delta: 1 }, { time: stop, delta: -1 });
    }
    // 同一时刻先结束再开始，避免边界误算重叠
    points.sort((a, b) => a.time - b.time || a.delta - b.delta);
    let current = 0;
    let peak = 0;
    for (const p of points) {
      current += p.delta;
      if (current > peak) peak = current;
    }
    return peak;
  }

  hasPathToDestination(start: FakeAudioNode): boolean {
    const visited = new Set<FakeAudioNode>();
    const stack = [start];
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (node === this.destination) return true;
      if (visited.has(node)) continue;
      visited.add(node);
      for (const next of node.outputs) stack.push(next);
    }
    return false;
  }
}

const originalAudioContext = (globalThis as Record<string, unknown>).AudioContext;
const originalWebkitAudioContext = (globalThis as Record<string, unknown>).webkitAudioContext;

function installFakeAudioContext() {
  const instances: FakeAudioContext[] = [];
  class MockAudioContext extends FakeAudioContext {
    constructor() {
      super();
      instances.push(this);
    }
  }
  (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;
  (globalThis as Record<string, unknown>).webkitAudioContext = undefined;
  return {
    instances,
    latest: () => {
      const ctx = instances.at(-1);
      if (!ctx) throw new Error("AudioContext 尚未创建");
      return ctx;
    },
  };
}

afterEach(() => {
  (globalThis as Record<string, unknown>).AudioContext = originalAudioContext;
  (globalThis as Record<string, unknown>).webkitAudioContext = originalWebkitAudioContext;
});

const pickupEvent = (kind: "xp" | "gold" = "xp"): GameEvent => ({
  type: "pickup_collected",
  kind,
  value: kind === "xp" ? 2 : 3,
  x: 100,
  y: 100,
});

const fireEvent = (weaponId: WeaponId = "whale_gun", tier: 1 | 2 | 3 | 4 = 1): GameEvent => ({
  type: "weapon_fired",
  weaponId,
  tier,
  slot: 0,
  x: 600,
  y: 380,
  targetX: 700,
  targetY: 380,
});

describe("SoundPlayer（完整 5 波合成音效）", () => {
  test("未解锁时 handle 与 playCue 不报错、不创建 AudioContext 也不发声", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();

    expect(() => {
      player.handle([
        fireEvent(),
        { type: "enemy_hit", tier: 1, id: 1, enemyId: "popup_bug", x: 10, y: 10, damage: 18, crit: false, weaponId: "whale_gun" },
        pickupEvent(),
      ]);
      player.playCue("click");
      player.playCue("denied");
    }).not.toThrow();

    expect(mock.instances.length).toBe(0);
    player.destroy();
  });

  test("unlock 创建带限幅器的音频链路并恢复 suspended 状态，重复调用不重复创建", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();

    player.unlock();
    player.unlock();

    expect(mock.instances.length).toBe(1);
    const ctx = mock.latest();
    expect(ctx.state).toBe("running");
    expect(ctx.resumeCalls).toBe(1);
    expect(ctx.compressors.length).toBeGreaterThanOrEqual(1);
    expect(ctx.hasPathToDestination(ctx.compressors[0]!)).toBe(true);

    player.destroy();
  });

  test("unlock 在 Safari interrupted 状态也会调用 resume 恢复，running 与 closed 不重复恢复", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();

    player.unlock();
    const ctx = mock.latest();
    expect(ctx.state).toBe("running");
    expect(ctx.resumeCalls).toBe(1);

    // 模拟 Safari 被来电/系统打断进入 interrupted
    ctx.state = "interrupted";
    player.unlock();
    expect(ctx.resumeCalls).toBe(2);
    expect(ctx.state).toBe("running");

    // 已在 running 状态时不重复调用 resume
    player.unlock();
    expect(ctx.resumeCalls).toBe(2);

    // 外部已关闭时也不调用 resume
    ctx.state = "closed";
    player.unlock();
    expect(ctx.resumeCalls).toBe(2);

    player.destroy();
  });

  test("静音后立即生效不发声，且重开（run_started）后保持静音", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    player.setMuted(true);
    // 总线增益应立刻置 0
    const masterGain = ctx.gains.find((g) => g.outputs.has(ctx.destination));
    expect(masterGain).toBeDefined();
    expect(masterGain!.gain.value).toBe(0);

    player.handle([
      fireEvent(),
      pickupEvent(),
      { type: "player_hit", damage: 8, hp: 72, x: 100, y: 100 },
    ]);
    player.playCue("click");
    player.playCue("denied");
    expect(ctx.oscillators.length).toBe(0);

    // 模拟重开一局，静音状态必须保持
    player.handle([{ type: "run_started", runId: 2 }]);
    player.handle([fireEvent(), pickupEvent()]);
    expect(ctx.oscillators.length).toBe(0);

    // 解除静音后恢复发声
    player.setMuted(false);
    expect(masterGain!.gain.value).toBeGreaterThan(0);
    player.handle([fireEvent()]);
    expect(ctx.oscillators.length).toBeGreaterThan(0);

    player.destroy();
  });

  test("解锁前就设置静音，解锁后仍保持静音不发声", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();

    player.setMuted(true);
    player.unlock();
    const ctx = mock.latest();

    player.handle([fireEvent(), pickupEvent()]);
    player.playCue("click");
    expect(ctx.oscillators.length).toBe(0);

    player.destroy();
  });

  test("连续吃豆 200ms 内音高逐级升高、第 12 阶封顶，间隔超过 200ms 后回到第一阶", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    const freqs: number[] = [];
    for (let i = 0; i < 15; i++) {
      ctx.currentTime = i * 0.08; // 80ms 间隔，属于 200ms 内连吃
      const before = ctx.oscillators.length;
      player.handle([pickupEvent("xp")]);
      const created = ctx.oscillators.slice(before);
      expect(created.length).toBeGreaterThan(0);
      freqs.push(created[0]!.initialFrequency());
    }

    // 前 12 阶严格逐级升高
    for (let i = 1; i < 12; i++) {
      expect(freqs[i]!).toBeGreaterThan(freqs[i - 1]!);
    }
    // 第 12 阶封顶，第 13~15 次音高与第 12 阶一致
    expect(freqs[12]).toBe(freqs[11]);
    expect(freqs[13]).toBe(freqs[11]);
    expect(freqs[14]).toBe(freqs[11]);

    // 间隔超过 200ms（250ms 后）回到第一阶
    ctx.currentTime += 0.25;
    const beforeReset = ctx.oscillators.length;
    player.handle([pickupEvent("xp")]);
    const resetFreq = ctx.oscillators[beforeReset]!.initialFrequency();
    expect(resetFreq).toBe(freqs[0]);

    // 连吃几颗后再触发 run_started，即使间隔不足 200ms 也应回到第一阶
    ctx.currentTime += 0.08;
    player.handle([pickupEvent("xp")]);
    ctx.currentTime += 0.08;
    player.handle([{ type: "run_started", runId: 2 }]);
    const beforeNewRun = ctx.oscillators.length;
    player.handle([pickupEvent("xp")]);
    expect(ctx.oscillators[beforeNewRun]!.initialFrequency()).toBe(freqs[0]);

    player.destroy();
  });

  test("模拟 60fps 波末吸豆（0.9 秒 60 颗豆）：能一路爬满 12 阶且并发发声受控不爆音", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    const freqs: number[] = [];
    for (let tick = 0; tick < 54; tick++) {
      ctx.currentTime = tick / 60;
      const before = ctx.oscillators.length;
      // 前 53 帧每帧 1 颗，最后一帧集中入账 7 颗
      const batchCount = tick === 53 ? 7 : 1;
      player.handle(Array.from({ length: batchCount }, (_, i) => pickupEvent(i % 2 ? "gold" : "xp")));
      for (const osc of ctx.oscillators.slice(before)) {
        freqs.push(osc.initialFrequency());
      }
    }

    // 应形成多段连续升调并封顶，且同时活跃振荡器远小于 60
    expect(freqs.length).toBeGreaterThanOrEqual(14);
    expect(freqs.at(-1)!).toBeGreaterThan(freqs[0]!);
    expect(freqs.at(-1)!).toBe(freqs[11]);
    expect(ctx.maxConcurrentOscillators()).toBeLessThanOrEqual(8);

    player.destroy();
  });

  test("满槽直购（同批 card_bought + weapon_merged）优先合并和弦且不叠加两套音效", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    ctx.currentTime = 1.0;
    player.handle([{ type: "weapon_merged", weaponId: "whale_gun", tier: 2, slot: 0, fromSlot: 1 }]);
    const mergeOnlyCount = ctx.oscillators.length;

    ctx.currentTime = 2.0;
    const beforeDirectMerge = ctx.oscillators.length;
    player.handle([
      { type: "card_bought", index: 0, price: 28, slot: 0 },
      { type: "weapon_merged", weaponId: "whale_gun", tier: 2, slot: 0, fromSlot: null },
    ]);
    const directMergeCount = ctx.oscillators.length - beforeDirectMerge;

    expect(directMergeCount).toBe(mergeOnlyCount);
    player.destroy();
  });

  test("一次传入 200 个 pickup_collected 时同时发声数与单批触发数不超过上限", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();
    ctx.currentTime = 1.0;

    const batch = Array.from({ length: 200 }, (_, i) => pickupEvent(i % 2 === 0 ? "xp" : "gold"));
    player.handle(batch);

    // 必须有声音，但绝不能发 200 个，同时并发也不得超过上限
    expect(ctx.oscillators.length).toBeGreaterThan(0);
    expect(ctx.oscillators.length).toBeLessThanOrEqual(8);
    expect(ctx.maxConcurrentOscillators()).toBeLessThanOrEqual(8);

    player.destroy();
  });

  test("覆盖灰盒全部必需事件与界面声，且声音节点全部接入限幅总线", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    const cases: { name: string; trigger: () => void }[] = [
      { name: "weapon_fired", trigger: () => player.handle([fireEvent("whale_gun", 2)]) },
      {
        name: "turret_fired",
        trigger: () => player.handle([{ type: "turret_fired", turretId: 10, x: 200, y: 200 }]),
      },
      {
        name: "enemy_hit normal",
        trigger: () =>
          player.handle([
            { type: "enemy_hit", tier: 1, id: 1, enemyId: "popup_bug", x: 10, y: 10, damage: 18, crit: false, weaponId: "whale_gun" },
          ]),
      },
      {
        name: "enemy_hit crit",
        trigger: () =>
          player.handle([
            { type: "enemy_hit", tier: 1, id: 2, enemyId: "popup_bug", x: 10, y: 10, damage: 31, crit: true, weaponId: "whale_gun" },
          ]),
      },
      { name: "pickup_collected", trigger: () => player.handle([pickupEvent("gold")]) },
      { name: "level_gained", trigger: () => player.handle([{ type: "level_gained", level: 2 }]) },
      {
        name: "weapon_merged",
        trigger: () =>
          player.handle([{ type: "weapon_merged", weaponId: "whale_gun", tier: 2, slot: 0, fromSlot: 1 }]),
      },
      {
        name: "card_bought",
        trigger: () => player.handle([{ type: "card_bought", index: 0, price: 28, slot: 2 }]),
      },
      { name: "shop_rerolled", trigger: () => player.handle([{ type: "shop_rerolled", price: 8 }]) },
      {
        name: "weapon_sold",
        trigger: () =>
          player.handle([{ type: "weapon_sold", weaponId: "whale_gun", tier: 1, slot: 1, price: 14 }]),
      },
      {
        name: "player_hit",
        trigger: () => player.handle([{ type: "player_hit", damage: 8, hp: 72, x: 500, y: 300 }]),
      },
      {
        name: "player_dashed",
        trigger: () => player.handle([{ type: "player_dashed", x: 500, y: 300, dirX: 1, dirY: 0 }]),
      },
      { name: "cue click", trigger: () => player.playCue("click") },
      { name: "cue denied", trigger: () => player.playCue("denied") },
    ];

    let t = 0;
    for (const c of cases) {
      t += 0.5;
      ctx.currentTime = t;
      const before = ctx.oscillators.length;
      c.trigger();
      const added = ctx.oscillators.slice(before);
      expect(added.length, `${c.name} 应发声`).toBeGreaterThan(0);
      for (const osc of added) {
        expect(osc.startedAt, `${c.name} 应调用 start`).not.toBeNull();
        expect(osc.stoppedAt, `${c.name} 应调用 stop`).not.toBeNull();
        expect(ctx.hasPathToDestination(osc), `${c.name} 应连到输出总线`).toBe(true);
      }
    }

    player.destroy();
  });

  test("同一 tick 大量开火与命中事件被合并限流，同时发声数不超过上限", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();
    ctx.currentTime = 2.0;

    const spam: GameEvent[] = [];
    for (let i = 0; i < 30; i++) {
      spam.push(fireEvent("whale_gun", 1));
      spam.push({
        type: "enemy_hit",
        tier: 1,
        id: i,
        enemyId: "popup_bug",
        x: 100,
        y: 100,
        damage: 18,
        crit: i === 0,
        weaponId: "whale_gun",
      });
    }
    player.handle(spam);

    expect(ctx.oscillators.length).toBeGreaterThan(0);
    expect(ctx.maxConcurrentOscillators()).toBeLessThanOrEqual(12);

    player.destroy();
  });

  test("杂兵预警、刷怪改点、普通杂兵击杀与非通关阶段切换静默不发声", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    player.handle([
      { type: "spawn_warned", markerId: 1, enemyId: "popup_bug", x: 100, y: 100 },
      { type: "spawn_warned", markerId: 2, enemyId: "ad_turret", x: 200, y: 100 },
      { type: "spawn_warned", markerId: 3, enemyId: "fat_slime", x: 300, y: 100 },
      { type: "spawn_relocated", markerId: 1, x: 400, y: 400 },
      { type: "enemy_killed", id: 10, enemyId: "popup_bug", x: 100, y: 100 },
      { type: "enemy_killed", id: 11, enemyId: "fat_slime", x: 100, y: 100 },
      { type: "phase_changed", from: "playing", to: "paused" },
      { type: "phase_changed", from: "wave_sweep", to: "shop" },
    ]);

    expect(ctx.oscillators.length).toBe(0);
    player.destroy();
  });

  test("完整 5 波全部新增音效均可触发，且不同武器与不同 Boss 参数互不相同", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    let t = 0;
    const capture = (events: GameEvent[]) => {
      t += 1.0;
      ctx.currentTime = t;
      const before = ctx.oscillators.length;
      player.handle(events);
      const added = ctx.oscillators.slice(before);
      expect(added.length).toBeGreaterThan(0);
      for (const osc of added) {
        expect(osc.startedAt).not.toBeNull();
        expect(osc.stoppedAt).not.toBeNull();
        expect(ctx.hasPathToDestination(osc)).toBe(true);
      }
      return added;
    };

    const sig = (oscs: FakeOscillatorNode[]) =>
      oscs.map((o) => `${o.type}:${Math.round(o.initialFrequency())}`).join(",");

    // 四种武器开火彼此区分
    const weaponSigs = new Set([
      sig(capture([fireEvent("whale_gun", 1)])),
      sig(capture([fireEvent("think_ray", 1)])),
      sig(capture([fireEvent("boom_whale", 1)])),
      sig(capture([fireEvent("mini_turret", 1)])),
    ]);
    expect(weaponSigs.size).toBe(4);

    // 炮台开火（轻，且 10 座同批齐射只响 1 声）
    const turretOscs = capture(
      Array.from({ length: 10 }, (_, i) => ({ type: "turret_fired" as const, turretId: i + 1, x: 100, y: 100 })),
    );
    expect(turretOscs.length).toBe(1);
    const turretGain = [...turretOscs[0]!.outputs][0] as FakeGainNode;
    const turretPeakVol = turretGain.gain.calls.find((c) => c.op === "linear")?.value ?? 1;
    expect(turretPeakVol).toBeLessThanOrEqual(0.05);

    // 红阶爆破（低而短，音量低于受伤声）
    const explosionOscs = capture([{ type: "explosion", x: 500, y: 300, radius: 70 }]);
    const hitOscs = capture([{ type: "player_hit", damage: 12, hp: 60, x: 500, y: 300 }]);
    const expGain = [...explosionOscs[0]!.outputs][0] as FakeGainNode;
    const hitGain = [...hitOscs[0]!.outputs][0] as FakeGainNode;
    const expVol = expGain.gain.calls.find((c) => c.op === "linear")?.value ?? 1;
    const hitVol = hitGain.gain.calls.find((c) => c.op === "linear")?.value ?? 0;
    expect(expVol).toBeLessThan(hitVol);

    // 敌人发射：广告炮台与双子互不相同，且与玩家武器不同
    const adFireSig = sig(capture([{ type: "enemy_fired", id: 20, enemyId: "ad_turret", x: 200, y: 200 }]));
    const twinFireSig = sig(capture([{ type: "enemy_fired", id: 21, enemyId: "gemini_twin", x: 300, y: 300 }]));
    expect(adFireSig).not.toBe(twinFireSig);
    expect(weaponSigs.has(adFireSig)).toBe(false);
    expect(weaponSigs.has(twinFireSig)).toBe(false);

    // Boss 出场：Grok 与双子不同
    const grokSpawnSig = sig(capture([{ type: "spawn_warned", markerId: 30, enemyId: "grok_elite", x: 300, y: 300 }]));
    const twinSpawnSig = sig(capture([{ type: "spawn_warned", markerId: 31, enemyId: "gemini_twin", x: 300, y: 300 }]));
    expect(grokSpawnSig).not.toBe(twinSpawnSig);

    // Boss 预警：Grok 红线与双子换位不同
    const grokWarnSig = sig(capture([{ type: "dash_warned", telegraphId: 40, ownerId: 50, enemyId: "grok_elite" }]));
    const twinWarnSig = sig(capture([{ type: "dash_warned", telegraphId: 41, ownerId: 51, enemyId: "gemini_twin" }]));
    expect(grokWarnSig).not.toBe(twinWarnSig);

    // Boss 冲锋 / 换位突进：Grok 与双子不同
    const grokDashSig = sig(capture([{ type: "boss_dashed", id: 50, enemyId: "grok_elite" }]));
    const twinDashSig = sig(capture([{ type: "boss_dashed", id: 51, enemyId: "gemini_twin" }]));
    expect(grokDashSig).not.toBe(twinDashSig);

    // Boss 击杀：Grok 与双子不同，且双子分两次击杀每只各响一次
    const grokKillSig = sig(capture([{ type: "enemy_killed", id: 50, enemyId: "grok_elite", x: 300, y: 300 }]));
    const twinKill1 = capture([{ type: "enemy_killed", id: 51, enemyId: "gemini_twin", x: 300, y: 300 }]);
    const twinKill2 = capture([{ type: "enemy_killed", id: 52, enemyId: "gemini_twin", x: 400, y: 300 }]);
    expect(grokKillSig).not.toBe(sig(twinKill1));
    expect(twinKill2.length).toBe(twinKill1.length);

    // 升级选中与通关胜利
    capture([
      {
        type: "upgrade_chosen",
        option: { stat: "attackSpeedPct", tier: 2, value: 15 },
      },
    ]);
    capture([{ type: "phase_changed", from: "wave_sweep", to: "victory" }]);

    player.destroy();
  });

  test("双子同批两条 spawn_warned、两条 boss_dashed 各只响一次", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    ctx.currentTime = 1.0;
    const beforeSingleSpawn = ctx.oscillators.length;
    player.handle([{ type: "spawn_warned", markerId: 1, enemyId: "gemini_twin", x: 200, y: 200 }]);
    const singleSpawnCount = ctx.oscillators.length - beforeSingleSpawn;
    expect(singleSpawnCount).toBeGreaterThan(0);

    ctx.currentTime = 2.0;
    const beforeDoubleSpawn = ctx.oscillators.length;
    player.handle([
      { type: "spawn_warned", markerId: 2, enemyId: "gemini_twin", x: 200, y: 200 },
      { type: "spawn_warned", markerId: 3, enemyId: "gemini_twin", x: 900, y: 500 },
    ]);
    expect(ctx.oscillators.length - beforeDoubleSpawn).toBe(singleSpawnCount);

    ctx.currentTime = 3.0;
    const beforeSingleDash = ctx.oscillators.length;
    player.handle([{ type: "boss_dashed", id: 10, enemyId: "gemini_twin" }]);
    const singleDashCount = ctx.oscillators.length - beforeSingleDash;
    expect(singleDashCount).toBeGreaterThan(0);

    ctx.currentTime = 4.0;
    const beforeDoubleDash = ctx.oscillators.length;
    player.handle([
      { type: "boss_dashed", id: 10, enemyId: "gemini_twin" },
      { type: "boss_dashed", id: 11, enemyId: "gemini_twin" },
    ]);
    expect(ctx.oscillators.length - beforeDoubleDash).toBe(singleDashCount);

    player.destroy();
  });

  test("双子同批同时死亡时每只各响一次击杀声且错开起音不叠成一声", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    ctx.currentTime = 1.0;
    const beforeSingle = ctx.oscillators.length;
    player.handle([{ type: "enemy_killed", id: 51, enemyId: "gemini_twin", x: 300, y: 300 }]);
    const singleOscs = ctx.oscillators.slice(beforeSingle);
    expect(singleOscs.length).toBeGreaterThan(0);

    ctx.currentTime = 3.0;
    const beforeDouble = ctx.oscillators.length;
    player.handle([
      { type: "enemy_killed", id: 61, enemyId: "gemini_twin", x: 300, y: 300 },
      { type: "enemy_killed", id: 62, enemyId: "gemini_twin", x: 700, y: 400 },
    ]);
    const doubleOscs = ctx.oscillators.slice(beforeDouble);
    expect(doubleOscs.length).toBe(singleOscs.length * 2);

    const firstStart = doubleOscs[0]!.startedAt!;
    const secondStart = doubleOscs[singleOscs.length]!.startedAt!;
    expect(secondStart).toBeGreaterThan(firstStart);

    player.destroy();
  });

  test("同批事件预警在前、清波在后时不再响预警声，且保留同批击杀 Boss 触发过波的击杀声", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    // 仅 wave_cleared 作为基线
    ctx.currentTime = 1.0;
    const beforeBaseline = ctx.oscillators.length;
    player.handle([{ type: "wave_cleared", wave: 4, reason: "timeout" }]);
    const baselineOscs = ctx.oscillators.slice(beforeBaseline);
    const baselineSig = baselineOscs.map((o) => `${o.type}:${Math.round(o.initialFrequency())}`);

    // 同批预警在前、清波在后：Grok 红线预警/出场预警/冲锋都不应再响
    ctx.currentTime = 3.0;
    const beforeMixed = ctx.oscillators.length;
    player.handle([
      { type: "spawn_warned", markerId: 1, enemyId: "grok_elite", x: 300, y: 300 },
      { type: "dash_warned", telegraphId: 2, ownerId: 10, enemyId: "grok_elite" },
      { type: "boss_dashed", id: 10, enemyId: "grok_elite" },
      { type: "wave_cleared", wave: 4, reason: "timeout" },
      { type: "phase_changed", from: "playing", to: "wave_sweep" },
    ]);
    const mixedOscs = ctx.oscillators.slice(beforeMixed);
    expect(mixedOscs.map((o) => `${o.type}:${Math.round(o.initialFrequency())}`)).toEqual(baselineSig);

    // 同批预警 + 击杀双子触发 bosses_dead 清波：忽略预警，但保留双子击杀声
    ctx.currentTime = 5.0;
    const beforeBossClear = ctx.oscillators.length;
    player.handle([
      { type: "dash_warned", telegraphId: 3, ownerId: 20, enemyId: "gemini_twin" },
      { type: "enemy_killed", id: 20, enemyId: "gemini_twin", x: 400, y: 300 },
      { type: "wave_cleared", wave: 5, reason: "bosses_dead" },
      { type: "phase_changed", from: "playing", to: "wave_sweep" },
    ]);
    const bossClearOscs = ctx.oscillators.slice(beforeBossClear);
    const bossClearSigs = bossClearOscs.map((o) => `${o.type}:${Math.round(o.initialFrequency())}`);
    // 不含双子换位预警首音 square:880，但含双子击杀首音 triangle:440
    expect(bossClearSigs).not.toContain("square:880");
    expect(bossClearSigs).toContain("triangle:440");

    player.destroy();
  });

  test("先塞满普通声音与高额声部，再来 dash_warned 时最高优先级警报仍会响", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    ctx.currentTime = 1.0;
    // 用大量开火、命中、吃豆、爆破和升级和弦彻底塞满全部声部槽位
    player.handle([
      fireEvent("whale_gun", 4),
      fireEvent("think_ray", 4),
      { type: "enemy_hit", tier: 1, id: 1, enemyId: "popup_bug", x: 100, y: 100, damage: 100, crit: true, weaponId: "think_ray" },
      { type: "explosion", x: 100, y: 100, radius: 70 },
      pickupEvent("xp"),
      pickupEvent("gold"),
      pickupEvent("xp"),
      pickupEvent("gold"),
      { type: "level_gained", level: 2 },
      { type: "weapon_merged", weaponId: "whale_gun", tier: 4, slot: 0, fromSlot: 1 },
    ]);

    const beforeGrokWarn = ctx.oscillators.length;
    player.handle([{ type: "dash_warned", telegraphId: 1, ownerId: 2, enemyId: "grok_elite" }]);
    const grokAdded = ctx.oscillators.slice(beforeGrokWarn);
    expect(grokAdded.length).toBe(2);
    for (const osc of grokAdded) expect(ctx.hasPathToDestination(osc)).toBe(true);

    const beforeTwinWarn = ctx.oscillators.length;
    player.handle([{ type: "dash_warned", telegraphId: 2, ownerId: 3, enemyId: "gemini_twin" }]);
    const twinAdded = ctx.oscillators.slice(beforeTwinWarn);
    expect(twinAdded.length).toBeGreaterThanOrEqual(2);
    for (const osc of twinAdded) expect(ctx.hasPathToDestination(osc)).toBe(true);

    player.destroy();
  });

  test("重开与切波后上一局/上一波的警报、Boss 出场与击杀声不残留，静音时全部新增事件不发声", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    // 1. 重开清理警报、Boss 出场与 Boss 击杀延迟声部
    ctx.currentTime = 1.0;
    player.handle([
      { type: "dash_warned", telegraphId: 1, ownerId: 2, enemyId: "grok_elite" },
      { type: "spawn_warned", markerId: 3, enemyId: "grok_elite", x: 300, y: 300 },
      { type: "enemy_killed", id: 2, enemyId: "grok_elite", x: 300, y: 300 },
    ]);
    const delayedBeforeRestart = ctx.oscillators.filter((o) => (o.startedAt ?? 0) > 1.04);
    expect(delayedBeforeRestart.length).toBeGreaterThan(0);

    ctx.currentTime = 1.04;
    player.handle([{ type: "run_started", runId: 2 }]);
    for (const osc of delayedBeforeRestart) {
      expect(ctx.hasPathToDestination(osc)).toBe(false);
    }

    // 2. 切波（wave_cleared / wave_started）清理上一波尚未开始的警报延迟音
    ctx.currentTime = 3.0;
    const beforeWaveWarn = ctx.oscillators.length;
    player.handle([{ type: "dash_warned", telegraphId: 10, ownerId: 20, enemyId: "grok_elite" }]);
    const warnOscs = ctx.oscillators.slice(beforeWaveWarn);
    const secondBeep = warnOscs.find((o) => (o.startedAt ?? 0) > 3.05);
    expect(secondBeep).toBeDefined();

    ctx.currentTime = 3.05;
    player.handle([{ type: "wave_cleared", wave: 4, reason: "timeout" }]);
    expect(ctx.hasPathToDestination(secondBeep!)).toBe(false);

    // 3. 静音后全部新增 5 波事件均不发声
    player.setMuted(true);
    const beforeMuted = ctx.oscillators.length;
    ctx.currentTime = 5.0;
    player.handle([
      fireEvent("think_ray", 4),
      fireEvent("boom_whale", 4),
      fireEvent("mini_turret", 4),
      { type: "turret_fired", turretId: 1, x: 100, y: 100 },
      { type: "explosion", x: 200, y: 200, radius: 70 },
      { type: "enemy_fired", id: 1, enemyId: "gemini_twin", x: 200, y: 200 },
      { type: "spawn_warned", markerId: 1, enemyId: "gemini_twin", x: 200, y: 200 },
      { type: "dash_warned", telegraphId: 1, ownerId: 2, enemyId: "grok_elite" },
      { type: "boss_dashed", id: 2, enemyId: "grok_elite" },
      { type: "enemy_killed", id: 2, enemyId: "grok_elite", x: 200, y: 200 },
      { type: "upgrade_chosen", option: { stat: "maxHp", tier: 1, value: 12 } },
      { type: "phase_changed", from: "wave_sweep", to: "victory" },
    ]);
    expect(ctx.oscillators.length).toBe(beforeMuted);

    player.destroy();
  });

  test("阵亡后 100ms 快速重开：旧阵亡声立即断开/快速淡出，保留本次按钮声且不占新局槽位", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    ctx.currentTime = 1.0;
    player.handle([{ type: "player_died", x: 600, y: 380 }]);
    expect(ctx.oscillators.length).toBe(2);
    const [diedOsc1, diedOsc2] = ctx.oscillators;
    expect(diedOsc1!.startedAt).toBeCloseTo(1.0);
    expect(diedOsc2!.startedAt).toBeCloseTo(1.12);

    // 100ms 后玩家点击「再来一局」：先发按钮点击声，紧接着新局 run_started
    ctx.currentTime = 1.1;
    player.playCue("click");
    const clickOsc = ctx.oscillators.at(-1)!;
    expect(ctx.hasPathToDestination(clickOsc)).toBe(true);

    player.handle([
      { type: "run_started", runId: 2 },
      { type: "phase_changed", from: "gameover", to: "playing" },
      { type: "wave_started", wave: 1 },
    ]);

    // 尚未开始的阵亡第二音必须立刻从音频图断开，绝不会在 120ms 后继续响
    expect(ctx.hasPathToDestination(diedOsc2!)).toBe(false);

    // 正在响的阵亡第一音必须在重开后 20ms 内快速淡出归零
    const died1Gain = [...diedOsc1!.outputs][0] as FakeGainNode;
    const fadeCall = died1Gain.gain.calls.find(
      (c) => c.op === "linear" && (c.value ?? 1) <= 0.0001 && c.time >= 1.1 && c.time <= 1.12,
    );
    expect(fadeCall).toBeDefined();

    // 本次按钮点击声必须完整保留（仍连到 destination 且未被淡出取消）
    expect(ctx.hasPathToDestination(clickOsc)).toBe(true);
    const clickGain = [...clickOsc.outputs][0] as FakeGainNode;
    const clickCanceled = clickGain.gain.calls.some((c) => c.op === "cancel");
    expect(clickCanceled).toBe(false);

    // 重开后新局立刻开火能正常发声且连到新总线
    const beforeNewFire = ctx.oscillators.length;
    player.handle([fireEvent("whale_gun", 1)]);
    const newFireOsc = ctx.oscillators[beforeNewFire];
    expect(newFireOsc).toBeDefined();
    expect(ctx.hasPathToDestination(newFireOsc!)).toBe(true);

    player.destroy();
  });

  test("同批事件包含 run_started 时，只消费最后一次 run_started 之后的事件", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();
    ctx.currentTime = 2.0;

    player.handle([
      { type: "player_hit", damage: 8, hp: 0, x: 600, y: 380 },
      { type: "player_died", x: 600, y: 380 },
      { type: "phase_changed", from: "playing", to: "gameover" },
      { type: "run_started", runId: 2 },
      { type: "phase_changed", from: "gameover", to: "playing" },
      { type: "wave_started", wave: 1 },
    ]);
    expect(ctx.oscillators.length).toBe(0);

    // 若 run_started 之后带有新局事件，新局事件应正常发声
    player.handle([
      { type: "player_died", x: 600, y: 380 },
      { type: "run_started", runId: 3 },
      fireEvent("whale_gun", 1),
    ]);
    expect(ctx.oscillators.length).toBe(1);
    expect(ctx.oscillators[0]!.initialFrequency()).toBe(360);

    player.destroy();
  });

  test("重开立即释放上一局占用的并发声部槽位，不阻塞新局首声", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();
    ctx.currentTime = 3.0;

    // 占满普通声部槽位
    player.handle([
      fireEvent("whale_gun", 1),
      fireEvent("whale_gun", 1),
      pickupEvent("xp"),
      pickupEvent("xp"),
      pickupEvent("xp"),
      pickupEvent("xp"),
      { type: "enemy_hit", tier: 1, id: 1, enemyId: "popup_bug", x: 10, y: 10, damage: 31, crit: true, weaponId: "whale_gun" },
    ]);

    // 立刻重开并在同一时间点发出新局开火声，不能因为旧局声部占用槽位而被吞掉
    player.handle([{ type: "run_started", runId: 2 }]);
    const before = ctx.oscillators.length;
    player.handle([fireEvent("whale_gun", 1)]);
    expect(ctx.oscillators.length).toBe(before + 1);

    player.destroy();
  });

  test("destroy 关闭 AudioContext 后不再发声也不报错；无 Web Audio 环境安全降级", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    player.destroy();
    expect(ctx.closeCalls).toBe(1);

    expect(() => {
      player.unlock();
      player.setMuted(false);
      player.handle([fireEvent(), pickupEvent()]);
      player.playCue("click");
      player.destroy();
    }).not.toThrow();
    expect(ctx.oscillators.length).toBe(0);

    // 无 AudioContext 环境
    (globalThis as Record<string, unknown>).AudioContext = undefined;
    (globalThis as Record<string, unknown>).webkitAudioContext = undefined;
    const headless = createSoundPlayer();
    expect(() => {
      headless.unlock();
      headless.setMuted(true);
      headless.handle([fireEvent()]);
      headless.playCue("denied");
      headless.destroy();
    }).not.toThrow();
  });
});
