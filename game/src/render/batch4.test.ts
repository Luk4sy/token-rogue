import { readFileSync } from "node:fs";
import { Texture } from "pixi.js";
import { expect, it, vi } from "vitest";
import type { GameEvent, GameState, TelegraphState } from "../contract/types";
import { CombatFx, dropAlpha } from "./combatFx";
import { Hazards } from "./hazards";
import { PartAtlas } from "./partAtlas";
import { nearDanger } from "./danger";

const point = { x: 300, y: 250 };
function setup() {
  const state = {
    runId: 1,
    phase: "playing",
    player: { radius: 12 },
    telegraphs: [],
    projectiles: [],
    enemies: [],
  } as unknown as GameState;
  const fx = new CombatFx();
  const draw = (...events: GameEvent[]) => fx.update({ state, events, alpha: 0.5, deltaMs: 50 }, 300, 250);
  return { state, fx, draw };
}

it("限时道具按位置插值，倒计时闪烁，超时消失且吸豆只留淡影", () => {
  const { state, fx, draw } = setup();
  draw();
  expect(fx.drops.getLocalBounds().width).toBe(0);
  expect(dropAlpha(121)).toBe(1);
  expect(dropAlpha(120)).toBeLessThan(1);
  for (const kind of ["drop_heal", "drop_shield", "drop_bomb"] as const) {
    state.combatDrops = [
      { kind, id: 7, ...point, prevX: 280, prevY: 250, ticksLeft: 70, ticksTotal: 420, attracted: true, radius: 0 },
    ];
    draw();
    const bounds = fx.drops.getLocalBounds();
    expect((bounds.minX + bounds.maxX) / 2).toBeCloseTo(290, 0);
    state.combatDrops = [];
    draw({ type: "combat_drop_expired", kind, id: 7, ...point, reason: "timeout" });
    expect(fx.drops.getLocalBounds().width).toBe(0);
    draw({ type: "combat_drop_expired", kind, id: 7, ...point, reason: "wave_sweep" });
    expect(fx.drops.getLocalBounds().width).toBeGreaterThan(0);
    for (let i = 0; i < 4; i++) draw();
    expect(fx.drops.getLocalBounds().width).toBe(0);
  }
});

it("护盾由快照恢复、单层刷新，破盾冻结且重开无残留", () => {
  const { state, fx, draw } = setup();
  state.player.shieldTicks = 120;
  draw();
  const size = fx.shield.getLocalBounds().width;
  expect(size).toBeGreaterThan(100);
  state.player.shieldTicks = 360;
  draw({ type: "combat_drop_collected", kind: "drop_shield", id: 1, ...point, shieldSec: 6 });
  expect(fx.shield.getLocalBounds().width).toBe(size);
  state.player.shieldTicks = 0;
  draw({ type: "shield_blocked", blockedDamage: 8, ...point });
  const width = fx.shield.getLocalBounds().width;
  expect(width).toBeGreaterThan(0);
  state.phase = "paused";
  for (let i = 0; i < 8; i++) draw();
  expect(fx.shield.getLocalBounds().width).toBe(width);
  state.runId++;
  draw();
  expect(fx.shield.getLocalBounds().width).toBe(0);
  expect(fx.waves.getLocalBounds().width).toBe(0);
});

it.each([0, 3])("无武器命中事件时 EMP 与电容按事件半径绘制，切波清除旧特效（命中 %i）", (hitCount) => {
  const { fx, draw } = setup();
  const emp = {
    type: "emp_triggered",
    ...point,
    radius: 238,
    damage: 45,
    waveTriggers: 1,
    waveCap: 6,
    hitCount,
  } as const;
  draw(emp);
  expect(fx.waves.getLocalBounds().width).toBeCloseTo(477.5, 0);
  const circle = vi.spyOn(fx.waves, "circle");
  draw(
    emp,
    { type: "wave_started", wave: 4 },
    {
      type: "combat_drop_collected",
      id: 8,
      ...point,
      kind: "drop_bomb",
      bombRadius: 212,
      bombDamage: 70,
      clearedBullets: 3,
      hitCount,
    },
  );
  expect(circle).not.toHaveBeenCalledWith(300, 250, 238);
  expect(circle).toHaveBeenCalledWith(300, 250, 212);
  draw();
  expect(circle).toHaveBeenCalledWith(300, 250, 160 * (1 - (1 - 50 / 310) ** 3));
  for (let i = 0; i < 8; i++) draw();
  expect(fx.waves.getLocalBounds().width).toBe(0);
});

const tele: TelegraphState = {
  id: 10,
  ownerId: 3,
  kind: "grok_slam",
  shape: "circle",
  x1: 300,
  y1: 250,
  x2: 300,
  y2: 250,
  width: 270,
  ticksLeft: 24,
  ticksTotal: 48,
};
it("重砸与陨星按实际直径绘制，星雷沿法线标出双向出口，快照清空不残留", () => {
  const { state } = setup();
  const hazard = new Hazards(null);
  const circle = vi.spyOn(hazard.edge, "circle");
  state.telegraphs = [tele, { ...tele, id: 11, kind: "twin_meteor", width: 136, x1: 500, x2: 500 }];
  hazard.update(state);
  expect(circle).toHaveBeenCalledWith(300, 250, 135);
  expect(circle).toHaveBeenCalledWith(500, 250, 68);
  state.telegraphs = [];
  state.starMines = [{ id: 2, ownerId: 3, ...point, radius: 12, normalX: 0, normalY: 1, ticksLeft: 15, ticksTotal: 30 }];
  hazard.update(state);
  const box = hazard.edge.getLocalBounds();
  expect(box.height).toBeGreaterThan(box.width);
  state.starMines = [];
  hazard.update(state);
  expect(hazard.edge.getLocalBounds().width).toBe(0);
});

it.each([-1, 1])("审查扇区遵循方向 %i，光束按当前角度、实际宽度和端帽绘制，消失时隐藏刀芯", (sign) => {
  const { state } = setup();
  const atlas = new PartAtlas(JSON.parse(readFileSync("public/assets/surge/surge.json", "utf8")), Texture.WHITE.source);
  const hazard = new Hazards(atlas);
  state.telegraphs = [
    { ...tele, kind: "gpt_audit_beam", shape: "capsule", x2: 820, width: 24, sweepAngleRad: (sign * Math.PI) / 3 },
  ];
  hazard.update(state);
  const area = hazard.floor.getLocalBounds();
  expect(sign === 1 ? area.maxY > 690 : area.minY < -190).toBe(true);
  state.telegraphs = [];
  state.beams = [
    {
      id: 3,
      ownerId: 9,
      enemyId: "gpt_boss",
      kind: "gpt_audit_beam",
      ...point,
      angle: (sign * Math.PI) / 2,
      startAngle: 0,
      endAngle: (sign * Math.PI) / 2,
      length: 520,
      width: 24,
      damage: 16,
      ticksTotal: 66,
      ticksLeft: 1,
    },
  ];
  hazard.update(state);
  const box = hazard.edge.getLocalBounds();
  expect(box.width).toBeCloseTo(24);
  expect(box.height).toBeCloseTo(544);
  expect(hazard.cores.children[2]!.y).toBeCloseTo(250 + 520 * sign);
  expect(nearDanger({ state, events: [], alpha: 1, deltaMs: 16 }, 300, 250 + sign * 400)).toBe(true);
  delete state.beams;
  hazard.update(state);
  expect(hazard.cores.children.every((s) => !s.visible)).toBe(true);
  expect(hazard.edge.getLocalBounds().width).toBe(0);
});
