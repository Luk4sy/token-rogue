import { describe, expect, it } from "vitest";
import type { EnemyState, GameState, TelegraphState } from "../contract/types";
import { WALKABLE } from "../contract/types";
import {
  buildStateVisualPlan,
  buildTelegraphCapsule,
  getTwinColor,
  TWIN_COLORS,
} from "./visualModel";

function makeBaseState(overrides: Partial<GameState> = {}): GameState {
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
    config: { seed: 1, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true },
    tick: 120,
    phase: "playing",
    rng: { spawn: 1, combat: 2, levelup: 3, shop: 4 },
    nextEntityId: 200,
    player: {
      id: 1,
      x: 600,
      y: 380,
      prevX: 600,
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
      moving: false,
      invulnTicks: 0,
      knockbackTicks: 0,
      knockbackDirX: 0,
      knockbackDirY: 0,
      dashTicks: 0,
      dashDirX: 0,
      dashDirY: 0,
      dashCooldownTicks: 0,
    },
    weapons: [
      { weaponId: "whale_gun", tier: 1, cooldownTicks: 0 },
      { weaponId: "think_ray", tier: 4, cooldownTicks: 0 },
      { weaponId: "boom_whale", tier: 3, cooldownTicks: 0 },
      { weaponId: "mini_turret", tier: 2, cooldownTicks: 0 },
      null,
      null,
    ],
    items: {
      token_hp: 0,
      compute_dmg: 0,
      infer_spd: 0,
      crit_hit: 0,
      light_shoes: 0,
      big_magnet: 0,
    },
    gold: 50,
    goldCarry: 0,
    level: 2,
    xp: 5,
    xpNeed: 28,
    pendingLevelUps: 0,
    wave: {
      wave: 5,
      ticksLeft: 1800,
      ticksTotal: 2700,
      nextSpawnTicks: 24,
      bossesExpected: 2,
      bossesSpawned: 2,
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
      ticksPlayed: 120,
      kills: 0,
      killsByEnemy: { ...zeroByEnemy },
      spawnedByEnemy: { ...zeroByEnemy },
      goldCollected: 0,
      goldSpent: 0,
      damageByWeapon: { ...zeroByWeapon },
      damageTaken: 0,
      dashCount: 0,
      killedBy: null,
    },
    ...overrides,
  };
}

function makeEnemy(partial: Partial<EnemyState> & Pick<EnemyState, "id" | "enemyId">): EnemyState {
  const x = partial.x ?? 500;
  const y = partial.y ?? 300;
  return {
    x,
    y,
    prevX: partial.prevX ?? x,
    prevY: partial.prevY ?? y,
    radius: partial.radius ?? 15,
    hp: partial.hp ?? 100,
    maxHp: partial.maxHp ?? 100,
    bossIndex: partial.bossIndex ?? 0,
    action: partial.action ?? "move",
    actionTicks: partial.actionTicks ?? 0,
    shotCooldownTicks: partial.shotCooldownTicks ?? 0,
    dirX: partial.dirX ?? 0,
    dirY: partial.dirY ?? 0,
    dashSpeed: partial.dashSpeed ?? 0,
    swapCooldownTicks: partial.swapCooldownTicks ?? 0,
    ...partial,
  };
}

