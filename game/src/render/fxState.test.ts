import { describe, expect, it } from "vitest";
import type { EnemyState, GameEvent, GameState, RenderFrame } from "../contract/types";
import { FxSystem } from "./fxState";

function makeState(overrides: Partial<GameState> = {}): GameState {
  const zeroByWeapon = { whale_gun: 0, think_ray: 0, boom_whale: 0, mini_turret: 0 };
  const zeroByEnemy = {
    popup_bug: 0,
    ad_turret: 0,
    fat_slime: 0,
    grok_elite: 0,
    gemini_twin: 0,
    gpt_boss: 0,
  };
  return {
    runId: 1,
    config: { seed: 1, lastWave: 1, shopAfterLastWave: true, levelUpEnabled: false },
    tick: 10,
    phase: "playing",
    rng: { spawn: 1, combat: 2, levelup: 3, shop: 4 },
    nextEntityId: 100,
    player: {
      id: 1,
      x: 600,
      y: 380,
      prevX: 598,
      prevY: 380,
      radius: 12,
      hp: 80,
      stats: {
        maxHp: 80,
        damagePct: 0,
        attackSpeedPct: 0,
        critChance: 10,
        moveSpeedPct: 0,
        pickupRadius: 100,
        goldDropPct: 0,
      },
      facingX: 1,
      facingY: 0,
      moving: true,
      invulnTicks: 0,
      knockbackTicks: 0,
      knockbackDirX: 0,
      knockbackDirY: 0,
      dashTicks: 5,
      dashDirX: 1,
      dashDirY: 0,
      dashCooldownTicks: 100,
    },
    weapons: [null, null, null, null, null, null],
    items: {
      token_hp: 0,
      compute_dmg: 0,
      infer_spd: 0,
      crit_hit: 0,
      light_shoes: 0,
      big_magnet: 0,
    },
    gold: 0,
    goldCarry: 0,
    level: 1,
    xp: 0,
    xpNeed: 14,
    pendingLevelUps: 0,
    wave: {
      wave: 1,
      ticksLeft: 1200,
      ticksTotal: 1500,
      nextSpawnTicks: 60,
      bossesExpected: 0,
      bossesSpawned: 0,
      clearReason: null,
      sweepTicksLeft: 0,
    },
    enemies: [],
    projectiles: [],
    turrets: [],
    pickups: [],
    spawnMarkers: [],
    telegraphs: [],
    upgradeOptions: null,
    shop: null,
    stats: {
      ticksPlayed: 10,
      kills: 0,
      killsByEnemy: { ...zeroByEnemy },
      spawnedByEnemy: { ...zeroByEnemy },
      goldCollected: 0,
      goldSpent: 0,
      damageByWeapon: { ...zeroByWeapon },
      damageTaken: 0,
      dashCount: 1,
      killedBy: null,
    },
    ...overrides,
  };
}

function makeEnemy(id: number, x: number, y: number): EnemyState {
  return {
    id,
    x,
    y,
    prevX: x,
    prevY: y,
    radius: 15,
    enemyId: "popup_bug",
    hp: 24,
    maxHp: 24,
    bossIndex: 0,
    action: "move",
    actionTicks: 0,
    shotCooldownTicks: 0,
    dirX: 0,
    dirY: 0,
    dashSpeed: 0,
    swapCooldownTicks: 0,
  };
}

