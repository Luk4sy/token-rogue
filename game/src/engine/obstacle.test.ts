import { expect, test } from "vitest";
import {
  WALKABLE,
  type ProjectileState,
  type ObstacleState,
} from "../contract/types";
import { gameContent } from "../data";
import { fresh, type Frame } from "./state";
import { spawn, chase, move } from "./movement";
import { advanceNode } from "./dataNode";
import { shoot } from "./combat";
import { gpt, finishGptMotion } from "./gpt";
import { ageWalls, distance, land, spacing } from "./obstacle";
const idle = { moveX: 0, moveY: 0, pointer: null, dash: false };
function setup() {
  const c = structuredClone(gameContent);
  const s = fresh(c, 1, {
    seed: 1,
    lastWave: 8,
    shopAfterLastWave: false,
    levelUpEnabled: true,
  });
  const f: Frame = { s, c, events: [] };
  const w: ObstacleState = {
    id: s.nextEntityId++,
    ownerId: 99,
    x1: 900,
    y1: 500,
    x2: 900,
    y2: 660,
    hp: 650,
    maxHp: 650,
    radius: 14,
    ticksLeft: 480,
    ticksTotal: 480,
  };
  s.obstacles = [w];
  s.player.x = 800;
  s.player.y = 580;
  function bullet(kind: ProjectileState["kind"]) {
    const b: ProjectileState = {
      id: s.nextEntityId++,
      x: 900,
      y: 580,
      prevX: 900,
      prevY: 580,
      radius: 3,
      vx: 0,
      vy: 0,
      kind,
      damage: 325,
      crit: false,
      sourceWeapon:
        kind === "boomerang"
          ? "boom_whale"
          : kind === "turret_shot"
            ? "mini_turret"
            : "whale_gun",
      tier: 1,
      ticksLeft: 12,
      hitsLeft: 3,
      hitIds: [],
      returning: false,
      faction: kind === "enemy_orb" ? "enemy" : "player",
    };
    s.projectiles.push(b);
    return b;
  }
  function enemy(enemyId: "popup_bug" | "gpt_boss") {
    s.spawnMarkers.push({
      id: s.nextEntityId++,
      enemyId,
      x: 1300,
      y: 580,
      ticksLeft: 1,
      ticksTotal: 48,
    });
    spawn(f);
    return s.enemies[0]!;
  }
  return { f, s, c, w, bullet, enemy };
}
test("正面杂兵沿墙绕到另一侧，GPT 自由穿墙", () => {
  const { s, w, enemy, f } = setup();
  const e = enemy("popup_bug");
  e.x = 930;
  for (let i = 0; i < 200; i++) {
    chase(f, s.nextEntityId);
    expect(distance(w, e)).toBeGreaterThanOrEqual(w.radius + e.radius - 1e-6);
  }
  expect(e.x).toBeLessThan(900);
  s.enemies = [];
  const boss = enemy("gpt_boss");
  boss.x = 901;
  s.player.x = 400;
  chase(f, s.nextEntityId);
  expect(boss.x).toBeLessThan(900);
});
test.each([-1, 1])("冲刺恰好止于中心线，事件与推出方向一致 %i", (sign) => {
  const { s, c, w, f } = setup();
  const p = s.player;
  p.x = 900 - (sign * (c.hero.baseMoveSpeed * c.rules.dash.speedMul)) / 60;
  Object.assign(p, { dashTicks: 2, dashDirX: sign, dashDirY: 0 });
  move(f, idle);
  expect(f.events).toEqual([
    { type: "obstacle_crossed", id: w.id, x: 900, y: 580 },
  ]);
  expect(p.x).toBeCloseTo(900 + sign * (p.radius + w.radius));
  move(f, { ...idle, moveX: -sign, moveY: 1 });
  expect(p.y).toBeGreaterThan(580);
  expect(p.x).toBeCloseTo(900 + sign * (p.radius + w.radius));
  expect(f.events).toHaveLength(1);
});
test("重合落地无伤推出，交叉墙间距为零，节点全拒绝不强放", () => {
  const { s, c, w, f } = setup();
  s.player.x = 900;
  land(w, s, 36);
  expect(distance(w, s.player)).toBe(36);
  expect(spacing(w, { x1: 820, x2: 980, y1: 580, y2: 580 })).toBe(0);
  expect(s.player.hp).toBe(s.player.stats.maxHp);
  c.rules.dataNode!.safeZone = { minX: 890, maxX: 910, minY: 550, maxY: 610 };
  s.wave.wave = 8;
  s.wave.ticksLeft = s.wave.ticksTotal - 600;
  advanceNode(f);
  expect(s.dataNode).toBeNull();
  expect(f.events).toEqual([]);
});
test("水炮和炮台弹截断，致死先 hit 后 broken，只掉两金", () => {
  const { s, w, bullet, f, enemy } = setup();
  const e = enemy("popup_bug");
  e.x = 913;
  f.events.length = 0;
  const b = bullet("whale");
  shoot(f);
  expect(b.hitsLeft).toBe(2);
  expect(s.projectiles).toHaveLength(0);
  expect(w.hp).toBe(325);
  expect(e.hp).toBe(e.maxHp);
  bullet("turret_shot");
  shoot(f);
  expect(f.events.map((x) => x.type)).toEqual([
    "obstacle_hit",
    "obstacle_hit",
    "obstacle_broken",
  ]);
  expect(s.stats.wallsDestroyed).toBe(1);
  expect(s.stats.kills).toBe(0);
  expect(s.pickups).toMatchObject([{ kind: "gold", value: 2 }]);
});
test("敌弹穿透，回旋鱼去回各一击", () => {
  const { s, w, bullet, f } = setup();
  const orb = bullet("enemy_orb"),
    boom = bullet("boomerang");
  boom.ticksLeft = 2;
  shoot(f);
  expect(w.hp).toBe(325);
  expect(boom.hitIds).toEqual([w.id]);
  shoot(f);
  expect(w.hp).toBe(325);
  expect(boom.returning).toBe(true);
  shoot(f);
  expect(s.obstacles).toEqual([]);
  expect(s.projectiles).toContain(orb);
});
test("按生成顺序替换、到期无奖励；端点留边，批内不相交", () => {
  const { s, w, enemy, f, c } = setup();
  const e = enemy("gpt_boss");
  s.obstacles = [];
  e.actionTicks = 1;
  chase(f, s.nextEntityId);
  finishGptMotion(f);
  const lines = s.telegraphs;
  expect(lines).toHaveLength(2);
  for (const t of lines) {
    expect(Math.hypot(t.x2 - t.x1, t.y2 - t.y1)).toBeCloseTo(160);
    for (const x of [t.x1, t.x2])
      expect(
        Math.min(x - WALKABLE.minX, WALKABLE.maxX - x),
      ).toBeGreaterThanOrEqual(110);
    for (const y of [t.y1, t.y2])
      expect(
        Math.min(y - WALKABLE.minY, WALKABLE.maxY - y),
      ).toBeGreaterThanOrEqual(110);
  }
  c.enemies.gpt_boss.phases[0].wallCap = 2;
  s.obstacles = [w];
  for (let i = 0; i < 60; i++) gpt(f, e);
  expect(f.events).toContainEqual(
    expect.objectContaining({
      type: "obstacle_broken",
      reason: "replaced",
      id: w.id,
    }),
  );
  expect(s.obstacles).toHaveLength(2);
  for (let i = 0; i < 480; i++) ageWalls(f);
  expect(s.obstacles).toEqual([]);
  expect(s.pickups).toEqual([]);
  expect(s.stats.wallsDestroyed).toBe(0);
});
