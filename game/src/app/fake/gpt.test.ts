import { expect, test } from "vitest";
import type { GameEvent, GameState, ObstacleState } from "../../contract/types";
import { createFakeEngine } from "./FakeEngine";
import { beginSweep, type Battle, waveBoss } from "./battle";
import { addShot, hitEnemy, moveProjectiles } from "./projectiles";
import { canPlace, landWalls, resolveWalls, wallDistance } from "./walls";
import { addEnemy } from "./enemies";
import { spawnNodeWarning, stepDataNode } from "./dataNode";

const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
const config = { seed: 3, lastWave: 8, shopAfterLastWave: false, levelUpEnabled: true };

function preview(scene: Parameters<typeof createFakeEngine>[0] = "gpt") {
  const engine = createFakeEngine(scene);
  const initial = engine.dispatch({ type: "start_run", config });
  if (!initial.ok) throw new Error("预览启动失败");
  const state = engine.getState() as GameState;
  state.weapons.fill(null);
  const events: GameEvent[] = [];
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) events.push(...engine.step(idle));
  };
  return { engine, state, events, initial: initial.events, run, battle: { state, hpMul: 1, random: () => 0.5 } as Battle };
}
const wall: ObstacleState = {
  id: 888, ownerId: 2, x1: 900, x2: 900, y1: 490, y2: 650, radius: 14,
  hp: 650, maxHp: 650, ticksLeft: 480, ticksTotal: 480,
};

test.each([["gpt", 1, 60, 2, 3], ["gpt-rage", 2, 51, 3, 5]] as const)(
  "%s 阶段、开火、冻结预警、落墙与后撤", (scene, phase, aim, count, shots) => {
    const { state, engine, run, events, initial } = preview(scene);
    expect(engine.getUiSnapshot().hud?.bosses[0]?.gptPhase).toBe(phase);
    run(108);
    expect(engine.getUiSnapshot().hud).toMatchObject({ wave: 8, lastWave: 8, bosses: [{ gptPhase: phase }] });
    expect(state.projectiles).toHaveLength(shots);
    expect(state.projectiles.every(p => p.sourceEnemy === "gpt_boss" && p.radius === 8)).toBe(true);
    expect(state.projectiles.map(p => Math.round(Math.hypot(p.vx, p.vy)))).toEqual(Array(shots).fill(phase === 1 ? 205 : 220));
    run(84);
    expect(state.telegraphs).toHaveLength(count);
    const markers = structuredClone(state.telegraphs);
    expect(markers[0]).toMatchObject({ kind: "gpt_wall", ticksLeft: aim, width: 28 });
    state.enemies[0]!.hp = 4400;
    run(aim - 1);
    expect(state.obstacles).toHaveLength(0);
    run(1);
    expect(state.obstacles).toHaveLength(count);
    expect(state.telegraphs).toHaveLength(0);
    expect(state.enemies[0]).toMatchObject({ action: "rest", actionTicks: 72, gptPhase: 2 });
    expect([...initial, ...events].filter(e => e.type === "gpt_phase_changed")).toHaveLength(1);
    expect(events.filter(e => e.type === "obstacle_spawned")).toHaveLength(count);
    state.obstacles!.forEach((w, i, walls) => {
      const { x1, x2, y1, y2 } = markers[i]!;
      expect(w).toMatchObject({ x1, x2, y1, y2, hp: 650, maxHp: 650, radius: 14, ticksLeft: 480 });
      expect(Math.hypot(x2 - x1, y2 - y1)).toBeCloseTo(160);
      expect(canPlace(w, walls.slice(0, i))).toBe(true);
    });
    run(72);
    expect(state.enemies[0]).toMatchObject({ action: "aim", actionTicks: 57, bossSkill: "gpt_audit_beam" });
    run(57 + 66);
    expect(state.enemies[0]).toMatchObject({ action: "move", actionTicks: 192 });
    run(192);
    expect(events.filter(e => e.type === "gpt_wall_warned").map(e => e.formation)).toEqual(["shield", "intercept"]);
    run(216);
    // 第 2 轮预警时因已进二阶段，最老 2 段墙触发条款脉冲引爆（detonated），其余到期（expired）
    expect(events.filter(e => e.type === "obstacle_broken" && e.reason === "detonated")).toHaveLength(2);
    expect(events.filter(e => e.type === "obstacle_broken" && e.reason === "expired")).toHaveLength(count - 2);
  });

