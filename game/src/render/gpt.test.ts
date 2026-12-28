import { readFileSync } from "node:fs";
import { DOMAdapter, NineSliceSprite, Sprite, Texture } from "pixi.js";
import { beforeAll, expect, it } from "vitest";
import type { GameEvent, GameState, ObstacleState, TelegraphState, EnemyState } from "../contract/types";
import { nearDanger } from "./danger";
import { Gpt } from "./gpt";
import { wallLayout } from "./gptWalls";
import { isMob } from "./mobAtlas";
import { shotAngle } from "./mobs";
import { PartAtlas } from "./partAtlas";
import { isBossEnemy } from "./visualModel";

beforeAll(() => DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as never }));
const atlas = (key: string) =>
  new PartAtlas(JSON.parse(readFileSync("public/assets/bosses/gpt/" + key + ".json", "utf8")), Texture.WHITE.source);
const wall: ObstacleState = {
  id: 4,
  ownerId: 2,
  x1: 600,
  x2: 600,
  y1: 200,
  y2: 360,
  radius: 14,
  hp: 600,
  maxHp: 600,
  ticksTotal: 480,
  ticksLeft: 300,
};
const warn: TelegraphState = {
  id: 3,
  ownerId: 2,
  x1: 600,
  x2: 600,
  y1: 200,
  y2: 360,
  width: 28,
  kind: "gpt_wall",
  ticksTotal: 60,
  ticksLeft: 15,
};
function setup() {
  const art = atlas("gpt"),
    panel = atlas("wall");
  const boss = new Gpt(art, panel, null, null);
  const enemy = {
    id: 2,
    enemyId: "gpt_boss",
    gptPhase: 1,
    action: "move",
    actionTicks: 120,
    shotCooldownTicks: 80,
    x: 750,
    y: 280,
    prevX: 750,
    prevY: 280,
    radius: 28,
  } as EnemyState;
  const state = {
    runId: 1,
    phase: "playing",
    player: { radius: 12 },
    enemies: [enemy],
    telegraphs: [],
  } as unknown as GameState;
  const draw = (events: GameEvent[] = [], x = 300) => boss.update({ state, alpha: 1, deltaMs: 50, events }, x, 280);
  return { boss, rig: boss.rig!, state, enemy, art, panel, draw };
}

it("按端帽圆心拉伸，保留 14 像素端帽，按实际耐久比例切裂纹", () => {
  expect(wallLayout(warn)).toMatchObject({
    x: 600,
    y: 280,
    angle: Math.PI / 2,
    width: 188,
    radius: 14,
    progress: 0.75,
    art: "warn",
  });
  expect(wallLayout({ ...wall, x2: 696, y2: 328, hp: 301 })).toMatchObject({ width: 188, art: "intact" });
  const { boss, state, draw, panel } = setup();
  state.telegraphs = [warn];
  draw();
  const strip = boss.walls.floor.children[0]!.children[0] as NineSliceSprite;
  expect(strip.texture).toBe(panel.textures.warn);
  expect(strip.leftWidth * strip.scale.x).toBe(14);
  expect(strip.rightWidth * strip.scale.x).toBe(14);
  expect(strip.width * strip.scale.x).toBe(188);
  expect(strip.height * strip.scale.y).toBe(28);
  state.telegraphs = [];
  state.obstacles = [{ ...wall, hp: 300 }];
  draw();
  expect(strip.texture).toBe(panel.textures.damaged);
  state.obstacles = [wall];
  draw();
  expect(strip.texture).toBe(panel.textures.intact);
  delete state.obstacles;
  draw();
  expect(boss.walls.edges.children[0]!.visible).toBe(false);
});

