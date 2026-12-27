import { expect, test } from "vitest";
import { createEngine } from "../src/engine";
import { gameContent } from "../src/data";
import type { GameState } from "../src/contract/types";
import { steer, bots } from "./bots";
import { play } from "./run";
import { summarize } from "./report";

test("冲刺只在允许的配置中触发，弹丸和冲锋线触发侧移", () => {
  const s = createEngine(gameContent).getState() as GameState;
  s.projectiles.push({
    id: 2,
    kind: "enemy_orb",
    x: s.player.x - 50,
    y: s.player.y,
    prevX: s.player.x - 50,
    prevY: s.player.y,
    vx: 190,
    vy: 0,
    radius: 7,
    damage: 10,
    crit: false,
    faction: "enemy",
    tier: null,
    sourceWeapon: null,
    ticksLeft: 60,
    hitsLeft: 1,
    hitIds: [],
    returning: false,
  });
  expect(steer(s, "dodge").moveY).not.toBe(0);
  expect(steer(s, "dodge").dash).toBe(true);
  expect(steer(s, "walk").dash).toBe(false);
  s.projectiles = [];
  s.telegraphs.push({
    id: 3,
    kind: "grok_dash",
    ownerId: 2,
    x1: s.player.x,
    y1: s.player.y - 130,
    x2: s.player.x,
    y2: s.player.y + 120,
    width: 60,
    ticksLeft: 30,
    ticksTotal: 51,
  });
  expect(steer(s, "normal").moveX).not.toBe(0);
  expect(steer(s, "newbie").dash).toBe(false);
});
test("八组可复跑，失败后不记录未到达的波，空样本显示缺失", () => {
  for (const bot of Object.keys(bots) as (keyof typeof bots)[])
    for (const policy of ["merge", "stats"] as const) {
      const run = play(0, bot, policy);
      expect(run).toEqual(play(0, bot, policy));
      expect(run.slice(0, -1).every((r) => r.clear)).toBe(true);
      expect(run.length).toBeLessThanOrEqual(5);
      const report = summarize(bot, policy, [run.slice(0, 1)]);
      expect(report).not.toMatch(/NaN|Infinity/);
      expect(report).toContain("—");
    }
}, 30000);
