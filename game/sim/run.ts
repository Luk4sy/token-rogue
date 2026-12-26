import { createEngine } from "../src/engine";
import { gameContent } from "../src/data";
import { TICKS_PER_SECOND as Hz, type InputFrame } from "../src/contract/types";
import { bots, steer, rewards, send, type Bot, type Policy } from "./bots";

export function play(seed: number, bot: Bot, policy: Policy) {
  const g = createEngine(gameContent);
  send(g, {
    type: "start_run",
    config: {
      seed,
      lastWave: 5,
      levelUpEnabled: true,
      shopAfterLastWave: false,
    },
  });
  const rows = [];
  for (let wave = 1; wave <= 5; wave++) {
    let tick = 0,
      hits = 0,
      spawned = 0,
      kills = 0,
      start = 0,
      first = 0,
      last = 0;
    const initial = g.getState().stats.goldCollected;
    let input: InputFrame = { moveX: 0, moveY: 0, pointer: null, dash: false };
    while (true) {
      const s = g.getState();
      if (s.phase !== "playing" && s.phase !== "wave_sweep") break;
      if (tick % bots[bot].interval === 0) input = steer(s, bot);
      tick++;
      for (const e of g.step(input)) {
        if (e.type === "player_hit") hits++;
        if (e.type === "enemy_spawned") {
          if (e.enemyId === "grok_elite" || e.enemyId === "gemini_twin")
            start ||= tick;
          else spawned++;
        }
        if (e.type === "enemy_killed") {
          if (e.enemyId === "grok_elite" || e.enemyId === "gemini_twin") {
            if (!first) first = tick - start;
            else last = tick - start;
          } else kills++;
        }
      }
      input.dash = false;
    }
    const s = g.getState();
    const clear = s.phase !== "gameover";
    const row = {
      wave,
      hits,
      clear,
      hp: (100 * s.player.hp) / s.player.stats.maxHp,
      gold: s.stats.goldCollected - initial,
      kill: (100 * kills) / Math.max(1, spawned),
      spawned,
      first: first / Hz,
      last: last / Hz,
      slots: s.weapons.filter(Boolean).length,
      top: Math.max(...s.weapons.map((w) => w?.tier ?? 0)),
      afterSlots: 0,
      afterTop: 0,
    };
    rows.push(row);
    if (!clear || wave === 5) break;
    rewards(g, policy);
    row.afterSlots = s.weapons.filter(Boolean).length;
    row.afterTop = Math.max(...s.weapons.map((w) => w?.tier ?? 0));
    send(g, { type: "leave_shop" });
  }
  return rows;
}
export type Run = ReturnType<typeof play>;