it("两阶段无需事件恢复，沿用原预警时长，主角重叠时显圈，右盾翼只镜像一次", () => {
  const { draw, rig, enemy, state, art, boss } = setup();
  draw();
  expect(rig.pose).toBe("stand");
  const right = rig.body.children[2] as Sprite;
  expect(right.scale.x).toBe(-0.25);
  expect(right.anchor.x).toBeCloseTo(art.anchor("wing_l").x);
  expect(right.x).toBe(51);
  enemy.gptPhase = 2;
  enemy.action = "aim";
  enemy.actionTicks = 30;
  state.telegraphs = [{ ...warn, ticksLeft: 30 }];
  draw([], 760);
  expect(rig.pose).toBe("aim_2");
  expect(boss.ring.visible).toBe(true);
  expect((rig.body.children as Sprite[]).some((s) => s.texture === art.textures.crown_broken)).toBe(true);
  enemy.action = "rest";
  draw();
  expect(rig.pose).toBe("rest_2");
  expect(boss.ring.visible).toBe(false);
  enemy.action = "move";
  draw([{ type: "enemy_fired", id: 2, enemyId: "gpt_boss", x: 750, y: 280 }]);
  expect(rig.pose).toBe("fire_2");
});

it("半血散页、冲刺水波和拆墙碎片暂停冻结，重开清零，旧事件不回放", () => {
  const { boss, draw, rig, state, enemy, art } = setup();
  enemy.gptPhase = 2;
  const point = { id: 4, x: 600, y: 280 };
  const broken = { type: "obstacle_broken", ...point, reason: "destroyed" } as const;
  draw([
    { type: "gpt_phase_changed", id: 2, from: 1, to: 2, x: 750, y: 280 },
    { type: "obstacle_crossed", ...point },
    broken,
  ]);
  expect(rig.pose).toBe("half");
  const bits = boss.walls.shards!;
  expect(new Set(bits.active.map((p) => p.sprite.texture))).toEqual(
    new Set([art.textures.glass, art.textures.gold, art.textures.page]),
  );
  const width = boss.walls.waves.getLocalBounds().width;
  expect(width).toBeGreaterThan(0);
  state.phase = "paused";
  for (let i = 0; i < 10; i++) draw();
  expect(bits.active[0]!.age).toBe(0);
  expect(boss.walls.waves.getLocalBounds().width).toBe(width);
  expect(rig.pose).toBe("half");
  state.phase = "playing";
  state.runId++;
  draw([broken, { type: "run_started", runId: state.runId }]);
  expect(rig.pose).toBe("rage");
  expect(bits.active).toHaveLength(0);
  expect(boss.pieces!.active).toHaveLength(0);
  expect(boss.walls.waves.getLocalBounds().width).toBe(0);
  for (const reason of ["expired", "replaced", "boss_dead", "wave_sweep"] as const) draw([{ ...broken, reason }]);
  expect(bits.active).toHaveLength(0);
});

it("死亡跪坐沉水，清场不触发死亡，不把 GPT 或甩锅弹识别为杂兵和炮台弹", () => {
  const { boss, draw, rig, state } = setup();
  expect(isBossEnemy("gpt_boss")).toBe(true);
  expect(isMob("gpt_boss")).toBe(false);
  state.projectiles = [
    {
      sourceEnemy: "gpt_boss",
      kind: "enemy_orb",
      faction: "enemy",
      x: 300,
      y: 280,
      vx: 200,
      vy: 0,
    } as GameState["projectiles"][number],
  ];
  expect(shotAngle(state, 300, 280)).toBeNull();
  draw();
  state.enemies = [];
  draw();
  expect(rig.body.visible).toBe(false);
  draw([{ type: "enemy_killed", id: 2, enemyId: "gpt_boss", x: 750, y: 280 }]);
  expect(rig.pose).toBe("kneel");
  expect(boss.ring.visible).toBe(false);
  for (let i = 0; i < 16; i++) draw();
  expect(rig.body.visible).toBe(false);
});

it("立墙不触发伤害警报，冲锋仍触发", () => {
  const { state } = setup();
  state.enemies = [];
  state.projectiles = [];
  state.telegraphs = [warn];
  const frame = { state, alpha: 1, deltaMs: 0, events: [] };
  expect(nearDanger(frame, 600, 280)).toBe(false);
  state.telegraphs = [{ ...warn, kind: "grok_dash" }];
  expect(nearDanger(frame, 600, 280)).toBe(true);
});