describe("visualModel 预警线、双子配色与纯状态渲染", () => {
  it("预警线胶囊的两端与宽度严格等于 telegraph，含靠墙截断时不延长或缩短", () => {
    const fullDash: TelegraphState = {
      id: 10,
      ownerId: 20,
      kind: "grok_dash",
      x1: 400,
      y1: 380,
      x2: 650,
      y2: 380,
      width: 60,
      ticksLeft: 25,
      ticksTotal: 51,
    };
    const capFull = buildTelegraphCapsule(fullDash);
    expect(capFull.x1).toBe(400);
    expect(capFull.y1).toBe(380);
    expect(capFull.x2).toBe(650);
    expect(capFull.y2).toBe(380);
    expect(capFull.width).toBe(60);
    expect(capFull.capRadius).toBe(30);
    expect(capFull.length).toBe(250);

    // 靠右墙截断的 Grok 红线（实际冲锋距离仅 88px，绝不延长到 250px）
    const wallClamped: TelegraphState = {
      id: 11,
      ownerId: 20,
      kind: "grok_dash",
      x1: 1060,
      y1: 380,
      x2: WALKABLE.maxX,
      y2: 380,
      width: 60,
      ticksLeft: 10,
      ticksTotal: 51,
    };
    const capWall = buildTelegraphCapsule(wallClamped);
    expect(capWall.x1).toBe(1060);
    expect(capWall.x2).toBe(WALKABLE.maxX);
    expect(capWall.width).toBe(60);
    expect(capWall.capRadius).toBe(30);
    expect(capWall.length).toBe(WALKABLE.maxX - 1060);

    // 双子换位预警线：两端严格等于两只双子位置，宽为双子直径 52
    const twinSwap: TelegraphState = {
      id: 12,
      ownerId: 30,
      kind: "gemini_swap",
      x1: 320,
      y1: 240,
      x2: 880,
      y2: 520,
      width: 52,
      ticksLeft: 27,
      ticksTotal: 54,
    };
    const capSwap = buildTelegraphCapsule(twinSwap);
    expect(capSwap.x1).toBe(320);
    expect(capSwap.y1).toBe(240);
    expect(capSwap.x2).toBe(880);
    expect(capSwap.y2).toBe(520);
    expect(capSwap.width).toBe(52);
    expect(capSwap.capRadius).toBe(26);
  });

  it("双子死掉 0 号后，剩下的 1 号仍保持紫粉 #e879f9 不变色", () => {
    const twin0 = makeEnemy({ id: 30, enemyId: "gemini_twin", bossIndex: 0, radius: 26, x: 300, y: 250 });
    const twin1 = makeEnemy({ id: 31, enemyId: "gemini_twin", bossIndex: 1, radius: 26, x: 900, y: 500 });

    const bothPlan = buildStateVisualPlan(makeBaseState({ enemies: [twin0, twin1] }), 0);
    expect(bothPlan.enemies[0]!.accentColor).toBe(TWIN_COLORS[0]); // 0 号金 #fbbf24
    expect(bothPlan.enemies[1]!.accentColor).toBe(TWIN_COLORS[1]); // 1 号紫粉 #e879f9

    // 0 号阵亡后数组里只剩 1 号（位于数组索引 0），仍必须按 bossIndex = 1 取紫粉色
    const soloPlan = buildStateVisualPlan(makeBaseState({ enemies: [twin1] }), 0);
    expect(soloPlan.enemies).toHaveLength(1);
    expect(soloPlan.enemies[0]!.bossIndex).toBe(1);
    expect(soloPlan.enemies[0]!.accentColor).toBe(0xe879f9);
    expect(getTwinColor(1)).toBe(0xe879f9);
  });

  it("只给状态、不给任何事件时，敌人、炮台、弹丸、预警线与刷怪预警全部正确解析", () => {
    const state = makeBaseState({
      enemies: [
        makeEnemy({ id: 10, enemyId: "popup_bug", radius: 15, x: 200, y: 200 }),
        makeEnemy({ id: 11, enemyId: "ad_turret", radius: 18, x: 300, y: 200, action: "move", shotCooldownTicks: 10 }),
        makeEnemy({ id: 12, enemyId: "fat_slime", radius: 24, x: 400, y: 200 }),
        makeEnemy({ id: 13, enemyId: "grok_elite", radius: 30, x: 800, y: 380, action: "rest", actionTicks: 20 }),
        makeEnemy({ id: 14, enemyId: "gemini_twin", bossIndex: 1, radius: 26, x: 900, y: 500, action: "move", shotCooldownTicks: 12 }),
      ],
      turrets: [
        { id: 40, x: 560, y: 360, prevX: 560, prevY: 360, radius: 14, slot: 3, tier: 2, ticksLeft: 300, cooldownTicks: 10, aimX: 0, aimY: 1 },
        { id: 41, x: 640, y: 360, prevX: 640, prevY: 360, radius: 14, slot: 3, tier: 4, ticksLeft: 45, cooldownTicks: 5, aimX: -1, aimY: 0 },
      ],
      projectiles: [
        { id: 50, x: 610, y: 380, prevX: 600, prevY: 380, radius: 10, kind: "whale", faction: "player", vx: 430, vy: 0, damage: 18, crit: false, tier: 1, sourceWeapon: "whale_gun", ticksLeft: 40, hitsLeft: 1, hitIds: [], returning: false },
        { id: 51, x: 700, y: 380, prevX: 710, prevY: 380, radius: 26, kind: "boomerang", faction: "player", vx: -460, vy: 0, damage: 54, crit: false, tier: 3, sourceWeapon: "boom_whale", ticksLeft: 60, hitsLeft: null, hitIds: [], returning: true },
        { id: 52, x: 560, y: 400, prevX: 560, prevY: 390, radius: 7, kind: "turret_shot", faction: "player", vx: 0, vy: 400, damage: 20, crit: false, tier: 2, sourceWeapon: "mini_turret", ticksLeft: 30, hitsLeft: 1, hitIds: [], returning: false },
        { id: 53, x: 350, y: 240, prevX: 340, prevY: 230, radius: 7, kind: "enemy_orb", faction: "enemy", vx: 190, vy: 0, damage: 9, crit: false, tier: null, sourceWeapon: null, ticksLeft: 200, hitsLeft: 1, hitIds: [], returning: false },
        { id: 54, x: 860, y: 480, prevX: 870, prevY: 490, radius: 8, kind: "enemy_star", faction: "enemy", vx: -210, vy: 0, damage: 12, crit: false, tier: null, sourceWeapon: null, ticksLeft: 200, hitsLeft: 1, hitIds: [], returning: false },
      ],
      spawnMarkers: [
        { id: 60, enemyId: "popup_bug", x: 180, y: 600, ticksLeft: 24, ticksTotal: 48 },
        { id: 61, enemyId: "grok_elite", x: 1020, y: 180, ticksLeft: 24, ticksTotal: 48 },
      ],
      telegraphs: [
        { id: 70, ownerId: 13, kind: "grok_dash", x1: 800, y1: 380, x2: 1050, y2: 380, width: 60, ticksLeft: 30, ticksTotal: 51 },
      ],
    });

    const plan = buildStateVisualPlan(state, 0.5);

    // 5 种敌人全部解析，炮台与双子开火前预警、Grok 硬直态均由状态直接得出
    expect(plan.enemies.map((e) => e.enemyId)).toEqual([
      "popup_bug", "ad_turret", "fat_slime", "grok_elite", "gemini_twin",
    ]);
    expect(plan.enemies[1]!.preFiring).toBe(true);
    expect(plan.enemies[3]!.action).toBe("rest");
    expect(plan.enemies[4]!.preFiring).toBe(true);
    expect(plan.enemies[4]!.accentColor).toBe(0xe879f9);

    // 炮台朝向与最后 1.5s 闪烁直接由状态得出
    expect(plan.turrets).toHaveLength(2);
    expect(plan.turrets[0]!.blinking).toBe(false);
    expect(plan.turrets[0]!.aimAngle).toBeCloseTo(Math.PI / 2, 5);
    expect(plan.turrets[1]!.blinking).toBe(true);
    expect(plan.turrets[1]!.aimAngle).toBeCloseTo(Math.PI, 5);

    // 弹丸全部解析，回旋鱼回程标记正确
    expect(plan.projectiles).toHaveLength(5);
    expect(plan.projectiles[1]!.kind).toBe("boomerang");
    expect(plan.projectiles[1]!.returning).toBe(true);
    expect(plan.projectiles[3]!.faction).toBe("enemy");
    expect(plan.projectiles[4]!.kind).toBe("enemy_star");

    // Boss 刷怪红叉为杂兵的 2 倍
    expect(plan.spawnMarkers[0]!.isBoss).toBe(false);
    expect(plan.spawnMarkers[1]!.isBoss).toBe(true);
    expect(plan.spawnMarkers[1]!.crossArm).toBe(plan.spawnMarkers[0]!.crossArm * 2);

    // 预警线与环绕武器直接由状态得出
    expect(plan.telegraphs).toHaveLength(1);
    expect(plan.telegraphs[0]!.x2).toBe(1050);
    expect(plan.weapons.map((w) => w.weaponId)).toEqual([
      "whale_gun", "think_ray", "boom_whale", "mini_turret",
    ]);
  });
});
