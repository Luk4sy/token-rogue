import { expect, test } from "vitest";
import type { GameEvent, GameState, InputFrame, ObstacleState, RunConfig } from "../../contract/types";
import { parseParams } from "../params";
import { GameDriver } from "../driver";
import { createFakeEngine } from "./FakeEngine";
import { addPickup, dist, walkableSight } from "./geometry";
import { addShot, hitEnemy } from "./projectiles";
import { beginSweep, type Battle } from "./battle";
import { updateGptPhase } from "./gpt";
import { addEnemy } from "./enemies";
import { addCombatDrop, combatDropKind } from "./pickups";
import { ENEMIES, ITEMS } from "./catalog";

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
  expect(engine.getUiSnapshot().stats.empChargeEfficiencyPct).toBe(60);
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
  for (let i = 0; i < 1100; i++) {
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

function barrier(x: number, id: number): ObstacleState {
  return { id, ownerId: 2, x1: x, x2: x, y1: 490, y2: 650, radius: 14,
    hp: 1, maxHp: 650, ticksLeft: 480, ticksTotal: 480 };
}

test.each(["emp", "drop_bomb"] as const)("%s 按胶囊测距拆墙，保留新增 2 金，不伪造武器命中", kind => {
  const { state, events, run } = startScene(null);
  const battle = { state, hpMul: 1 } as Battle;
  state.weapons.fill(null);
  Object.assign(state.player, { x: 900, y: 570 });
  state.obstacles = [barrier(1050, 801), barrier(1150, 802)];
  if (kind === "emp") {
    state.player.empCharge = 19;
    addPickup(battle, state.player, "xp", 1);
  } else addCombatDrop(state, state.player, kind, events);
  run(1);
  expect(state.pickups).toMatchObject([{ kind: "gold", value: 2, x: 1050 }]);
  expect(state.obstacles).toMatchObject([{ id: 802, hp: 1 }]);
  expect(state.stats.wallsDestroyed).toBe(1);
  expect(events.filter(e => e.type === "obstacle_broken")).toMatchObject([{ id: 801, reason: "destroyed" }]);
  expect(events.some(e => e.type === "enemy_hit" || e.type === "obstacle_hit")).toBe(false);
});

test.each([1, 600])("W8 剩 %i tick，电容击杀当帧优先过波", ticksLeft => {
  const { state, events, run } = startScene(null);
  state.weapons.fill(null);
  Object.assign(state.wave, { wave: 8, bossesExpected: 1, ticksLeft });
  Object.assign(state.player, { x: 900, y: 570 });
  const boss = addEnemy({ state } as Battle, "gpt_boss", { x: 1100, y: 570 });
  boss.hp = 1;
  addCombatDrop(state, state.player, "drop_bomb", events);
  run(1);
  expect(events.filter(e => e.type === "wave_cleared")).toMatchObject([{ reason: "bosses_dead" }]);
  expect(state.phase).toBe("wave_sweep");
  expect(state.pickups.reduce((sum, q) => sum + q.value, 0)).toBe(120);
  expect(state.stats.killsByEnemy.gpt_boss).toBe(1);
  expect(events.some(e => e.type === "enemy_hit")).toBe(false);
});

test("GPT 二阶段首轮即扫射，护卫与引爆预警可从 HUD 读取", () => {
  const { state, run, engine, events } = startScene("gpt-rage");
  state.weapons.fill(null);
  const skill = () => engine.getUiSnapshot().hud.bosses[0]?.activeSkill;
  expect(skill()).toBe("gpt_summon");
  const boss = state.enemies[0]!;
  expect(state.spawnMarkers.map(m => [m.x, Math.abs(m.y - boss.y), m.ticksLeft])).toEqual([[boss.x, 180, 48], [boss.x, 180, 48]]);
  expect(state.spawnMarkers[0]!.y + state.spawnMarkers[1]!.y).toBeCloseTo(2 * boss.y);
  run(48);
  expect(skill()).not.toBe("gpt_summon");
  run(192 + 51 + 72 - 48);
  expect(skill()).toBe("gpt_audit_beam");
  expect(state.telegraphs[0]).toMatchObject({ kind: "gpt_audit_beam", ticksLeft: 57 });
  run(57);
  expect(state.beams).toHaveLength(1);
  expect(state.beams![0]!.ticksLeft).toBe(66);
  expect(state.beams![0]!.angle).toBe(state.beams![0]!.startAngle);
  run(65);
  expect(state.beams![0]!.angle).toBeCloseTo(state.beams![0]!.endAngle);
  run(1);
  expect(state.beams).toHaveLength(0);
  run(192);
  expect(skill()).toBe("gpt_wall_pulse");
  expect(events.filter(e => e.type === "obstacle_charge_started")).toHaveLength(2);
  run(54);
  expect(skill()).not.toBe("gpt_wall_pulse");
});

test("飞斧提前 48 tick 预警，视野外不接二冲或重砸", () => {
  const { state, run, events } = startScene("grok-rage");
  state.weapons.fill(null);
  const boss = state.enemies[0]!;
  run(48);
  expect(events).toContainEqual(expect.objectContaining({ type: "boss_skill_warned", skill: "grok_wave", ticksTotal: 48 }));
  run(48);
  expect(events).toContainEqual(expect.objectContaining({ type: "boss_skill_triggered", skill: "grok_wave" }));
  for (const chain of [0, 1]) {
    Object.assign(boss, { x: state.player.x + 750, action: "dash", actionTicks: 1, dashChainLeft: chain });
    run(1);
    expect(boss.action).toBe("rest");
  }
});

test("消弹按中心距含 160 边界，星弹标明来源，零命中电容携带完整参数", () => {
  const { state, run, events } = startScene(null);
  state.weapons.fill(null);
  for (const d of [160, 160.01]) addShot({ state } as Battle, "enemy_star", { x: state.player.x + d, y: state.player.y }, 0, 1, 0);
  addCombatDrop(state, state.player, "drop_bomb", events);
  run(1);
  expect(state.projectiles).toMatchObject([{ sourceEnemy: "gemini_twin" }]);
  expect(events).toContainEqual(expect.objectContaining({ type: "combat_drop_collected", kind: "drop_bomb",
    bombRadius: 220, bombDamage: 77, hitCount: 0, clearedBullets: 1 }));
});

test("第 4 批预览默认线框，显式 art 走正式画面，磁铁按基价 24 打八折", () => {
  expect(ITEMS.big_magnet.price).toBe(19);
  for (const scene of ["grok", "gemini-cycle"]) {
    expect(parseParams("?scene=" + scene).debugView).toBe(true);
    expect(parseParams("?scene=" + scene + "&view=art").debugView).toBe(false);
  }
});

test.each([[true, 110, 45], [false, 80, 60]] as const)("冷却液概率按整表分配，低于半血 %s", (low, heal, other) => {
  const bins = { drop_heal: 0, drop_shield: 0, drop_bomb: 0 };
  for (let i = 0; i < 200; i++) bins[combatDropKind(low, (i + 0.5) / 200)]++;
  expect(bins).toEqual({ drop_heal: heal, drop_shield: other, drop_bomb: other });
});

test("护卫预警结束当帧 HUD 切回充能墙，不等 15 Hz 刷新", () => {
  const engine = createFakeEngine("gpt-rage");
  const driver = new GameDriver({ engine, takeInput: () => idle, onFrame() {} });
  driver.dispatch({ type: "start_run", config });
  const state = engine.getState() as GameState;
  state.weapons.fill(null);
  const boss = state.enemies[0]!;
  state.obstacles = [{ ...barrier(1050, 803), ownerId: boss.id, detonateTicks: 54, detonateTotal: 54 }];
  for (const marker of state.spawnMarkers) marker.ticksLeft = 1;
  expect(driver.getSnapshot().hud.bosses[0]?.activeSkill).toBe("gpt_summon");
  driver.frame(0);
  driver.frame(17);
  expect(driver.getSnapshot().hud.bosses[0]?.activeSkill).toBe("gpt_wall_pulse");
});

test("拾取 EMP 末帧同时击杀与受致命弹，保底 1 血且不伪造武器事件", () => {
  const { state, events, run } = startScene(null);
  const battle = { state, hpMul: 1 } as Battle;
  state.weapons.fill(null);
  Object.assign(state.wave, { wave: 8, bossesExpected: 1, ticksLeft: 1 });
  Object.assign(state.player, { x: 900, y: 570 });
  const boss = addEnemy(battle, "gpt_boss", { x: 1020, y: 570 });
  state.player.hp = boss.hp = 1;
  state.player.empCharge = 19;
  addPickup(battle, state.player, "xp", 1);
  addShot(battle, "enemy_orb", state.player, 0).sourceEnemy = "gpt_boss";
  run(1);
  expect(state.wave.clearReason).toBe("bosses_dead");
  expect(state.player.hp).toBe(1);
  expect(state.stats.killedBy).toBeNull();
  expect(events.filter(e => e.type === "player_hit")).toMatchObject([{ hp: 1 }]);
  expect(events.some(e => e.type === "enemy_hit" || e.type === "obstacle_hit")).toBe(false);
});

test("GPT 夹角墙朝玩家到 Boss 方向，两翼以 45° 分开且预警先于落地", () => {
  const { state, events, run } = startScene("gpt-rage");
  state.weapons.fill(null);
  const boss = state.enemies[0]!;
  Object.assign(boss, { wallFormation: "v_clamp", actionTicks: 1 });
  state.player.facingX = -1;
  run(1);
  const lines = state.telegraphs.filter(t => t.kind === "gpt_wall");
  expect(lines).toHaveLength(3);
  expect(lines.map(t => t.ticksLeft)).toEqual([51, 51, 51]);
  expect(lines[0]!.x1).toBeCloseTo(state.player.x + 150);
  expect(lines.slice(1).map(t => Math.sign(t.x2 - t.x1))).toEqual([-1, 1]);
  for (const t of lines.slice(1)) expect(Math.abs(t.x2 - t.x1)).toBeCloseTo(Math.abs(t.y2 - t.y1));
  run(50);
  expect(state.obstacles).toHaveLength(0);
  run(1);
  expect(events.filter(e => e.type === "obstacle_spawned").map(e => e.telegraphId)).toEqual(lines.map(t => t.id));
});

test("磁铁 0～5 层，购买当帧总效率与满能阈值同步，单件仍为 15%", () => {
  const { state, engine } = startScene("shop-full");
  for (const [i, max] of [20, 17, 15, 13, 12, 12].entries()) {
    if (i) {
      state.shop!.cards[2].sold = false;
      expect(engine.dispatch({ type: "buy_card", index: 2 }).ok).toBe(true);
    }
    const snap = engine.getUiSnapshot();
    expect(snap.stats.empChargeEfficiencyPct).toBe(Math.min(i, 4) * 15);
    expect(snap.hud.emp?.max).toBe(max);
    expect(snap.shop?.cards[2].statLines).toContainEqual(expect.objectContaining({ label: "充能效率", value: "+15%" }));
  }
});

function guardScene(px: number, py: number, x: number, y: number) {
  const scene = startScene("gpt");
  const { state } = scene;
  state.weapons.fill(null);
  Object.assign(state.player, { x: px, y: py, invulnTicks: 120 });
  Object.assign(state.enemies[0]!, { x, y, hp: 4400 });
  return scene;
}

function checkGuard(state: GameState, marker: GameState["spawnMarkers"][number]) {
  const box = walkableSight(state.player);
  expect(marker.summonerId).toBe(state.enemies[0]!.id);
  expect(marker.ticksLeft).toBe(48);
  expect(marker.x).toBeGreaterThanOrEqual(box.minX);
  expect(marker.x).toBeLessThanOrEqual(box.maxX);
  expect(marker.y).toBeGreaterThanOrEqual(box.minY);
  expect(marker.y).toBeLessThanOrEqual(box.maxY);
  expect(dist(marker, state.player)).toBeGreaterThanOrEqual(180);
}

test.each([
  [900, 570, 1300, 840], [900, 570, 1440, 890],
  [52, 68, 52, 68], [2948, 68, 2948, 68],
  [52, 1852, 52, 1852], [2948, 1852, 2948, 1852],
])("玩家(%i,%i) GPT(%i,%i) 护卫不出框、不重叠，48 tick 后按红叉生成", (px, py, x, y) => {
  const { state, events, run } = guardScene(px, py, x, y);
  run(1);
  const markers = structuredClone(state.spawnMarkers);
  expect(markers).toHaveLength(2);
  for (const m of markers) {
    checkGuard(state, m);
    expect(events).toContainEqual({ type: "spawn_warned", markerId: m.id, enemyId: m.enemyId, x: m.x, y: m.y });
  }
  expect(dist(markers[0]!, markers[1]!)).toBeGreaterThanOrEqual(ENEMIES.ad_turret.radius + ENEMIES.fat_slime.radius);
  if (x === 1300) {
    expect(markers[0]!.x).toBeCloseTo(1199.29, 2);
    expect(markers[0]!.y).toBe(890);
  }
  events.length = 0;
  run(47);
  expect(events.some(e => e.type === "enemy_spawned" || e.type === "spawn_relocated")).toBe(false);
  run(1);
  for (const m of markers) expect(events).toContainEqual(expect.objectContaining({
    type: "enemy_spawned", enemyId: m.enemyId, x: m.x, y: m.y,
  }));
});

test("玩家压住护卫红叉，显式换点保留归属并重走完整预警", () => {
  const { state, events, run } = guardScene(900, 570, 1300, 840);
  run(48);
  const { id, x, y, enemyId } = state.spawnMarkers[0]!;
  Object.assign(state.player, { x, y });
  run(1);
  const next = state.spawnMarkers.find(m => m.id === id)!;
  checkGuard(state, next);
  expect(events).toContainEqual({ type: "spawn_relocated", markerId: id, x: next.x, y: next.y });
  run(47);
  expect(events.some(e => e.type === "enemy_spawned" && e.enemyId === enemyId)).toBe(false);
  run(1);
  expect(events).toContainEqual(expect.objectContaining({ type: "enemy_spawned", enemyId, x: next.x, y: next.y }));
});

test.each([210, 2000])("护卫候选被半径 %i 的墙封锁，同距优先左角，无解跳过", radius => {
  const { state, events } = guardScene(900, 570, 900, 570);
  state.obstacles = [{ ...barrier(900, 999), radius, hp: 650 }];
  const id = state.nextEntityId;
  updateGptPhase({ state } as Battle, state.enemies[0]!, events);
  if (radius === 210) {
    expect(state.spawnMarkers.map(m => [m.x, m.y])).toEqual([[360, 250], [360, 890]]);
  } else {
    expect(state.spawnMarkers).toEqual([]);
    expect(state.nextEntityId).toBe(id);
    expect(events.some(e => e.type === "spawn_warned" || (e.type === "boss_skill_triggered" && e.skill === "gpt_summon"))).toBe(false);
  }
});

test("三连陨星落地只发一次并清除两只双子 HUD", () => {
  const { state, engine, events, run } = startScene("gemini-cycle");
  state.weapons.fill(null);
  for (let i = 0; i < 720 && !state.telegraphs.some(t => t.kind === "twin_meteor"); i++) run(1);
  const skills = () => engine.getUiSnapshot().hud.bosses.map(b => b.activeSkill);
  run(56);
  expect(skills()).toEqual(["twin_meteor", "twin_meteor"]);
  run(1);
  expect(events.filter(e => e.type === "boss_skill_triggered" && e.skill === "twin_meteor")).toMatchObject([{ count: 3 }]);
  expect(skills()).not.toContain("twin_meteor");
});

test.each([[2, 62.5], [1, 50]])("超频剩余 %i tick，EMP 事件与墙体扣血均为 %f", (ticks, damage) => {
  const { state, events, run } = startScene(null);
  state.weapons.fill(null);
  Object.assign(state.player, { empCharge: 19, overclockTicks: ticks, overclockTotal: 480 });
  Object.assign(state.player, { x: 900, y: 570 });
  state.obstacles = [{ ...barrier(1050, 999), hp: 650 }];
  addPickup({ state } as Battle, state.player, "xp", 1);
  run(1);
  expect(events.find(e => e.type === "emp_triggered")).toMatchObject({ damage });
  expect(state.obstacles[0]!.hp).toBe(650 - damage);
});

test("波末护盾计时与 HUD 同帧清零", () => {
  const { state, engine, run } = startScene(null);
  Object.assign(state.player, { shieldTicks: 360, shieldTotal: 360 });
  state.wave.ticksLeft = 1;
  run(1);
  expect(state.player).toMatchObject({ shieldTicks: 0, shieldTotal: 0 });
  expect(engine.getUiSnapshot().hud.shieldSecondsLeft).toBe(0);
});