test("墙距与留边取等，交叉拒绝，节点距中心线至少 160", () => {
  expect(canPlace({ ...wall, x1: 162, x2: 162 }, [])).toBe(true);
  expect(canPlace({ ...wall, x1: 161, x2: 161 }, [])).toBe(false);
  expect(canPlace({ ...wall, x1: 995, x2: 995 }, [wall])).toBe(true);
  expect(canPlace({ ...wall, x1: 994, x2: 994 }, [wall])).toBe(false);
  expect(canPlace({ x1: 700, y1: 570, x2: 1100, y2: 570 }, [wall])).toBe(false);
  const { state, battle, events } = preview();
  state.obstacles = [wall];
  spawnNodeWarning(battle, events, { x: 1059, y: 570 });
  expect(state.dataNode).toBeNull();
  spawnNodeWarning(battle, events, { x: 1060, y: 570 });
  expect(state.dataNode).not.toBeNull();
});

test("落地防夹、滑动与冲刺穿过后推出，不伤玩家", () => {
  const { state, events } = preview();
  Object.assign(state.player, { x: 900, y: 570, prevX: 900, prevY: 570 });
  state.telegraphs = [{ ...wall, kind: "gpt_wall", width: 28 }];
  const p = state.player;
  landWalls(state, 2, 5, events);
  expect(wallDistance(p, wall)).toBeCloseTo(36);
  Object.assign(p, { x: 899, y: 578, prevX: 880 });
  resolveWalls(state, events, false);
  expect([p.x, p.y]).toEqual([874, 578]);
  Object.assign(p, { prevX: 899, x: 905, dashTicks: 1 });
  resolveWalls(state, events, true);
  expect(p.x).toBe(905);
  p.dashTicks = 0;
  resolveWalls(state, events, false);
  expect(p.x).toBe(926);
  expect(p.hp).toBe(80);
  expect(events.filter(e => e.type === "obstacle_crossed")).toHaveLength(1);
});

test("炮弹格挡，敌弹穿透，回旋鱼每航段一次，打碎独立掉落", () => {
  const { state, events, battle } = preview();
  Object.assign(state.player, { x: 900, y: 570 });
  state.obstacles = [{ ...wall }];
  for (const kind of ["whale", "turret_shot", "boomerang", "enemy_orb"] as const) {
    addShot(battle, kind, state.player, 0).damage = 200;
  }
  moveProjectiles(battle, events);
  expect(state.projectiles.map(p => p.kind)).toEqual(["boomerang", "enemy_orb"]);
  expect(state.obstacles[0]!.hp).toBe(50);
  moveProjectiles(battle, events);
  expect(state.obstacles[0]!.hp).toBe(50);
  addShot(battle, "whale", state.player, 0).damage = 50;
  moveProjectiles(battle, events);
  expect(state.obstacles).toHaveLength(0);
  expect(events.slice(-2).map(e => e.type)).toEqual(["obstacle_hit", "obstacle_broken"]);
  expect(state.pickups).toMatchObject([{ kind: "gold", value: 2 }]);
  expect(state.stats).toMatchObject({ kills: 0, wallsDestroyed: 1 });
});

test("死亡与吸豆均移除墙和预警，墙不另给奖励", () => {
  const { state, events, battle } = preview();
  state.obstacles = [{ ...wall }];
  hitEnemy(battle, state.enemies[0]!, 8800, false, "think_ray", 4, events);
  expect(state.obstacles).toHaveLength(0);
  expect(state.pickups).toHaveLength(12);
  expect(state.stats.killsByEnemy.gpt_boss).toBe(1);
  state.obstacles = [{ ...wall }];
  expect(beginSweep(battle, "timeout")[0]).toMatchObject({ type: "obstacle_broken", reason: "wave_sweep" });
  expect(state.obstacles).toHaveLength(0);
});

