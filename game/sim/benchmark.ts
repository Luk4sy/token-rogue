// 在 game 下执行 npx --no-install tsx sim/benchmark.ts。
// 固定同一压力帧，重建实体和统计在计时区间外。每次都有射线、爆破、炮台开火及弹丸命中。
import { createEngine } from "../src/engine";
import { gameContent } from "../src/data";
import type { GameState, SlotIndex } from "../src/contract/types";
const g = createEngine(gameContent);
g.dispatch({
  type: "start_run",
  config: {
    seed: 42,
    lastWave: 5,
    shopAfterLastWave: false,
    levelUpEnabled: true,
  },
});
const s = g.getState() as GameState;
s.wave = { ...s.wave, wave: 5, bossesExpected: 2, bossesSpawned: 2 };
const { x: cx, y: cy } = s.player;
function body(x: number, y: number, radius: number) {
  return { x, y, prevX: x, prevY: y, id: s.nextEntityId++, radius };
}
for (let i = 0; i < 62; i++) {
  const twin = i >= 60;
  const x = twin ? cx + 100 + 100 * (i - 60) : cx - 500 + 110 * (i % 10),
    y = twin ? cy : cy - 280 + 110 * Math.floor(i / 10);
  s.enemies.push({
    ...body(x, y, twin ? 26 : 15),
    enemyId: twin ? "gemini_twin" : "popup_bug",
    hp: twin ? 3600 : 132,
    maxHp: twin ? 3600 : 132,
    bossIndex: twin ? i - 60 : 0,
    action: "move",
    actionTicks: 0,
    shotCooldownTicks: twin ? 100 : 0,
    swapCooldownTicks: twin ? 200 : 0,
    dirX: 0,
    dirY: 0,
    dashSpeed: 0,
  });
}
for (let i = 0; i < 10; i++)
  s.turrets.push({
    ...body(cx - 100 + 20 * i, cy, 0),
    slot: Math.floor(i / 2) as SlotIndex,
    tier: 4,
    ticksLeft: 120,
    cooldownTicks: 0,
    aimX: 1,
    aimY: 0,
  });
for (let i = 0; i < 150; i++) {
  const hostile = i >= 100;
  s.projectiles.push({
    ...body(
      cx - 500 + 110 * (i % 10),
      cy - 280 + 110 * (Math.floor(i / 10) % 6),
      7,
    ),
    kind: hostile ? "enemy_star" : "whale",
    faction: hostile ? "enemy" : "player",
    vx: hostile ? 210 : 430,
    vy: 0,
    damage: 18,
    crit: false,
    tier: hostile ? null : 1,
    sourceWeapon: hostile ? null : "whale_gun",
    ticksLeft: 40,
    hitsLeft: 1,
    hitIds: [],
    returning: false,
  });
}
for (let i = 0; i < 200; i++)
  s.pickups.push({
    ...body(cx - 500 + 50 * (i % 20), cy - 280 + 55 * Math.floor(i / 20), 0),
    kind: i % 2 ? "xp" : "gold",
    value: 1,
    attracted: true,
  });
for (let i = 0; i < 6; i++)
  s.weapons[i] = { weaponId: "think_ray", tier: 4, cooldownTicks: 0 };
const template = structuredClone(s),
  samples: number[] = [];
const input = { moveX: 0, moveY: 1, dash: false, pointer: null };
for (let i = -300; i < 3000; i++) {
  Object.assign(s, structuredClone(template));
  const start = process.hrtime.bigint();
  const events = g.step(input);
  const elapsed = Number(process.hrtime.bigint() - start) / 1e6;
  if (
    !events.some((e) => e.type === "explosion") ||
    !events.some((e) => e.type === "enemy_hit") ||
    !events.some((e) => e.type === "turret_fired")
  )
    throw Error("压力帧事件缺失");
  if (i >= 0) samples.push(elapsed);
}
samples.sort((a, b) => a - b);
const mean = samples.reduce((a, b) => a + b) / samples.length,
  p99 = samples[Math.ceil(samples.length * 0.99) - 1]!;
console.log({ samples: samples.length, meanMs: mean, p99Ms: p99 });
if (mean > 1 || p99 > 4) process.exitCode = 1;
