import { expect, test } from "vitest";
import type { GameEvent, GameState, InputFrame, ObstacleState, RunConfig } from "../../contract/types";
import { parseParams } from "../params";
import { GameDriver } from "../driver";
import { createFakeEngine } from "./FakeEngine";
import { addPickup } from "./geometry";
import { addShot, hitEnemy } from "./projectiles";
import { beginSweep, type Battle } from "./battle";

const idle: InputFrame = { moveX: 0, moveY: 0, pointer: null, dash: false };
const config: RunConfig = { seed: 3, lastWave: 8, shopAfterLastWave: false, levelUpEnabled: true };

function startScene(scene: Parameters<typeof createFakeEngine>[0]) {
  const engine = createFakeEngine(scene);
  const res = engine.dispatch({ type: "start_run", config });
  expect(res.ok).toBe(true);
  const events: GameEvent[] = res.ok ? [...res.events] : [];
  const state = engine.getState() as GameState;
  const run = (ticks: number, input = idle) => {
    for (let i = 0; i < ticks; i++) events.push(...engine.step(input));
  };
  return { engine, state, events, run };
}

test("pickup-emp 场景可解析并初始化充能槽与三种限时战斗掉落", () => {
  expect(parseParams("?scene=pickup-emp")).toMatchObject({ fakeEngine: true, scene: "pickup-emp", debugView: true });
  expect(parseParams("?scene=grok-rage")).toMatchObject({ fakeEngine: true, scene: "grok-rage", debugView: true });
  const { engine, state } = startScene("pickup-emp");
  expect(engine.getUiSnapshot().hud.emp).toMatchObject({ charge: 0, max: 20, waveCap: 6, radius: 180, capped: false });
  expect(state.combatDrops?.map((d) => d.kind).sort()).toEqual(["drop_bomb", "drop_heal", "drop_shield"]);
  expect(JSON.parse(JSON.stringify(state))).toEqual(state);
});

test("拾取 A：满 20 豆自动触发 EMP、4.5s 内置冷却、单波 6 次上限及磁铁联动", () => {
  const { engine, state, events, run } = startScene(null);
  state.weapons.fill(null);
  state.enemies = [];
  const battle = { state, hpMul: 1, random: () => 0.5 } as Battle;
  // 20 枚普通 xp 豆放在主角脚下，1 tick 吃满触发 EMP
  for (let i = 0; i < 20; i++) addPickup(battle, { x: state.player.x, y: state.player.y }, "xp", 1);
  run(1);
  expect(events.filter((e) => e.type === "emp_triggered")).toHaveLength(1);
  expect(state.player.empCharge).toBe(0);
  expect(state.player.empCooldownTicks).toBe(270);
  expect(state.player.empWaveTriggers).toBe(1);
  expect(state.stats.damageByWeapon).toEqual({ whale_gun: 0, think_ray: 0, boom_whale: 0, mini_turret: 0 });

  // 冷却期间吃豆不充能
  addPickup(battle, { x: state.player.x, y: state.player.y }, "gold", 1);
  run(1);
  expect(state.player.empCharge).toBe(0);

  // 磁铁叠加与拾取范围放大脉冲半径（软上限 280 -> 脉冲 250）
  state.items.big_magnet = 4;
  state.player.stats.pickupRadius = 350;
  state.player.empCooldownTicks = 0;
  for (let i = 0; i < 12; i++) addPickup(battle, { x: state.player.x, y: state.player.y }, "gold", 1);
  run(1);
  const emp2 = events.filter((e) => e.type === "emp_triggered")[1]!;
  expect(emp2.type === "emp_triggered" && emp2.radius).toBe(250);
  expect(engine.getUiSnapshot().hud.emp).toMatchObject({ max: 12, radius: 250, waveTriggers: 2 });

  // 达到 6 次上限后本波满载，不再充能
  state.player.empWaveTriggers = 6;
  state.player.empCooldownTicks = 0;
  addPickup(battle, { x: state.player.x, y: state.player.y }, "gold", 1);
  run(1);
  expect(state.player.empCharge).toBe(0);
  expect(engine.getUiSnapshot().hud.emp?.capped).toBe(true);
});