describe("FxSystem 战斗特效与重开清空", () => {
  it("收到 run_started 后清空所有粒子、飘字、残影、闪白与震屏残留", () => {
    const fx = new FxSystem();
    const state = makeState({ enemies: [makeEnemy(20, 660, 380)] });
    const events: GameEvent[] = [
      { type: "enemy_hit", tier: 1, id: 20, enemyId: "popup_bug", x: 660, y: 380, damage: 31, crit: true, weaponId: "whale_gun" },
      { type: "player_dashed", x: 600, y: 380, dirX: 1, dirY: 0 },
      { type: "player_hit", damage: 8, hp: 72, x: 600, y: 380 },
      { type: "pickup_collected", kind: "gold", value: 3, x: 610, y: 380 },
    ];

    const frame1: RenderFrame = { state, events, alpha: 0.5, deltaMs: 16 };
    fx.update(frame1, 600, 380, -1);

    expect(fx.hasResidualEffects()).toBe(true);
    expect(fx.particles.some((p) => p.active)).toBe(true);
    expect(fx.floatingTexts.some((t) => t.active)).toBe(true);
    expect(fx.shockwaves.some((g) => g.active && g.lifeMs === 220)).toBe(true);
    expect(fx.enemyFlashMs.size).toBeGreaterThan(0);
    expect(fx.shakeMagnitude).toBeGreaterThan(0);

    // 重开：发送 run_started，新的 runId，且处于非冲刺空闲态
    const restartedState = makeState({
      runId: 2,
      enemies: [],
      player: { ...state.player, dashTicks: 0, moving: false },
    });
    const frame2: RenderFrame = {
      state: restartedState,
      events: [{ type: "run_started", runId: 2 }],
      alpha: 0,
      deltaMs: 16,
    };
    fx.update(frame2, 600, 380, -1);

    expect(fx.hasResidualEffects()).toBe(false);
    expect(fx.particles.filter((p) => p.active)).toHaveLength(0);
    expect(fx.floatingTexts.filter((t) => t.active)).toHaveLength(0);
    expect(fx.fadeGhosts.filter((f) => f.active)).toHaveLength(0);
    expect(fx.shockwaves.filter((s) => s.active)).toHaveLength(0);
    expect(fx.enemyFlashMs.size).toBe(0);
    expect(fx.shakeMagnitude).toBe(0);
    expect(fx.shakeX).toBe(0);
    expect(fx.shakeY).toBe(0);
  });

  it("远离回收不冒充清波，不生成残影或击杀反馈", () => {
    const fx = new FxSystem();
    const state = makeState({ enemies: [{ ...makeEnemy(30, 2390, 1220), farTicks: 179 }] });
    const frame = { state, events: [], alpha: 1, deltaMs: 16 };
    fx.update(frame, 600, 380, -1);
    state.enemies = [];
    fx.update(frame, 600, 380, -1);
    expect(fx.fadeGhosts.some(f => f.active)).toBe(false);
    expect(fx.shakeX).toBe(0);
    expect(fx.shakeY).toBe(0);
  });

  it("波末清场敌人消失且无 enemy_killed 时触发淡出残影，正常击杀不触发淡出", () => {
    const fx = new FxSystem();
    const s1 = makeState({
      enemies: [makeEnemy(30, 500, 300), makeEnemy(31, 700, 420)],
      player: { ...makeState().player, dashTicks: 0, moving: false },
    });
    fx.update({ state: s1, events: [], alpha: 0, deltaMs: 16 }, 600, 380, -1);

    // 30 被击杀，31 在波末清场中直接消失
    const s2 = makeState({
      phase: "wave_sweep",
      enemies: [],
      player: { ...makeState().player, dashTicks: 0, moving: false },
    });
    fx.update(
      {
        state: s2,
        events: [
          { type: "enemy_killed", id: 30, enemyId: "popup_bug", x: 500, y: 300 },
          { type: "wave_cleared", wave: 1, reason: "timeout" },
        ],
        alpha: 0,
        deltaMs: 16,
      },
      600,
      380,
      -1,
    );

    const activeFades = fx.fadeGhosts.filter((f) => f.active);
    expect(activeFades).toHaveLength(1);
    expect(activeFades[0]!.x).toBe(700);
    expect(activeFades[0]!.y).toBe(420);
  });

  it("同一只怪短时间内连续受击时，飘字纵向与横向错开不重叠", () => {
    const fx = new FxSystem();
    const state = makeState({
      enemies: [makeEnemy(40, 650, 380)],
      player: { ...makeState().player, dashTicks: 0, moving: false },
    });

    // 同 tick 两发水炮同时命中同一只怪（原本容易叠成「118」）
    fx.update(
      {
        state,
        events: [
          { type: "enemy_hit", tier: 1, id: 40, enemyId: "popup_bug", x: 650, y: 380, damage: 18, crit: false, weaponId: "whale_gun" },
          { type: "enemy_hit", tier: 1, id: 40, enemyId: "popup_bug", x: 650, y: 380, damage: 18, crit: false, weaponId: "whale_gun" },
        ],
        alpha: 0,
        deltaMs: 16,
      },
      600,
      380,
      -1,
    );

    // 80ms 后再命中一次
    fx.update({ state, events: [], alpha: 0, deltaMs: 40 }, 600, 380, -1);
    fx.update(
      {
        state,
        events: [
          { type: "enemy_hit", tier: 1, id: 40, enemyId: "popup_bug", x: 650, y: 380, damage: 18, crit: false, weaponId: "whale_gun" },
        ],
        alpha: 0,
        deltaMs: 40,
      },
      600,
      380,
      -1,
    );

    const active = fx.floatingTexts.filter((t) => t.active);
    expect(active).toHaveLength(3);
    const [t0, t1, t2] = active;
    // 同 tick 两次命中纵向错开至少 20px，横向明显分开，不重叠
    expect(Math.abs(t1!.y - t0!.y)).toBeGreaterThanOrEqual(20);
    expect(t1!.x - t0!.x).toBeGreaterThan(10);
    // 第三次命中错向另一侧且更高
    expect(t2!.x).toBeLessThan(t0!.x - 10);
    expect(t2!.y).toBeLessThan(t1!.y);

    // 超过错开时间窗（> 320ms）后，堆叠计数归零重新从基准高度弹出
    for (let i = 0; i < 10; i++) {
      fx.update({ state, events: [], alpha: 0, deltaMs: 40 }, 600, 380, -1);
    }
    fx.update(
      {
        state,
        events: [
          { type: "enemy_hit", tier: 1, id: 40, enemyId: "popup_bug", x: 650, y: 380, damage: 18, crit: false, weaponId: "whale_gun" },
        ],
        alpha: 0,
        deltaMs: 16,
      },
      600,
      380,
      -1,
    );
    const latest = fx.floatingTexts.filter((t) => t.active).at(-1)!;
    // 刚弹出 16ms 后约位于 ev.y - 18 - 0.8 ≈ 361
    expect(latest.y).toBeGreaterThan(355);
    expect(latest.y).toBeLessThan(366);
  });

  it("收到 run_started 后，射线光束、红阶爆破圈、Boss 击杀与冲锋特效全部清空", () => {
    const fx = new FxSystem();
    const grok: EnemyState = {
      ...makeEnemy(50, 760, 380),
      enemyId: "grok_elite",
      radius: 30,
      action: "dash",
      dirX: -1,
      dirY: 0,
    };
    const twin1: EnemyState = {
      ...makeEnemy(51, 860, 420),
      enemyId: "gemini_twin",
      bossIndex: 1,
      radius: 26,
    };
    const state = makeState({
      enemies: [grok, twin1],
      player: { ...makeState().player, dashTicks: 0, moving: false },
    });

    // 先同步一帧以记录 Boss 的 bossIndex
    fx.update({ state, events: [], alpha: 0, deltaMs: 16 }, 600, 380, -1);

    // 触发射线、红阶爆破（radius = 70）、Boss 冲锋、炮台开火、Boss 击杀
    const combatEvents: GameEvent[] = [
      { type: "weapon_fired", weaponId: "think_ray", tier: 4, slot: 1, x: 600, y: 380, targetX: 760, targetY: 380 },
      { type: "explosion", x: 760, y: 380, radius: 70 },
      { type: "boss_dashed", id: 50, enemyId: "grok_elite" },
      { type: "turret_fired", turretId: 90, x: 580, y: 360 },
      { type: "enemy_killed", id: 51, enemyId: "gemini_twin", x: 860, y: 420 },
    ];
    fx.update({ state: makeState({ enemies: [grok] }), events: combatEvents, alpha: 0, deltaMs: 16 }, 600, 380, -1);

    const activeBeams = fx.beams.filter((b) => b.active);
    const activeExplosions = fx.explosions.filter((e) => e.active);
    expect(activeBeams).toHaveLength(1);
    expect(activeBeams[0]!.x2).toBe(760);
    expect(activeExplosions).toHaveLength(1);
    expect(activeExplosions[0]!.radius).toBe(70);
    expect(fx.shockwaves.filter((s) => s.active).length).toBeGreaterThanOrEqual(4);
    expect(fx.particles.filter((p) => p.active).length).toBeGreaterThanOrEqual(28);
    expect(fx.turretRecoilMs.size).toBe(1);
    expect(fx.hasResidualEffects()).toBe(true);

    // 重开：发送 run_started，全部清空零残留
    const restarted = makeState({
      runId: 2,
      enemies: [],
      player: { ...state.player, dashTicks: 0, moving: false },
    });
    fx.update(
      { state: restarted, events: [{ type: "run_started", runId: 2 }], alpha: 0, deltaMs: 16 },
      600,
      380,
      -1,
    );

    expect(fx.hasResidualEffects()).toBe(false);
    expect(fx.beams.filter((b) => b.active)).toHaveLength(0);
    expect(fx.explosions.filter((e) => e.active)).toHaveLength(0);
    expect(fx.shockwaves.filter((s) => s.active)).toHaveLength(0);
    expect(fx.particles.filter((p) => p.active)).toHaveLength(0);
    expect(fx.turretRecoilMs.size).toBe(0);
    expect(fx.shakeMagnitude).toBe(0);
  });

  it("波末撤走淡出保留 Grok 与双子的种类与编号", () => {
    const fx = new FxSystem();
    const grok: EnemyState = { ...makeEnemy(60, 300, 260), enemyId: "grok_elite", radius: 30 };
    const twin1: EnemyState = { ...makeEnemy(61, 880, 500), enemyId: "gemini_twin", bossIndex: 1, radius: 26 };
    const s1 = makeState({
      enemies: [grok, twin1],
      player: { ...makeState().player, dashTicks: 0, moving: false },
    });
    fx.update({ state: s1, events: [], alpha: 0, deltaMs: 16 }, 600, 380, -1);

    const s2 = makeState({
      phase: "wave_sweep",
      enemies: [],
      player: { ...s1.player, dashTicks: 0, moving: false },
    });
    fx.update(
      { state: s2, events: [{ type: "wave_cleared", wave: 5, reason: "timeout" }], alpha: 0, deltaMs: 16 },
      600,
      380,
      -1,
    );

    const fades = fx.fadeGhosts.filter((f) => f.active);
    expect(fades).toHaveLength(2);
    expect(fades.find((f) => f.enemyId === "grok_elite")).toBeDefined();
    expect(fades.find((f) => f.enemyId === "gemini_twin")?.bossIndex).toBe(1);
  });

  it("挤在一起的怪同时吃暴击，数字往上摞开不重叠", () => {
    const fx = new FxSystem();
    fx.wetHits.add("whale_gun");
    const events = [0, 1, 2, 3].map(
      (i): GameEvent => ({ type: "enemy_hit", tier: 4, id: 70 + i, enemyId: "popup_bug", x: 650 + i * 5, y: 380, damage: 140, crit: true, weaponId: "whale_gun" }),
    );
    fx.update({ state: makeState(), events, alpha: 0, deltaMs: 0 }, 600, 380);
    const texts = fx.floatingTexts.filter((t) => t.active);
    expect(texts).toHaveLength(4);
    for (const a of texts)
      for (const b of texts) if (a !== b) expect(Math.abs(a.x - b.x) >= 44 || Math.abs(a.y - b.y) >= 24).toBe(true);
  });

  it("主角掉血的数字往画面里侧偏，左右以画面中线分，不看地图中线", () => {
    const fx = new FxSystem();
    fx.midX = 1200;
    const at = (x: number) => {
      fx.update({ state: makeState(), events: [{ type: "player_hit", damage: 8, hp: 9, x, y: 380 }], alpha: 0, deltaMs: 0 }, x, 380);
      return fx.floatingTexts.filter((t) => t.active).at(-1)!.x;
    };
    expect(at(1150)).toBeGreaterThan(1150);
    expect(at(1250)).toBeLessThan(1250);
  });

  it("双子有自己的图集时，数字从各自头顶冒出，不再叠旧的冲击波和碎片", () => {
    const fx = new FxSystem();
    fx.twinTops = [85, 76];
    const twin = (id: number, bossIndex: number): EnemyState => ({ ...makeEnemy(id, 700 + 100 * bossIndex, 400), enemyId: "gemini_twin", bossIndex, radius: 26 });
    const state = makeState({ enemies: [twin(70, 0), twin(71, 1)] });
    const show = (events: GameEvent[]) => fx.update({ state, events, alpha: 0, deltaMs: 0 }, 600, 380);
    show([]);
    show([70, 71].map((id) => ({ type: "enemy_hit", id, enemyId: "gemini_twin", x: 700, y: 400, damage: 5, crit: false, weaponId: "whale_gun", tier: 1 }) as GameEvent));
    expect(fx.floatingTexts.filter((t) => t.active).map((t) => t.y)).toEqual([315, 324]);
    for (const p of fx.particles) p.active = false;
    show([{ type: "boss_dashed", id: 70, enemyId: "gemini_twin" }, { type: "enemy_killed", id: 71, enemyId: "gemini_twin", x: 800, y: 400 }]);
    expect(fx.shockwaves.some((v) => v.active) || fx.particles.some((v) => v.active)).toBe(false);
    expect(fx.shakeMagnitude).toBeGreaterThan(7);
  });
});

it("免疫只出灰蓝字，回血取实际值，易伤不重复乘倍率", () => {
  const fx = new FxSystem();
  const state = makeState();
  const capture = { type: "node_captured", nodeId: 2, x: 500, y: 310, heal: 0, radius: 115, xp: 4, gold: 8, overclockSec: 6 } as const;
  const hit = { id: 3, enemyId: "gemini_twin", weaponId: "think_ray", x: 700, y: 370 } as const;
  const show = (...events: GameEvent[]) => fx.update({state, events, alpha: 1, deltaMs: 16}, 600, 380);
  const active = () => fx.floatingTexts.filter(t => t.active);
  show(capture, { ...hit, type: "enemy_immune" });
  expect(active().map(t => t.text)).toEqual(["免疫"]);
  show({ ...capture, heal: 12 }, { ...hit, type: "enemy_hit", vulnerable: true, damage: 45, tier: 1, crit: false });
  expect(active().map(t => [t.kind, t.text])).toEqual([["immune","免疫"],["heal","+12"],["break","45"]]);
  const ages = active().map(t => t.ageMs);
  state.phase = "paused";
  show();
  expect(active().map(t => t.ageMs)).toEqual(ages);
  state.runId++;
  show();
  expect(active()).toHaveLength(0);
});