test("八波布局和击杀、存活结算", () => {
  expect(Array.from({ length: 8 }, (_, i) => waveBoss(i + 1)))
    .toEqual([null, null, null, "grok_elite", null, "gemini_twin", null, "gpt_boss"]);
  expect(preview("victory").engine.getUiSnapshot().result).toMatchObject({
    waveReached: 8, clearReason: "bosses_dead", gptKills: 1, shardsEarned: 288, shardBreakdown: { gpt: 60 },
  });
  expect(preview("victory-timeout").engine.getUiSnapshot().result).toMatchObject({
    waveReached: 8, clearReason: "timeout", gptKills: 0, shardsEarned: 228, shardBreakdown: { gpt: 0 },
  });
});

test("从标题贯通八波与七次商店，双子按精英波计时，GPT 击杀后立即吸豆", () => {
  const { engine, state, run, events } = preview(null);
  state.player.stats.maxHp = state.player.hp = 100000;
  const shops: number[] = [];
  const spawns: string[] = [];
  for (let tick = 0; tick < 9000 && state.phase !== "victory"; tick++) {
    if (state.phase === "shop") {
      shops.push(state.wave.wave);
      expect(engine.dispatch({ type: "leave_shop" }).ok).toBe(true);
    } else if (state.phase === "levelup") {
      expect(engine.dispatch({ type: "choose_upgrade", index: 0 }).ok).toBe(true);
    } else {
      const first = events.length;
      run(1);
      for (const event of events.slice(first)) {
        if (event.type === "enemy_spawned" && event.enemyId === waveBoss(state.wave.wave)) {
          const boss = state.enemies.find(e => e.id === event.id)!;
          spawns.push(`${state.wave.wave}:${boss.enemyId}`);
          if (boss.enemyId === "gemini_twin") expect(boss.hp).toBe(3600);
          if (boss.enemyId === "gemini_twin" || boss.enemyId === "gpt_boss") boss.hp = 0;
        }
      }
    }
  }
  expect(shops).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(spawns).toEqual(["4:grok_elite", "6:gemini_twin", "6:gemini_twin", "8:gpt_boss"]);
  const clears = events.filter(e => e.type === "wave_cleared");
  expect(clears[5]).toMatchObject({ wave: 6, reason: "timeout" });
  expect(clears[7]).toMatchObject({ wave: 8, reason: "bosses_dead" });
  expect(engine.getUiSnapshot().phase).toBe("victory");
});

test("达上限先移除最早一段，暂停冻结墙寿命，重开清空", () => {
  const { state, events, engine, run } = preview();
  state.obstacles = Array.from({ length: 5 }, (_, i) => ({ ...wall, id: 100 + i }));
  state.telegraphs = [{ ...wall, kind: "gpt_wall", width: 28 }];
  landWalls(state, 2, 5, events);
  expect(events[0]).toMatchObject({ type: "obstacle_broken", id: 100, reason: "replaced" });
  expect(state.obstacles).toHaveLength(5);
  expect(engine.dispatch({ type: "pause" }).ok).toBe(true);
  run(10);
  expect(state.obstacles[0]!.ticksLeft).toBe(480);
  expect(engine.dispatch({ type: "start_run", config }).ok).toBe(true);
  expect(engine.getState().obstacles).toEqual([]);
});