test("拾取 D：冷却液满血转充能、6s 单层护盾格挡、过载电容清弹爆破与波末不回收", () => {
  const { engine, state, events, run } = startScene("pickup-emp");
  state.weapons.fill(null);
  state.pickups = [];
  const p = state.player;
  // 1) 冷却液：残血回血，满血转 +5 充能
  p.hp = 50;
  state.combatDrops = [{ id: 901, x: p.x, y: p.y, prevX: p.x, prevY: p.y, radius: 0, kind: "drop_heal", attracted: true, ticksLeft: 200, ticksTotal: 420 }];
  run(1);
  expect(p.hp).toBe(62);
  p.hp = p.stats.maxHp;
  state.combatDrops = [{ id: 902, x: p.x, y: p.y, prevX: p.x, prevY: p.y, radius: 0, kind: "drop_heal", attracted: true, ticksLeft: 200, ticksTotal: 420 }];
  run(1);
  expect(p.empCharge).toBe(5);
  expect(events.filter((e) => e.type === "combat_drop_collected").at(-1)).toMatchObject({ kind: "drop_heal", heal: 0, empChargeGained: 5 });

  // 2) 防火墙：6s 单层护盾抵消整次敌弹伤害并发 shield_blocked，不扣血不发 player_hit
  state.combatDrops = [{ id: 903, x: p.x, y: p.y, prevX: p.x, prevY: p.y, radius: 0, kind: "drop_shield", attracted: true, ticksLeft: 200, ticksTotal: 420 }];
  run(1);
  expect(p.shieldTicks).toBe(360);
  expect(engine.getUiSnapshot().hud.shieldSecondsLeft).toBe(6);
  const battle = { state, hpMul: 1, random: () => 0.5 } as Battle;
  addShot(battle, "enemy_orb", { x: p.x, y: p.y }, 0);
  const beforeHits = events.filter((e) => e.type === "player_hit").length;
  run(1);
  expect(p.hp).toBe(p.stats.maxHp);
  expect(p.shieldTicks).toBe(0);
  expect(p.invulnTicks).toBeGreaterThan(0);
  expect(events.filter((e) => e.type === "shield_blocked")).toHaveLength(1);
  expect(events.filter((e) => e.type === "player_hit")).toHaveLength(beforeHits);

  // 3) 过载电容：清半径 160 内敌弹，不误清 200px 外敌弹
  state.projectiles = [];
  addShot(battle, "enemy_orb", { x: p.x + 100, y: p.y }, 0);
  addShot(battle, "enemy_orb", { x: p.x + 260, y: p.y }, 0);
  state.combatDrops = [{ id: 904, x: p.x, y: p.y, prevX: p.x, prevY: p.y, radius: 0, kind: "drop_bomb", attracted: true, ticksLeft: 200, ticksTotal: 420 }];
  run(1);
  expect(events.filter((e) => e.type === "combat_drop_collected").at(-1)).toMatchObject({ kind: "drop_bomb", clearedBullets: 1 });
  expect(state.projectiles.filter((s) => s.faction === "enemy")).toHaveLength(1);

  // 4) 超时过期与 wave_sweep 不回收直接淡出
  state.combatDrops = [{ id: 905, x: p.x + 400, y: p.y, prevX: p.x + 400, prevY: p.y, radius: 0, kind: "drop_heal", attracted: false, ticksLeft: 1, ticksTotal: 420 }];
  run(1);
  expect(state.combatDrops).toHaveLength(0);
  expect(events.filter((e) => e.type === "combat_drop_expired").at(-1)).toMatchObject({ id: 905, reason: "timeout" });

  state.combatDrops = [{ id: 906, x: p.x + 400, y: p.y, prevX: p.x + 400, prevY: p.y, radius: 0, kind: "drop_shield", attracted: false, ticksLeft: 300, ticksTotal: 420 }];
  const sweepEvents = beginSweep(battle, "timeout");
  expect(state.combatDrops).toHaveLength(0);
  expect(sweepEvents).toContainEqual(expect.objectContaining({ type: "combat_drop_expired", id: 906, reason: "wave_sweep" }));
});

test("Grok 狂暴场景：半血二段折返连冲、战斧重砸圆圈预警与飞斧三连弧弹", () => {
  const { engine, state, events, run } = startScene("grok-rage");
  state.weapons.fill(null);
  expect(events.some((e) => e.type === "grok_enraged")).toBe(true);
  expect(engine.getUiSnapshot().hud.bosses[0]?.grokEnraged).toBe(true);
  let sawCircleSlam = false;
  for (let i = 0; i < 420; i++) {
    run(1);
    if (state.telegraphs.some((t) => t.kind === "grok_slam" && t.shape === "circle" && t.width === 270)) {
      sawCircleSlam = true;
    }
  }
  expect(events.filter((e) => e.type === "boss_dashed" && e.enemyId === "grok_elite").length).toBeGreaterThanOrEqual(2);
  expect(sawCircleSlam).toBe(true);
  expect(events.some((e) => e.type === "boss_skill_triggered" && e.skill === "grok_slam")).toBe(true);
  expect(events.some((e) => e.type === "boss_skill_triggered" && e.skill === "grok_wave")).toBe(true);
});

