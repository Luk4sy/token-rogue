import { afterEach, describe, expect, test } from "vitest";
import type { GameEvent, SlotIndex, Tier, VolleyShot, WeaponId, WeaponVolley } from "../contract/types";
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

  test("杂兵预警、刷怪改点与非通关阶段切换静默不发声；普通杂兵击杀轻短且强节流", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    player.handle([
      { type: "spawn_warned", markerId: 1, enemyId: "popup_bug", x: 100, y: 100 },
      { type: "spawn_warned", markerId: 2, enemyId: "ad_turret", x: 200, y: 100 },
      { type: "spawn_warned", markerId: 3, enemyId: "fat_slime", x: 300, y: 100 },
      { type: "spawn_relocated", markerId: 1, x: 400, y: 400 },
      { type: "phase_changed", from: "playing", to: "paused" },
      { type: "phase_changed", from: "wave_sweep", to: "shop" },
    ]);
    expect(ctx.oscillators.length).toBe(0);

    // 三种普通杂兵击杀各有轻短区分声，同批死 10 只也只响 1 声且音量极轻
    const mobFreqs: number[] = [];
    for (const [idx, mob] of (["popup_bug", "ad_turret", "fat_slime"] as const).entries()) {
      ctx.currentTime = 1.0 + idx * 0.5;
      const before = ctx.oscillators.length;
      player.handle(
        Array.from({ length: 10 }, (_, k) => ({
          type: "enemy_killed" as const,
          id: idx * 20 + k + 1,
          enemyId: mob,
          x: 200,
          y: 200,
        })),
      );
      const added = ctx.oscillators.slice(before);
      expect(added.length).toBe(1);
      const gain = [...added[0]!.outputs][0] as FakeGainNode;
      const peak = gain.gain.calls.find((c) => c.op === "linear")?.value ?? 1;
      expect(peak).toBeLessThanOrEqual(0.06);
      mobFreqs.push(Math.round(added[0]!.initialFrequency()));
    }
    expect(new Set(mobFreqs).size).toBe(3);

    // 95ms 节流期内连杀不重复堆叠
    ctx.currentTime = 3.0;
    const beforeBurst = ctx.oscillators.length;
    player.handle([{ type: "enemy_killed", id: 201, enemyId: "popup_bug", x: 100, y: 100 }]);
    ctx.currentTime = 3.04;
    player.handle([{ type: "enemy_killed", id: 202, enemyId: "popup_bug", x: 100, y: 100 }]);
    expect(ctx.oscillators.length - beforeBurst).toBe(1);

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
    // 对齐 Reactions.fall：50ms 换正面 + 150ms 跌落 = 200ms 坐地落点
    expect(diedOsc2!.startedAt).toBeCloseTo(1.2);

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

  test("暂停时干净收尾：断开未开始延迟战斗/警报声并快速淡出正在播放的声部，保留按钮声", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    ctx.currentTime = 1.0;
    player.handle([{ type: "dash_warned", telegraphId: 1, ownerId: 2, enemyId: "grok_elite" }]);
    const [beep1, beep2] = ctx.oscillators;
    expect(beep2!.startedAt!).toBeGreaterThan(1.1);

    ctx.currentTime = 1.04;
    player.playCue("click");
    const clickOsc = ctx.oscillators.at(-1)!;
    player.handle([{ type: "phase_changed", from: "playing", to: "paused" }]);

    // 尚未开始的警报第二声立即断开，正在响的第一声 15ms 淡出，暂停按钮点击声保留
    expect(ctx.hasPathToDestination(beep2!)).toBe(false);
    const beep1Gain = [...beep1!.outputs][0] as FakeGainNode;
    expect(beep1Gain.gain.calls.some((c) => c.op === "linear" && (c.value ?? 1) <= 0.0001 && c.time <= 1.06)).toBe(true);
    expect(ctx.hasPathToDestination(clickOsc)).toBe(true);

    // 同批预警在前、暂停在后时不再拉响预警
    ctx.currentTime = 2.0;
    const beforeSameTick = ctx.oscillators.length;
    player.handle([
      { type: "dash_warned", telegraphId: 2, ownerId: 3, enemyId: "gemini_twin" },
      { type: "phase_changed", from: "playing", to: "paused" },
    ]);
    expect(ctx.oscillators.length).toBe(beforeSameTick);

    player.destroy();
  });

  test("第 9 批节奏对齐：冲刺、受击、升级庆祝、阵亡与红阶水炮大鲸影（4s 冷却）贴合画面时长", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    const spanOf = (events: GameEvent[], at: number) => {
      ctx.currentTime = at;
      const before = ctx.oscillators.length;
      player.handle(events);
      const oscs = ctx.oscillators.slice(before);
      expect(oscs.length).toBeGreaterThan(0);
      const end = Math.max(...oscs.map((o) => o.stoppedAt!)) - at;
      return { oscs, end };
    };

    // 冲刺：对齐 180ms 趴滑（总长 150~200ms）
    const dash = spanOf([{ type: "player_dashed", x: 100, y: 100, dirX: 1, dirY: 0 }], 1.0);
    expect(dash.end).toBeGreaterThanOrEqual(0.15);
    expect(dash.end).toBeLessThanOrEqual(0.2);

    // 受击：对齐 260ms 后仰 + 35ms 水花溅散（总长 180~260ms）
    const hit = spanOf([{ type: "player_hit", damage: 10, hp: 70, x: 100, y: 100 }], 2.0);
    expect(hit.oscs.length).toBeGreaterThanOrEqual(3);
    expect(hit.end).toBeGreaterThanOrEqual(0.18);
    expect(hit.end).toBeLessThanOrEqual(0.26);

    // 升级庆祝：对齐 CHEER 480ms（50ms 起跳换正面，末音收在 430~495ms）
    const levelUp = spanOf([{ type: "level_gained", level: 2 }], 3.0);
    expect(levelUp.end).toBeGreaterThanOrEqual(0.43);
    expect(levelUp.end).toBeLessThanOrEqual(0.495);

    // 阵亡：对齐 450ms 倒下定格（早于 600ms 结算页）
    const died = spanOf([{ type: "player_died", x: 100, y: 100 }], 5.0);
    expect(died.end).toBeGreaterThanOrEqual(0.41);
    expect(died.end).toBeLessThanOrEqual(0.48);

    // 红阶水炮大鲸影（Spirit 4000ms 整场共享冷却，Boss 预警时不触发）
    const redFirst = spanOf([fireEvent("whale_gun", 4)], 10.0);
    expect(redFirst.oscs.length).toBe(2);
    const redCooldown = spanOf([fireEvent("whale_gun", 4)], 11.5);
    expect(redCooldown.oscs.length).toBe(1);
    const redReady = spanOf([fireEvent("whale_gun", 4)], 14.2);
    expect(redReady.oscs.length).toBe(2);

    // Boss 预警期间红阶水炮不叠鲸影（对齐 Spirit warned 抑制）
    ctx.currentTime = 20.0;
    player.handle([{ type: "dash_warned", telegraphId: 1, ownerId: 2, enemyId: "grok_elite" }]);
    const redDuringWarn = spanOf([fireEvent("whale_gun", 4)], 20.2);
    expect(redDuringWarn.oscs.length).toBe(1);

    player.destroy();
  });

  test("Boss 击杀与沉水节奏：Grok 500ms 化泡沉水；双子 200ms 沉水且终杀音量高于首杀六成规模", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    // Grok 击杀：MELT_AT = 500ms 处有化泡沉水声，总长收在 DEATH_MS = 830ms 内
    ctx.currentTime = 1.0;
    const beforeGrok = ctx.oscillators.length;
    player.handle([{ type: "enemy_killed", id: 10, enemyId: "grok_elite", x: 300, y: 300 }]);
    const grokOscs = ctx.oscillators.slice(beforeGrok);
    const grokMelt = grokOscs.find((o) => (o.startedAt! - 1.0) >= 0.48 && (o.startedAt! - 1.0) <= 0.52);
    expect(grokMelt).toBeDefined();
    expect(Math.max(...grokOscs.map((o) => o.stoppedAt!)) - 1.0).toBeLessThanOrEqual(0.83);

    // 双子首杀（六成规模）与终杀（整套），都在 SINK_AT = 200ms 处有沉水白沫声
    ctx.currentTime = 4.0;
    const beforeTwin1 = ctx.oscillators.length;
    player.handle([{ type: "enemy_killed", id: 21, enemyId: "gemini_twin", x: 300, y: 300 }]);
    const twin1Oscs = ctx.oscillators.slice(beforeTwin1);
    expect(twin1Oscs.some((o) => (o.startedAt! - 4.0) >= 0.18 && (o.startedAt! - 4.0) <= 0.22)).toBe(true);

    ctx.currentTime = 6.0;
    const beforeTwin2 = ctx.oscillators.length;
    player.handle([{ type: "enemy_killed", id: 22, enemyId: "gemini_twin", x: 500, y: 300 }]);
    const twin2Oscs = ctx.oscillators.slice(beforeTwin2);
    expect(twin2Oscs.some((o) => (o.startedAt! - 6.0) >= 0.18 && (o.startedAt! - 6.0) <= 0.22)).toBe(true);

    const maxVol = (oscs: FakeOscillatorNode[]) =>
      Math.max(
        ...oscs.map((o) => {
          const g = [...o.outputs][0] as FakeGainNode;
          return g.gain.calls.find((c) => c.op === "linear")?.value ?? 0;
        }),
      );
    expect(maxVol(twin2Oscs)).toBeGreaterThan(maxVol(twin1Oscs));

    player.destroy();
  });

  test("合成红武：商店内比普武更隆重；开波合流仅在 250ms 汇合点轻点呼应，不重播整段", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    // 蓝武合成
    ctx.currentTime = 1.0;
    const beforeBlue = ctx.oscillators.length;
    player.handle([{ type: "weapon_merged", weaponId: "whale_gun", tier: 2, slot: 0, fromSlot: 1 }]);
    const blueCount = ctx.oscillators.length - beforeBlue;

    // 红武合成（更隆重，音符层更多）
    ctx.currentTime = 3.0;
    const beforeRed = ctx.oscillators.length;
    player.handle([{ type: "weapon_merged", weaponId: "whale_gun", tier: 4, slot: 0, fromSlot: 1 }]);
    const redCount = ctx.oscillators.length - beforeRed;
    expect(redCount).toBeGreaterThan(blueCount);

    // 进入下一波（wave_started）：只播极轻短汇合点睛声（<= 2 声，在 ~250ms 汇合点），不重播整段
    ctx.currentTime = 5.0;
    const beforeWave = ctx.oscillators.length;
    player.handle([
      { type: "phase_changed", from: "shop", to: "playing" },
      { type: "wave_started", wave: 3 },
    ]);
    const waveAccent = ctx.oscillators.slice(beforeWave);
    expect(waveAccent.length).toBeGreaterThan(0);
    expect(waveAccent.length).toBeLessThanOrEqual(2);
    expect(waveAccent.length).toBeLessThan(blueCount);
    expect(waveAccent[0]!.startedAt! - 5.0).toBeGreaterThanOrEqual(0.23);
    expect(waveAccent[0]!.startedAt! - 5.0).toBeLessThanOrEqual(0.28);

    // 再开下一波（无新合成）不再播汇合呼应
    ctx.currentTime = 8.0;
    const beforeNextWave = ctx.oscillators.length;
    player.handle([{ type: "wave_started", wave: 4 }]);
    expect(ctx.oscillators.length).toBe(beforeNextWave);

    // 若商店合成后直接重开（run_started），待播汇合呼应作废
    ctx.currentTime = 10.0;
    player.handle([{ type: "weapon_merged", weaponId: "think_ray", tier: 4, slot: 0, fromSlot: 1 }]);
    ctx.currentTime = 11.0;
    const beforeRestart = ctx.oscillators.length;
    player.handle([
      { type: "run_started", runId: 2 },
      { type: "phase_changed", from: "paused", to: "playing" },
      { type: "wave_started", wave: 1 },
    ]);
    expect(ctx.oscillators.length).toBe(beforeRestart);

    player.destroy();
  });

  test("离线 30 秒满屏高压（6 红武 + 10 炮台 + 爆破 + 杂兵连杀 + 双子预警）：并发不超上限且警报零丢失", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();

    expect(ctx.compressors.length).toBe(1);
    expect(ctx.compressors[0]!.threshold.value).toBeLessThanOrEqual(-10);
    expect(ctx.compressors[0]!.ratio.value).toBeGreaterThanOrEqual(14);

    let alarmsSent = 0;
    let alarmsEmitted = 0;

    for (let tick = 0; tick < 1800; tick++) {
      ctx.currentTime = tick / 60;
      const batch: GameEvent[] = [];
      if (tick % 3 === 0) {
        batch.push(
          fireEvent("whale_gun", 4),
          fireEvent("think_ray", 4),
          fireEvent("boom_whale", 4),
          { type: "turret_fired", turretId: 1, x: 100, y: 100 },
          { type: "turret_fired", turretId: 2, x: 200, y: 100 },
          { type: "enemy_hit", tier: 4, id: tick, enemyId: "popup_bug", x: 300, y: 300, damage: 120, crit: tick % 6 === 0, weaponId: "think_ray" },
        );
      }
      if (tick % 5 === 0) {
        batch.push(
          { type: "explosion", x: 300, y: 300, radius: 70 },
          { type: "enemy_killed", id: 1000 + tick, enemyId: "popup_bug", x: 300, y: 300 },
          pickupEvent(tick % 2 === 0 ? "xp" : "gold"),
        );
      }
      if (tick % 12 === 0) {
        batch.push({ type: "enemy_fired", id: 50, enemyId: "ad_turret", x: 400, y: 400 });
      }
      const isAlarmTick = tick > 0 && tick % 240 === 0;
      if (isAlarmTick) {
        alarmsSent++;
        batch.push({ type: "dash_warned", telegraphId: tick, ownerId: 99, enemyId: tick % 480 === 0 ? "grok_elite" : "gemini_twin" });
      }

      const before = ctx.oscillators.length;
      player.handle(batch);
      if (isAlarmTick) {
        const added = ctx.oscillators.slice(before);
        const hasAlarm = added.some(
          (o) => (o.type === "sawtooth" && Math.round(o.initialFrequency()) === 520) || (o.type === "square" && Math.round(o.initialFrequency()) === 880),
        );
        if (hasAlarm) alarmsEmitted++;
      }
    }

    expect(ctx.oscillators.length).toBeGreaterThan(200);
    expect(ctx.maxConcurrentOscillators()).toBeLessThanOrEqual(14);
    expect(alarmsEmitted).toBe(alarmsSent);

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

describe("v3 数据节点与 Gemini 双子（静默合成）", () => {
  const node = { nodeId: 3, x: 500, y: 420 };
  const warned: GameEvent = { type: "node_warned", ...node, radius: 115, warningSec: 1.5 };
  const spawned: GameEvent = { type: "node_spawned", ...node, radius: 115, activeSec: 22 };
  const progress = (milestone: 25 | 50 | 75): GameEvent =>
    ({ type: "node_progress", ...node, milestone, progress: milestone / 100 });
  const left: GameEvent = { type: "node_left", ...node, progress: 0.5 };
  const expired: GameEvent = { type: "node_expired", ...node };
  const captured: GameEvent = {
    type: "node_captured", ...node, radius: 115, gold: 25, xp: 6, heal: 10, overclockSec: 6,
  };
  const phase = (to: "normal" | "god" | "burnout"): GameEvent => ({
    type: "boss_phase_changed", enemyId: "gemini_twin", to,
    from: to === "god" ? "normal" : to === "burnout" ? "god" : "burnout",
    durationSec: to === "god" ? 6 : to === "burnout" ? 5.5 : 3,
    damageTakenMul: to === "god" ? 0 : to === "burnout" ? 1.5 : 1,
  });
  const target = { id: 4, enemyId: "gemini_twin", x: 200, y: 300, weaponId: "whale_gun" } as const;
  const immune: GameEvent = { type: "enemy_immune", ...target };
  const hit: GameEvent = { type: "enemy_hit", ...target, tier: 1, crit: false, damage: 18 };
  const vulnerable: GameEvent = { ...hit, vulnerable: true, damage: 27 };

  function setup() {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();
    function play(...events: GameEvent[]) {
      const before = ctx.oscillators.length;
      player.handle(events);
      return ctx.oscillators.slice(before);
    }
    const frequencies = (...events: GameEvent[]) => play(...events).map((osc) => osc.initialFrequency());
    return { player, ctx, play, frequencies };
  }

  test("定位双脉冲、三声激活、三级递升和独立占满和弦", () => {
    const { player, ctx, frequencies } = setup();
    expect(frequencies(warned)).toEqual([660, 880]);
    ctx.currentTime = 1.5;
    expect(frequencies(spawned)).toEqual([783.99, 1174.66, 1567.98]);
    for (const milestone of [25, 50, 75] as const) {
      ctx.currentTime += 1.25;
      expect(frequencies(progress(milestone))).toEqual(
        { 25: [587.33, 880], 50: [739.99, 1108.73], 75: [880, 1318.51] }[milestone],
      );
    }
    ctx.currentTime += 1.25;
    const chord = frequencies(progress(75), captured);
    expect(chord).toEqual([587.33, 739.99, 880, 1174.66]);
    expect(frequencies({ type: "level_gained", level: 2 })).not.toEqual(chord);
    player.destroy();
  });

  test("离圈限频，超时两声与同批、相邻帧受伤互斥", () => {
    const { player, ctx, play, frequencies } = setup();
    const hurt: GameEvent = { type: "player_hit", damage: 8, hp: 72, x: 100, y: 100 };
    expect(frequencies(left)).toEqual([540]);
    ctx.currentTime = 0.2;
    expect(play(left)).toHaveLength(0);
    ctx.currentTime = 0.3;
    const tail = play(expired);
    expect(tail.map((osc) => osc.initialFrequency())).toEqual([587.33, 440]);
    ctx.currentTime += 0.02;
    expect(frequencies(left, expired, hurt)).toEqual([165, 108, 340]);
    expect(ctx.hasPathToDestination(tail[1]!)).toBe(false);
    ctx.currentTime += 0.05;
    expect(play(expired, left)).toHaveLength(0);
    ctx.currentTime += 0.25;
    expect(frequencies(left)).toEqual([540]);
    player.destroy();
  });

  test("双子共享一次切态，成神三层升调、过载三层降调、常规轻复位", () => {
    const { player, play } = setup();
    const god = play(phase("god"), phase("god"));
    expect(god.map((o) => o.frequency.value)).toEqual([440, 739.99, 1479.98]);
    expect(god.every((o) => o.frequency.value > o.initialFrequency())).toBe(true);
    const burnout = play(phase("burnout"));
    expect(burnout.map((o) => o.frequency.value)).toEqual([160, 130, 783.99]);
    expect(burnout.every((o) => o.frequency.value < o.initialFrequency())).toBe(true);
    expect(play(phase("normal"))).toHaveLength(1);
    player.destroy();
  });

  test("双子格挡全局节流，密集易伤命中保留原声并只加一层破甲", () => {
    const { player, ctx, frequencies } = setup();
    expect(frequencies(immune, { ...immune, id: 5 })).toEqual([1480, 2280]);
    ctx.currentTime = 0.13;
    expect(frequencies(immune)).toEqual([]);
    ctx.currentTime = 0.15;
    expect(frequencies(immune)).toEqual([1480, 2280]);
    ctx.currentTime = 1;
    expect(frequencies(hit)).toEqual([520]);
    ctx.currentTime += 0.1;
    expect(frequencies(hit, vulnerable, vulnerable)).toEqual([520, 1760]);
    ctx.currentTime += 0.05;
    expect(frequencies(vulnerable)).toEqual([520]);
    ctx.currentTime += 0.1;
    const mixed = frequencies({ ...vulnerable, crit: true }, vulnerable);
    expect(mixed[0]).toBe(620);
    expect(mixed.filter((hz) => hz === 1760)).toHaveLength(1);
    expect(mixed).toContain(520);
    player.destroy();
  });

  test("高频事件风暴下战斗声部不超过 8，含切态和奖励不超过 14", () => {
    const { player, ctx } = setup();
    const burst = Array.from({ length: 50 }, () => [immune, vulnerable, fireEvent()]).flat();
    for (let i = 0; i < 120; i++) {
      ctx.currentTime = i / 60;
      player.handle(burst);
    }
    expect(ctx.maxConcurrentOscillators()).toBeLessThanOrEqual(8);
    ctx.currentTime = 3;
    player.handle([phase("god"), captured, ...burst]);
    expect(ctx.maxConcurrentOscillators()).toBeLessThanOrEqual(14);
    player.destroy();
  });

  test.each(["paused", "run_started"])("%s 清尾、丢弃旧批次并重置格挡、离圈和破甲计时", (kind) => {
    const { player, ctx, play, frequencies } = setup();
    const reset: GameEvent = kind === "paused"
      ? { type: "phase_changed", from: "playing", to: "paused" }
      : { type: "run_started", runId: 2 };
    const old = play(left, immune, vulnerable);
    expect(old).toHaveLength(5);
    ctx.currentTime = 0.001;
    expect(play(captured, reset)).toHaveLength(0);
    expect(ctx.hasPathToDestination(old.at(-1)!)).toBe(false);
    if (kind === "paused") play({ type: "phase_changed", from: "paused", to: "playing" });
    expect(frequencies(left, immune, vulnerable)).toEqual([540, 1480, 2280, 520, 1760]);
    player.destroy();
  });

  test("静音跨重开保持，新事件均不创建振荡器，解除后无旧事件补播", () => {
    const { player, play, frequencies } = setup();
    player.setMuted(true);
    play({ type: "run_started", runId: 2 });
    for (const event of [warned, spawned, progress(25), left, expired, captured,
      phase("god"), phase("burnout"), phase("normal"), immune, vulnerable]) {
      expect(play(event)).toHaveLength(0);
    }
    player.setMuted(false);
    expect(frequencies(immune)).toEqual([1480, 2280]);
    player.destroy();
  });
});

describe("v4 局外成长提示音（静默 Mock）", () => {
  const cues = ["meta_buy", "meta_refund", "shards_earned"] as const;

  function setup() {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    player.unlock();
    const ctx = mock.latest();
    function cue(name: Parameters<typeof player.playCue>[0]) {
      const offset = ctx.oscillators.length;
      player.playCue(name);
      return ctx.oscillators.slice(offset);
    }
    return { player, ctx, cue };
  }

  test("购买上行、洗点回落、入账加速滚动，与拒绝音分开且走 UI 总线", () => {
    const { player, ctx, cue } = setup();
    const click = cue("click")[0]!;
    const uiBus = [...[...click.outputs][0]!.outputs][0]!;
    const buy = cue("meta_buy");
    const refund = cue("meta_refund");
    const shards = cue("shards_earned");
    expect(buy.map((o) => o.initialFrequency())).toEqual([554.37, 1108.73]);
    expect(refund.map((o) => o.initialFrequency())).toEqual([987.77, 493.88]);
    expect(shards.map((o) => o.startedAt)).toEqual([0, 0.075, 0.135, 0.18, 0.215]);
    expect(shards.map((o) => o.initialFrequency())).toEqual([784, 880, 987.77, 1174.66, 1567.98]);
    for (const osc of [...buy, ...refund, ...shards]) {
      expect([...osc.outputs][0]!.outputs.has(uiBus)).toBe(true);
      expect(ctx.hasPathToDestination(osc)).toBe(true);
    }
    expect(cue("denied").map((o) => o.initialFrequency())).toEqual([210, 170]);
    player.destroy();
  });

  test("购买和洗点独立去重，连续成功操作不被整局锁住", () => {
    const { player, ctx, cue } = setup();
    for (const name of ["meta_buy", "meta_refund"] as const) {
      expect(cue(name)).toHaveLength(2);
      expect(cue(name)).toHaveLength(0);
    }
    ctx.currentTime = 0.03;
    expect(cue("meta_buy")).toHaveLength(0);
    ctx.currentTime = 0.05;
    expect(cue("meta_buy")).toHaveLength(2);
    expect(cue("meta_refund")).toHaveLength(2);
    player.destroy();
  });

  test("只由 UI 触发入账，同局跨暂停、洗点和延迟重复通知只响一次", () => {
    const { player, ctx, cue } = setup();
    player.handle([{ type: "phase_changed", from: "playing", to: "gameover" }]);
    expect(ctx.oscillators).toHaveLength(0);
    expect(cue("shards_earned")).toHaveLength(5);
    ctx.currentTime = 5;
    cue("meta_refund");
    player.handle([{ type: "phase_changed", from: "playing", to: "paused" }]);
    expect(cue("shards_earned")).toHaveLength(0);
    player.handle([{ type: "run_started", runId: 2 }]);
    expect(cue("shards_earned")).toHaveLength(5);
    player.destroy();
  });

  test("重开取消已排程的成长声，保留点击声并重置三种提示", () => {
    const { player, ctx, cue } = setup();
    const old = cues.flatMap(cue);
    const click = cue("click")[0]!;
    ctx.currentTime = 0.01;
    player.handle([{ type: "run_started", runId: 2 }]);
    expect(old).toHaveLength(9);
    expect(old.every((osc) => !ctx.hasPathToDestination(osc))).toBe(true);
    expect(ctx.hasPathToDestination(click)).toBe(true);
    expect(cues.map((name) => cue(name).length)).toEqual([2, 2, 5]);
    player.destroy();
  });

  test("未解锁、静音与销毁时无声，解除静音不补播入账尾音或重复通知", () => {
    const mock = installFakeAudioContext();
    const player = createSoundPlayer();
    for (const name of cues) player.playCue(name);
    expect(mock.instances).toHaveLength(0);
    player.unlock();
    const ctx = mock.latest();
    player.playCue("shards_earned");
    expect(ctx.oscillators).toHaveLength(5);
    ctx.currentTime = 0.02;
    player.setMuted(true);
    player.setMuted(false);
    expect(ctx.oscillators.every((o) => !ctx.hasPathToDestination(o))).toBe(true);
    player.setMuted(true);
    player.handle([{ type: "run_started", runId: 3 }]);
    for (const name of cues) player.playCue(name);
    player.setMuted(false);
    player.playCue("shards_earned");
    expect(ctx.oscillators).toHaveLength(5);
    player.playCue("meta_buy");
    expect(ctx.oscillators).toHaveLength(7);
    player.destroy();
    for (const name of cues) player.playCue(name);
    expect(ctx.oscillators).toHaveLength(7);
    expect(ctx.oscillators.every((o) => !ctx.hasPathToDestination(o))).toBe(true);
  });

  test("胜利结算和高频操作共用 14 声部上限", () => {
    const { player, ctx, cue } = setup();
    player.handle([{ type: "phase_changed", from: "wave_sweep", to: "victory" }]);
    expect(cue("shards_earned")).toHaveLength(5);
    for (let i = 0; i < 200; i++) {
      ctx.currentTime = i / 1000;
      for (const name of cues) cue(name);
    }
    expect(ctx.oscillators.filter((osc) => osc.initialFrequency() === 1567.98)).toHaveLength(1);
    expect(ctx.maxConcurrentOscillators()).toBeLessThanOrEqual(14);
    player.destroy();
  });
});

function setupCombat() {
  const mock = installFakeAudioContext();
  const player = createSoundPlayer();
  player.unlock();
  const ctx = mock.latest();
  function play(...events: GameEvent[]) {
    const offset = ctx.oscillators.length;
    player.handle(events);
    return ctx.oscillators.slice(offset).map((osc) => osc.initialFrequency());
  }
  return { ctx, player, play };
}

describe("v5 合规总裁与免责墙（静默 Mock）", () => {
  const owner = { id: 8, x: 200, y: 300 };
  const boss = { ...owner, enemyId: "gpt_boss" } as const;
  const spawn: GameEvent = { type: "enemy_spawned", ...boss };
  const fire: GameEvent = { type: "enemy_fired", ...boss };
  const rage: GameEvent = { type: "gpt_phase_changed", ...owner, from: 1, to: 2 };
  const kill: GameEvent = { type: "enemy_killed", ...boss };
  const warning: GameEvent = {
    type: "gpt_wall_warned", ownerId: 8, formation: "shield", ticksTotal: 60, telegraphIds: [11, 12],
  };
  const raised = (id: number, ownerId = 8): GameEvent => ({
    type: "obstacle_spawned", telegraphId: id - 10,
    obstacle: { id, ownerId, x1: 100, y1: 150, x2: 260, y2: 150, radius: 14,
      hp: 650, maxHp: 650, ticksLeft: 480, ticksTotal: 480 },
  });
  const wall = { id: 21, x: 180, y: 150 };
  const hit: GameEvent = { type: "obstacle_hit", ...wall, damage: 25, hp: 625, maxHp: 650, weaponId: "whale_gun" };
  const crossed: GameEvent = { type: "obstacle_crossed", ...wall };
  const broken: GameEvent = { type: "obstacle_broken", ...wall, reason: "destroyed" };

  test("预告与正式出场跨帧合并，齐射每轮一次、半血切态每实体一次", () => {
    const { ctx, player, play } = setupCombat();
    expect(play({ type: "spawn_warned", markerId: 4, enemyId: "gpt_boss", x: 200, y: 300 })).toEqual([98, 392]);
    ctx.currentTime = 1;
    expect(play(spawn)).toEqual([]);
    expect(play(fire, fire, fire)).toEqual([480, 960]);
    ctx.currentTime += 0.1;
    expect(play(fire)).toEqual([]);
    expect(play(rage, rage)).toEqual([147, 294, 1175]);
    ctx.currentTime += 1.8;
    expect(play(rage, fire)).toEqual([480, 960]);
    player.destroy();
  });

  test("同波首杀后新实体恢复出场、齐射、预警和落墙，旧事件不干扰新实体", () => {
    const { ctx, player, play } = setupCombat();
    const nextId = 42;
    const respawn = { ...spawn, id: nextId };
    play(spawn, rage);
    ctx.currentTime = 1 / 60;
    expect(play(kill, kill)).toEqual([220, 1568, 587, 1175]);
    ctx.currentTime = 181 / 60;
    expect(play({ type: "spawn_warned", enemyId: "gpt_boss", markerId: 41, x: 200, y: 300 })).toEqual([]);
    ctx.currentTime = 229 / 60;
    expect(play(respawn, respawn)).toEqual([98, 392]);
    expect(play(spawn, kill, fire, rage, warning, raised(21))).toEqual([]);
    ctx.currentTime = 337 / 60;
    expect(play({ ...fire, id: nextId })).toEqual([480, 960]);
    ctx.currentTime = 421 / 60;
    expect(play({ ...warning, ownerId: nextId })).toEqual([610, 780]);
    ctx.currentTime = 481 / 60;
    expect(play(raised(51, nextId), raised(52, nextId))).toEqual([88, 330]);
    ctx.currentTime = 9;
    expect(play({ ...rage, id: nextId })).toEqual([147, 294, 1175]);
    expect(play(respawn, { ...rage, id: nextId })).toEqual([]);
    expect(play({ ...kill, id: nextId })).toEqual([220, 1568, 587, 1175]);
    expect(play(respawn, { ...kill, id: nextId })).toEqual([]);
    player.destroy();
  });

  test("静音期间重生仍更新实体，解除静音只响新事件", () => {
    const { ctx, player, play } = setupCombat();
    play(spawn, kill);
    player.setMuted(true);
    ctx.currentTime = 4;
    expect(play({ ...spawn, id: 42 }, { ...fire, id: 42 })).toEqual([]);
    expect(play({ ...warning, ownerId: 42 })).toEqual([]);
    player.setMuted(false);
    expect(play(kill, { ...fire, id: 42 })).toEqual([480, 960]);
    player.destroy();
  });

  test("两种预警区分阵型，同批三段只落一次，跨帧限制重复通知", () => {
    const { ctx, player, play } = setupCombat();
    expect(play(warning, warning)).toEqual([610, 780]);
    expect(ctx.oscillators.at(-1)!.frequency.value).toBe(980);
    ctx.currentTime = 0.05;
    expect(play(warning)).toEqual([]);
    ctx.currentTime = 1;
    expect(play(raised(21), raised(22), raised(23))).toEqual([88, 330]);
    expect(play(raised(21))).toEqual([]);
    ctx.currentTime = 5;
    expect(play({ ...warning, formation: "intercept", ticksTotal: 51 })).toHaveLength(2);
    expect(ctx.oscillators.at(-1)!.frequency.value).toBe(1320);
    player.destroy();
  });

  test("撞墙与穿墙独立限频，致死命中只播一次拆墙奖励", () => {
    const { ctx, player, play } = setupCombat();
    expect(play(hit, hit, crossed, crossed)).toEqual([420, 245]);
    ctx.currentTime = 0.05;
    expect(play(hit, crossed)).toEqual([]);
    ctx.currentTime = 0.09;
    expect(play(hit, crossed)).toEqual([245]);
    ctx.currentTime = 0.18;
    expect(play(crossed)).toEqual([420]);
    expect(play({ ...hit, hp: 0 }, broken, { ...broken, id: 22 }, hit)).toEqual([1920, 1280, 1175]);
    expect(play(broken)).toEqual([]);
    ctx.currentTime = 0.32;
    expect(play({ ...broken, id: 23 })).toHaveLength(3);
    player.destroy();
  });

  test("自动清墙全静默，超时通关不补击杀，真实击杀合并并压掉同批预警和开火", () => {
    const { player, play } = setupCombat();
    for (const reason of ["expired", "replaced", "boss_dead", "wave_sweep"] as const) {
      expect(play({ ...broken, reason })).toEqual([]);
    }
    const sweep: GameEvent = { type: "phase_changed", from: "playing", to: "wave_sweep" };
    expect(play(warning, raised(21), hit, fire, sweep)).toEqual([]);
    expect(play({ type: "wave_cleared", wave: 8, reason: "timeout" })).not.toContain(220);
    play({ type: "run_started", runId: 2 });
    expect(play(rage, fire, warning, kill, kill, sweep)).toEqual([220, 1568, 587, 1175]);
    expect(play(kill)).toEqual([]);
    play({ type: "wave_started", wave: 8 });
    expect(play(spawn, rage)).toEqual([98, 392, 147, 294, 1175]);
    player.destroy();
  });

  test.each(["paused", "run_started"])("%s 截断延迟声部、忽略此前事件、重置墙体和开火节流", (kind) => {
    const { ctx, player, play } = setupCombat();
    const reset: GameEvent = kind === "paused"
      ? { type: "phase_changed", from: "playing", to: "paused" }
      : { type: "run_started", runId: 3 };
    const batch = [warning, hit, crossed, fire];
    const signature = play(...batch);
    expect(signature).toEqual([610, 780, 420, 245, 480, 960]);
    ctx.currentTime = 0.005;
    expect(play(broken, reset)).toEqual([]);
    expect(ctx.hasPathToDestination(ctx.oscillators[1]!)).toBe(false);
    if (kind === "paused") play({ type: "phase_changed", from: "paused", to: "playing" });
    expect(play(...batch)).toEqual(signature);
    player.destroy();
  });

  test("静音跨重开无声，密集多墙与弹幕仍受全局声部上限控制", () => {
    const { ctx, player, play } = setupCombat();
    player.setMuted(true);
    for (const event of [spawn, fire, rage, warning, raised(21), hit, crossed, broken, kill]) play(event);
    play({ type: "run_started", runId: 2 }, warning);
    expect(ctx.oscillators).toHaveLength(0);
    player.setMuted(false);
    expect(play(spawn)).toEqual([98, 392]);
    const burst = Array.from({ length: 30 }, () => [hit, crossed, fire]).flat();
    for (let i = 0; i < 120; i++) {
      ctx.currentTime = 1 + i / 60;
      play(...burst, ...(i % 30 === 0 ? [warning] : []), ...(i % 15 === 0 ? [broken] : []));
    }
    expect(ctx.maxConcurrentOscillators()).toBeLessThanOrEqual(14);
    expect(ctx.oscillators.length).toBeLessThan(100);
    player.destroy();
  });
});

describe("v6 拾取、护盾与 Boss 技能（静默 Mock）", () => {
  const pos = { x: 120, y: 180 };
  const drop = { type: "combat_drop_collected", id: 12, ...pos } as const;
  const bomb: GameEvent = { ...drop, kind: "drop_bomb", bombRadius: 220, bombDamage: 70, clearedBullets: 9, hitCount: 4 };
  const emp: GameEvent = { type: "emp_triggered", ...pos, radius: 180, damage: 30, hitCount: 5, waveTriggers: 1, waveCap: 6 };
  const block: GameEvent = { type: "shield_blocked", ...pos, blockedDamage: 18 };
  const charge: GameEvent = { type: "obstacle_charge_started", id: 21, ...pos, ownerId: 8, ticksTotal: 54 };
  const blast: GameEvent = { type: "obstacle_broken", ...pos, id: 21, reason: "detonated" };

  const clear: GameEvent = { type: "wave_cleared", wave: 8, reason: "bosses_dead" };
  const sweep: GameEvent = { type: "phase_changed", from: "playing", to: "wave_sweep" };

  test.each([
    [bomb, [235, 2100]],
    [emp, [1650, 185]],
  ] as const)("W8 末帧 %s 击杀 GPT 并拆墙，触发、击杀、过波与奖励各一次", (trigger, tones) => {
    const { play, ctx } = setupCombat();
    const kill: GameEvent = { type: "enemy_killed", enemyId: "gpt_boss", id: 8, ...pos };
    const broken: GameEvent = { ...blast, reason: "destroyed" };
    expect(play(kill, broken, trigger, trigger, kill, broken, charge, blast, clear, sweep))
      .toEqual([...tones, 220, 1568, 587, 1175, 523.25, 783.99, 1920, 1280, 1175]);
    ctx.currentTime = 0.05;
    expect(play(trigger, kill, broken)).toEqual([]);
    ctx.currentTime = 1;
    expect(play(pickupEvent("gold"))).toEqual([523.25]);
  });

  test("只保留清场前的电容与 EMP，清墙、掉落过期和普通吸豆不补发", () => {
    const { play } = setupCombat();
    const expired: GameEvent = { type: "combat_drop_expired", kind: "drop_bomb", id: 11, ...pos, reason: "wave_sweep" };
    expect(play(charge, blast, expired, clear, bomb, emp, sweep)).toEqual([523.25, 783.99]);
    expect(play(sweep, bomb, emp, expired, { ...blast, reason: "wave_sweep" })).toEqual([]);
    expect(play(bomb, emp, bomb, emp, sweep)).toEqual([235, 2100, 1650, 185]);
  });

  test("末帧反馈遵守静音与已有节流，重开只消费新局事件", () => {
    const { play, player } = setupCombat();
    player.setMuted(true);
    expect(play(bomb, emp, clear, sweep)).toEqual([]);
    player.setMuted(false);
    expect(play(pickupEvent())).toEqual([523.25]);
    expect(play(emp, bomb)).toEqual([1650, 185, 235, 2100]);
    expect(play(emp, bomb, sweep)).toEqual([]);
    expect(play(emp, sweep, { type: "run_started", runId: 2 }, bomb, sweep)).toEqual([235, 2100]);
  });

  test("特殊掉落独立限频，满血充能与 EMP 同帧，五声音阶只随普通豆递升", () => {
    const { play, ctx } = setupCombat();
    expect(play(pickupEvent())).toEqual([523.25]);
    expect(play({ type: "combat_drop_spawned", kind: "drop_heal", id: 12, ...pos, ttlSec: 7 })).toEqual([1260]);
    expect(play({ ...drop, kind: "drop_heal", heal: 0, empChargeGained: 5 }, emp, emp)).toEqual([490, 735, 1650, 185]);
    ctx.currentTime = 0.1;
    expect(play(pickupEvent("gold"))).toEqual([587.33]);
    expect(play({ ...drop, kind: "drop_shield", shieldSec: 6 }, block, block)).toEqual([372, 1488, 2350, 3160]);
    expect(play(bomb, bomb)).toEqual([235, 2100]);
    expect(play(block, bomb, emp)).toEqual([]);
    expect(play({ type: "combat_drop_expired", id: 12, ...pos, kind: "drop_heal", reason: "wave_sweep" })).toEqual([]);
  });

  test("电容和 EMP 无需武器命中，主动拆墙仍有奖励，自爆独立且不发奖励", () => {
    const { play, ctx } = setupCombat();
    expect(play(charge, { ...charge, id: 22 })).toEqual([345, 345]);
    expect(play(blast, { ...blast, id: 22 })).toEqual([398, 152]);
    ctx.currentTime = 1;
    expect(play(emp, bomb, { ...blast, reason: "destroyed" },
      { type: "enemy_killed", enemyId: "popup_bug", id: 3, ...pos })).toEqual([1650, 185, 235, 2100, 1920, 1280, 1175, 680]);
  });

  test.each([
    ["grok_elite", "grok_slam", 265, 198],
    ["grok_elite", "grok_wave", 415, 935],
    ["gemini_twin", "twin_meteor", 1720, 1840],
    ["gemini_twin", "twin_swap", 880, 960],
    ["gpt_boss", "gpt_audit_beam", 745, 1380],
    ["gpt_boss", "gpt_summon", 504, 224],
    ["gpt_boss", "gpt_wall_pulse", 345, 398],
  ] as const)("%s %s 预警和触发分开节流，静音重生后立即可播", (enemyId, skill, warning, onset) => {
    const { play, ctx, player } = setupCombat();
    const boss = { enemyId, ...pos, id: 8 };
    const cast = { enemyId, ...pos, ownerId: 8, skill };
    const warn: GameEvent = { type: "boss_skill_warned", ...cast, ticksTotal: 48 };
    const fire: GameEvent = { type: "boss_skill_triggered", ...cast };
    play({ type: "enemy_spawned", ...boss });
    ctx.currentTime = 1;
    expect(play(warn, warn)[0]).toBe(warning);
    const tones = play(fire, fire);
    expect(tones[0]).toBe(onset);
    ctx.currentTime += 0.03;
    expect(play(warn, fire)).toEqual([]);
    player.setMuted(true);
    play({ type: "enemy_killed", ...boss }, { type: "enemy_spawned", ...boss, id: 9 });
    player.setMuted(false);
    expect(play(fire)).toEqual([]);
    expect(play({ ...fire, ownerId: 9 })).toEqual(tones);
  });

  test("狂暴短吼、换位兼容事件与四雷连爆均只播放一组，跨帧到期可重播", () => {
    const { play, ctx } = setupCombat();
    const rage: GameEvent = { type: "grok_enraged", ...pos, id: 5 };
    expect(play(rage, rage)).toEqual([105, 218]);
    expect(play({ type: "boss_dashed", id: 6, enemyId: "gemini_twin" },
      { type: "boss_skill_triggered", ...pos, ownerId: 6, enemyId: "gemini_twin", skill: "twin_swap" })).toEqual([960, 540]);
    const mines = [1, 2, 3, 4].map((id): GameEvent => ({ type: "star_mine_detonated", id, ownerId: 6, ...pos }));
    expect(play(...mines)).toEqual([2040, 1860, 1680, 1500]);
    expect(play(...mines)).toEqual([]);
    ctx.currentTime = 0.2;
    expect(play(...mines)).toHaveLength(4);
  });

  test("暂停、换波和重开清除节流与旧事件，波末不再预警", () => {
    const { play } = setupCombat();
    const tones = play(charge, emp, block);
    expect(play(bomb, { type: "phase_changed", from: "playing", to: "paused" })).toEqual([]);
    expect(play(charge, emp, block)).toEqual(tones);
    expect(play({ type: "wave_started", wave: 8 }, charge, emp, block)).toEqual(tones);
    expect(play(bomb, { type: "run_started", runId: 2 }, charge, emp, block)).toEqual(tones);
    expect(play(blast, { type: "phase_changed", from: "playing", to: "wave_sweep" })).toEqual([]);
  });
});

describe("v8 六槽齐射（静默 Mock）", () => {
  const slots = [0, 1, 2, 3, 4, 5] as const;
  const start = (runId: number): GameEvent => ({ type: "run_started", runId });
  function fire(volleyId: number, weaponId: WeaponId = "whale_gun", tier: Tier = 1,
    slot: SlotIndex = 0, count = 1, tower = false, tick = 60, towerIndex = 0): GameEvent {
    const turretId = 100 + slot + 6 * towerIndex;
    const origin = { x: 600, y: 380 };
    const shots = Array.from({ length: count }, (_, shotIndex): VolleyShot => {
      const base = { ...origin, shotIndex, vx: 0, vy: 0 };
      if (weaponId === "think_ray") {
        return { ...base, kind: "ray", x: shotIndex ? 700 : 600, targetId: 9 + shotIndex,
          targetX: 700 + shotIndex * 10, targetY: 380 };
      }
      if (weaponId === "mini_turret" && !tower) return { ...base, kind: "deploy", turretId };
      return { ...base, kind: "projectile", projectileId: volleyId * 10 + shotIndex, vx: 400, targetId: 9 };
    });
    const volley: WeaponVolley = { volleyId, slot, tier, tick, weaponId, shots,
      targetId: weaponId === "mini_turret" && !tower ? null : 9,
      ...(weaponId === "mini_turret" ? { turretId } : {}) };
    return tower ? { type: "turret_fired", ...origin, turretId, volley }
      : { type: "weapon_fired", ...origin, weaponId, tier, slot, targetX: 700, targetY: 380, volley };
  }

  function peak(osc: FakeOscillatorNode) {
    const gain = [...osc.outputs][0] as FakeGainNode;
    return gain.gain.calls.find(c => c.op === "linear")!.value!;
  }

  test("一蓝五白七弹六轮只排两个主音，受限轮号也不重播", () => {
    const { ctx, play } = setupCombat();
    const batch = slots.map(s => fire(s, "whale_gun", s ? 1 : 2, s, s ? 1 : 2));
    const freqs = play(start(1), ...batch, ...batch);
    expect(freqs).toHaveLength(2);
    expect(new Set(freqs).size).toBe(2);
    expect(ctx.oscillators.map(o => o.startedAt)).toEqual([0, 0.003]);
    ctx.currentTime = 1;
    expect(play(...batch)).toEqual([]);
    expect(play(fire(8))).toHaveLength(1);
    ctx.currentTime += 1 / 60;
    expect(play(fire(9, "whale_gun", 1, 1))).toHaveLength(1);
  });

  test("按每次实际起音滑动，49ms 拒绝，50ms 只释放一层", () => {
    const { ctx, play } = setupCombat();
    ctx.currentTime = 2;
    expect(play(fire(1), fire(2))).toHaveLength(2);
    ctx.currentTime = 2.049;
    expect(play(fire(3))).toEqual([]);
    ctx.currentTime = 2.050;
    expect(play(fire(4))).toHaveLength(1);
    ctx.currentTime = 2.052;
    expect(play(fire(5))).toEqual([]);
    ctx.currentTime = 2.053;
    expect(play(fire(6))).toHaveLength(1);
    ctx.currentTime = 3;
    expect(play(fire(3), fire(5))).toEqual([]);
  });

  test("旧事件和 v8 共用同武器窗口，混装的射线与塔不相互限流", () => {
    const { play, ctx } = setupCombat();
    expect(play(fireEvent(), fireEvent())).toEqual([360, 360]);
    ctx.currentTime = 0.01;
    expect(play(fire(1), fire(2, "think_ray"), fire(3, "mini_turret", 2, 2, 1, true))).toHaveLength(2);
    ctx.currentTime = 1;
    expect(play(fire(4), fire(5), fireEvent())).toHaveLength(2);
  });

  test("同批警报先于六槽及塔，受限的高阶水炮不额外触发鲸吟", () => {
    const { play } = setupCombat();
    const tones = play(fire(1), fire(2), fire(3, "whale_gun", 4, 2, 5),
      fire(4, "think_ray"), fire(5, "boom_whale"), fire(6, "mini_turret"),
      fire(7, "mini_turret", 3, 5, 2, true),
      { type: "dash_warned", ownerId: 99, enemyId: "grok_elite", telegraphId: 3 });
    expect(tones.slice(0, 2)).toEqual([520, 520]);
    expect(tones).not.toContain(195);
    expect(tones).toHaveLength(8);
  });

  test("补步排定的未来起音也占窗口，下一批更早到达不能插入第三层", () => {
    const { ctx, play } = setupCombat();
    const ray = (id: number, tick: number) => fire(id, "think_ray", 3, 2, 3, false, tick);
    expect(play(fire(1), ray(2, 61), ray(3, 62))).toHaveLength(3);
    const first = ctx.oscillators[1]!.startedAt!;
    expect(first).toBeCloseTo(1 / 60 + 0.003);
    expect(ctx.oscillators[2]!.startedAt).toBeCloseTo(2 / 60 + 0.006);
    ctx.currentTime = 0.01;
    expect(play(ray(4, 63))).toEqual([]);
    ctx.currentTime = first + 0.049;
    expect(play(ray(5, 64))).toEqual([]);
    ctx.currentTime = first + 0.05;
    expect(play(ray(6, 65))).toHaveLength(1);
  });

  test("分支只改变扫频，各轮间隔足够时保留三种音色", () => {
    const { ctx, play } = setupCombat();
    for (const n of [1, 2, 3]) {
      ctx.currentTime = n * 0.06;
      const ray = fire(n, "think_ray", 3, 2, n);
      expect(play(ray, ray)).toHaveLength(1);
    }
    expect(new Set(ctx.oscillators.map(o => o.frequency.value)).size).toBe(3);
  });

  test.each(["whale_gun", "think_ray", "boom_whale", "mini_turret"] as const)("%s 四阶起音不同", weapon => {
    const { ctx, play } = setupCombat();
    const counts = { whale_gun: [1, 2, 3, 5], think_ray: [1, 2, 3, 1], boom_whale: [1, 2, 3, 4], mini_turret: [1, 1, 1, 1] };
    const tones = ([1, 2, 3, 4] as const).flatMap(t => {
      ctx.currentTime = t * 0.06;
      return play(fire(t, weapon, t, 0, counts[weapon][t - 1]));
    });
    expect(new Set(tones.filter(hz => hz !== 195)).size).toBe(4);
  });

  test("同塔落地即射，部署与三管各一轮，跨事件共享轮号去重，旧事件仍可响", () => {
    const { ctx, play } = setupCombat();
    const deploy = fire(10, "mini_turret", 4);
    const burst = fire(11, "mini_turret", 4, 0, 3, true);
    const tones = play(deploy, burst, burst, fire(11));
    expect(tones).toHaveLength(2);
    expect(tones[0]).not.toBe(tones[1]);
    expect(peak(ctx.oscillators[1]!)).toBeLessThan(peak(ctx.oscillators[0]!));
    ctx.currentTime = 1;
    expect(play(burst, deploy, fireEvent(), { type: "turret_fired", turretId: 100, x: 0, y: 0 })).toEqual([360, 560]);
  });

  test("六橙加十塔各限两层，鲸吟单独计，警报可穿透，超限轮次不补播", () => {
    const { ctx, play } = setupCombat();
    const towers = Array.from({ length: 10 }, (_, i) => fire(20 + i, "mini_turret", 4, slots[i % 6]!, 3, true, 60, Math.floor(i / 6)));
    const fires = slots.map(s => fire(s, "whale_gun", 4, s, 5));
    const tones = play(...towers, ...fires);
    expect(tones).toHaveLength(5);
    expect(tones.filter(hz => hz > 200 && hz < 400)).toHaveLength(2);
    expect(tones.filter(hz => hz > 600)).toHaveLength(2);
    expect(tones.filter(hz => hz === 195)).toHaveLength(1);
    expect(ctx.oscillators.reduce((sum, o) => sum + peak(o), 0)).toBeLessThan(0.2);
    expect(play({ type: "dash_warned", ownerId: 99, enemyId: "grok_elite", telegraphId: 3 })).toEqual([520, 520]);
    ctx.currentTime = 1;
    expect(play(...towers, ...fires)).toEqual([]);
  });

  test("前排同武器被合并后仍处理后排异种、塔和暴击重音", () => {
    const { play } = setupCombat();
    const result = play(...slots.map(s => fire(s, "whale_gun", 1, s)), fire(7, "think_ray"),
      fire(8, "boom_whale"), fire(9, "mini_turret"), fire(10, "mini_turret", 3, 1, 2, true),
      fire(11, "mini_turret", 3, 2, 2, true),
      { type: "enemy_hit", tier: 1, id: 2, enemyId: "popup_bug", x: 10, y: 10, damage: 31, crit: true, weaponId: "whale_gun" });
    expect(result).toHaveLength(8);
    expect(result).toContain(620);
    expect(result).toContain(930);
    expect(result.some(hz => hz > 1100)).toBe(true);
  });

  test("静音不补播，暂停截断已排起音，恢复与重开首轮可用两层", () => {
    const { play, player } = setupCombat();
    expect(play(start(1), fire(1), fire(2))).toHaveLength(2);
    player.setMuted(true);
    expect(play(fire(3))).toEqual([]);
    player.setMuted(false);
    expect(play({ type: "phase_changed", from: "playing", to: "paused" })).toEqual([]);
    expect(play({ type: "phase_changed", from: "paused", to: "playing" }, fire(3))).toEqual([]);
    expect(play(fire(4), fire(5))).toHaveLength(2);
    expect(play(start(2), fire(1), fire(2), fire(3))).toHaveLength(2);
  });

  test("双水炮、双射线、回旋和放塔同帧，落地塔火与鲸吟均有余量", () => {
    const { play } = setupCombat();
    const tones = play(fire(1, "whale_gun", 4, 0, 5), fire(2, "whale_gun", 4, 1, 5),
      fire(3, "think_ray", 2, 2, 2), fire(4, "think_ray", 3, 3, 3),
      fire(5, "boom_whale", 4, 4, 4), fire(6, "mini_turret", 3, 5),
      fire(7, "mini_turret", 3, 5, 2, true));
    expect(new Set(tones).size).toBe(8);
    expect(tones.filter(hz => hz === 195)).toHaveLength(1);
  });

  test("清场丢弃待播齐射，末击电容和 EMP 仍各一次", () => {
    const { play } = setupCombat();
    const pos = { x: 0, y: 0 };
    expect(play(fire(1), fire(2, "mini_turret", 3, 1, 2, true),
      { type: "emp_triggered", ...pos, radius: 180, damage: 30, hitCount: 1, waveTriggers: 1, waveCap: 6 },
      { type: "combat_drop_collected", ...pos, kind: "drop_bomb", id: 10,
        bombRadius: 220, bombDamage: 70, clearedBullets: 3, hitCount: 2 },
      { type: "wave_cleared", wave: 8, reason: "bosses_dead" },
      { type: "phase_changed", from: "playing", to: "wave_sweep" })).toEqual([1650, 185, 235, 2100, 523.25, 783.99]);
  });

  test("未解锁、静音、暂停与清场消费轮号，跨波不重播，重开允许复用", () => {
    const mock = installFakeAudioContext();
    const sound = createSoundPlayer();
    sound.handle([start(1), fire(1)]);
    sound.unlock();
    const ctx = mock.latest();
    sound.setMuted(true);
    sound.handle([fire(2)]);
    sound.setMuted(false);
    sound.handle([fire(3), { type: "phase_changed", from: "playing", to: "paused" }]);
    sound.handle([fire(4), { type: "phase_changed", from: "paused", to: "playing" }]);
    sound.handle([fire(5), { type: "phase_changed", from: "playing", to: "wave_sweep" }, fire(6)]);
    sound.handle([{ type: "wave_started", wave: 2 }, ...[1, 2, 3, 4, 5, 6].map(n => fire(n))]);
    expect(ctx.oscillators).toHaveLength(0);
    sound.handle([fire(7), start(2), fire(1), fire(1)]);
    expect(ctx.oscillators).toHaveLength(1);
    ctx.currentTime = 1;
    sound.handle([start(2), fire(1)]);
    expect(ctx.oscillators).toHaveLength(1);
    sound.destroy();
  });
});