test.each([1, 600])("GPT 与玩家同 tick 致死，剩余 %i tick 时保底胜利", ticksLeft => {
  const { state, battle, run, events, engine } = preview(null);
  Object.assign(state.wave, { wave: 8, bossesExpected: 1, ticksLeft });
  const boss = addEnemy(battle, "gpt_boss", { x: 1100, y: 570 });
  boss.hp = state.player.hp = 1;
  addShot(battle, "whale", boss, 0);
  addShot(battle, "enemy_orb", state.player, 0).sourceEnemy = "gpt_boss";
  run(1);
  expect(state.phase).toBe("wave_sweep");
  expect(state.player.hp).toBe(1);
  expect(events.filter(e => e.type === "player_hit")).toMatchObject([{ hp: 1 }]);
  expect(state.stats.killedBy).toBeNull();
  expect(events.some(e => e.type === "player_died")).toBe(false);
  run(state.wave.sweepTicksLeft);
  expect(engine.getUiSnapshot().result).toMatchObject({ killedBy: null, clearReason: "bosses_dead", gptKills: 1 });
});

test.each([false, true])("正对墙杂兵绕端点追击，横墙 %s", horizontal => {
  const { state, battle, run } = preview("gpt");
  Object.assign(state.player, { x: 900, y: 570 });
  state.enemies = [];
  const barrier = horizontal ? { ...wall, x1: 820, x2: 980, y1: 670, y2: 670 } : { ...wall, x1: 1000, x2: 1000 };
  state.obstacles = [barrier];
  const mob = addEnemy(battle, "popup_bug", horizontal ? { x: 900, y: 770 } : { x: 1100, y: 570 });
  for (let i = 0; i < 240; i++) {
    run(1);
    expect(wallDistance(mob, barrier)).toBeGreaterThanOrEqual(29 - 1e-6);
    if (Math.hypot(mob.x - 900, mob.y - 570) < 35) return;
  }
  throw new Error(`杂兵未绕过墙 ${mob.x},${mob.y}`);
});

test.each([890, 910].flatMap(prevX => [-1e-7, 0, 1e-7].map(offset => ({ prevX, offset }))))(
  "冲刺从 $prevX 收招距中心线有向偏移 $offset，穿越事件与落侧一致", ({ prevX, offset }) => {
    const { state, events } = preview();
    Object.assign(state.player, { x: 900, y: 570 });
    state.obstacles = [{ ...wall }];
    const dir = Math.sign(900 - prevX);
    Object.assign(state.player, { prevX, x: 900 + dir * offset, dashTicks: 0 });
    resolveWalls(state, events, true);
    const crossed = offset >= 0;
    expect(state.player.x).toBe(900 + dir * (crossed ? 26 : -26));
    expect(events.filter(e => e.type === "obstacle_crossed")).toHaveLength(crossed ? 1 : 0);
  });

test("12 个候选均不合法时不回填中心，下一 tick 重新采样", () => {
  const { state, battle, events } = preview(null);
  // 西北角附近无异区可达锚点，强制走 12 次回退。
  Object.assign(state.player, { x: 52, y: 68 });
  Object.assign(battle, { mode: "normal", random: () => 0 });
  Object.assign(state.wave, { wave: 8, ticksLeft: 500 });
  state.obstacles = [{ ...wall, x1: 220, x2: 220, y1: 220, y2: 380 }];
  stepDataNode(battle, events);
  expect(state.dataNode).toBeNull();
  expect(events).toEqual([]);
  battle.random = () => 0.5;
  stepDataNode(battle, events);
  expect(state.dataNode).toMatchObject({ x: 1500, y: 960 });
});

test("未击杀 GPT 时致死弹仍正常归因", () => {
  const { state, battle, run, events, engine } = preview(null);
  Object.assign(state.wave, { wave: 8, bossesExpected: 1 });
  addEnemy(battle, "gpt_boss", { x: 1100, y: 570 });
  state.player.hp = 1;
  addShot(battle, "enemy_orb", state.player, 0).sourceEnemy = "gpt_boss";
  run(1);
  expect(events.filter(e => e.type === "player_hit")).toMatchObject([{ hp: 0 }]);
  expect(state.phase).toBe("gameover");
  expect(engine.getUiSnapshot().result?.killedBy?.enemyId).toBe("gpt_boss");
});