test("Gemini 双子回调 3600 HP，成神期金紫分工、星雷换位与三连陨星", () => {
  const { state, events, run } = startScene("gemini-cycle");
  state.weapons.fill(null);
  let sawMines = false;
  let sawMeteor = false;
  for (let i = 0; i < 720; i++) {
    run(1);
    if ((state.starMines?.length ?? 0) === 4) sawMines = true;
    if (state.telegraphs.filter((t) => t.kind === "twin_meteor" && t.shape === "circle" && t.width === 136).length === 3) {
      sawMeteor = true;
    }
  }
  const twins = state.enemies.filter((e) => e.enemyId === "gemini_twin");
  expect(twins.map((t) => t.maxHp)).toEqual([3600, 3600]);
  expect(sawMines).toBe(true);
  expect(events.filter((e) => e.type === "star_mine_detonated").length).toBeGreaterThanOrEqual(4);
  expect(sawMeteor).toBe(true);
  expect(events.some((e) => e.type === "boss_skill_triggered" && e.skill === "twin_meteor")).toBe(true);
});

test("GPT 二阶段：老墙脉冲引爆、合规审查扫射光束、护卫召唤与 v_clamp 阵型", () => {
  const { state, events, run } = startScene("gpt-rage");
  state.weapons.fill(null);
  let sawBeam = false;
  let sawBeamWarn = false;
  let sawWallCharge = false;
  for (let i = 0; i < 1050; i++) {
    run(1);
    if (state.telegraphs.some((t) => t.kind === "gpt_audit_beam" && typeof t.sweepAngleRad === "number")) sawBeamWarn = true;
    if ((state.beams?.length ?? 0) > 0) sawBeam = true;
    if (state.obstacles?.some((w) => (w.detonateTicks ?? 0) > 0)) sawWallCharge = true;
  }
  expect(events.some((e) => e.type === "boss_skill_triggered" && e.skill === "gpt_summon")).toBe(true);
  expect(sawWallCharge).toBe(true);
  expect(events.some((e) => e.type === "obstacle_charge_started")).toBe(true);
  expect(events.some((e) => e.type === "obstacle_broken" && e.reason === "detonated")).toBe(true);
  expect(sawBeamWarn).toBe(true);
  expect(sawBeam).toBe(true);
  expect(events.some((e) => e.type === "gpt_wall_warned" && e.formation === "v_clamp")).toBe(true);

  // Boss 死亡立即清空扫射光束与充能墙
  const boss = state.enemies.find((e) => e.enemyId === "gpt_boss")!;
  state.beams = [{
    id: 999, ownerId: boss.id, enemyId: "gpt_boss", kind: "gpt_audit_beam",
    x: boss.x, y: boss.y, angle: 0, startAngle: -0.5, endAngle: 0.5, length: 520, width: 24, damage: 16, ticksLeft: 30, ticksTotal: 66,
  }];
  const battle = { state, hpMul: 1, random: () => 0.5 } as Battle;
  hitEnemy(battle, boss, 99999, false, "think_ray", 4, events);
  expect(state.beams).toEqual([]);
});

test("GameDriver 在 v6 关键事件时突破 15Hz 节流立刻刷新快照", () => {
  const engine = createFakeEngine("pickup-emp");
  const driver = new GameDriver({
    engine,
    takeInput: () => idle,
    onFrame() {},
  });
  driver.dispatch({ type: "start_run", config });
  const state = engine.getState() as GameState;
  state.weapons.fill(null);
  state.pickups = [];
  state.combatDrops = [{
    id: 777, x: state.player.x, y: state.player.y, prevX: state.player.x, prevY: state.player.y,
    radius: 0, kind: "drop_shield", attracted: true, ticksLeft: 300, ticksTotal: 420,
  }];
  driver.frame(0);
  // 仅隔 17ms（远小于 66.7ms 常规 15Hz 间隔），拾取护盾必须立刻刷新快照
  driver.frame(17);
  expect(driver.getSnapshot().hud.shieldSecondsLeft).toBe(6);
});
