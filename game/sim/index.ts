import { createEngine } from "../src/engine";
import { gameContent } from "../src/data";
import {
  WALKABLE,
  TICKS_PER_SECOND,
  type DeepReadonly,
  type GameState,
  type InputFrame,
} from "../src/contract/types";

const argv = process.argv.slice(2);
const seeds = argv.length === 0 ? 1000 : Number(argv[1]);
if (
  (argv.length && (argv.length !== 2 || argv[0] !== "--seeds")) ||
  !Number.isSafeInteger(seeds) ||
  seeds < 1 ||
  seeds > 2 ** 32
)
  throw Error("用法：npm run sim -- --seeds 正整数");

const strategies = ["只躲避", "躲避兼吃豆", "站着不动"] as const;
type Strategy = (typeof strategies)[number];

// 每 6 帧决策一次。只看当前场上实体，不预读随机流。
function decide(s: DeepReadonly<GameState>, strategy: Strategy): InputFrame {
  if (strategy === "站着不动") {
    return { moveX: 0, moveY: 0, dash: false, pointer: null };
  }
  const p = s.player;
  let moveX = 0,
    moveY = 0,
    danger = Infinity;
  for (const e of s.enemies) {
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    danger = Math.min(d, danger);
    if (d < 125) {
      const k = (125 - d) / Math.max(1, d);
      moveX += (p.x - e.x) * k;
      moveY += (p.y - e.y) * k;
    }
  }
  if (danger < 125) {
    moveX +=
      Math.max(0, WALKABLE.minX + 90 - p.x) -
      Math.max(0, p.x - WALKABLE.maxX + 90);
    moveY +=
      Math.max(0, WALKABLE.minY + 90 - p.y) -
      Math.max(0, p.y - WALKABLE.maxY + 90);
  } else if (strategy === "躲避兼吃豆") {
    let best = Infinity;
    for (const q of s.pickups) {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (!q.attracted && d < best) {
        best = d;
        moveX = q.x - p.x;
        moveY = q.y - p.y;
      }
    }
  }
  return { moveX, moveY, dash: danger < 55, pointer: null };
}
function run(seed: number, strategy: Strategy) {
  const engine = createEngine(gameContent);
  engine.dispatch({
    type: "start_run",
    config: {
      seed,
      lastWave: 1,
      levelUpEnabled: false,
      shopAfterLastWave: true,
    },
  });
  let xp = 0,
    input = decide(engine.getState(), strategy);
  while (true) {
    const s = engine.getState();
    if (s.phase === "shop" || s.phase === "gameover") {
      const { kills, spawnedByEnemy, goldCollected, ticksPlayed } = s.stats;
      const survived = s.phase === "shop";
      if (survived) engine.dispatch({ type: "leave_shop" });
      return {
        survived,
        击杀率百分比: (100 * kills) / Math.max(1, spawnedByEnemy.popup_bug),
        金币: goldCollected,
        经验: xp,
        战斗秒: ticksPlayed / TICKS_PER_SECOND,
        总秒: s.tick / TICKS_PER_SECOND,
      };
    }
    if (s.tick % 6 === 0) input = decide(s, strategy);
    for (const e of engine.step(input))
      if (e.type === "pickup_collected" && e.kind === "xp") xp += e.value;
    input.dash = false;
  }
}
for (const strategy of strategies) {
  const rows = Array.from({ length: seeds }, (_, seed) => run(seed, strategy));
  console.log(
    strategy,
    seeds,
    "局，存活率",
    (100 * rows.filter((r) => r.survived).length) / seeds,
    "%",
  );
  for (const key of [
    "击杀率百分比",
    "金币",
    "经验",
    "战斗秒",
    "总秒",
  ] as const) {
    const sorted = rows.map((row) => row[key]).sort((a, b) => a - b);
    const stats = [0.1, 0.5, 0.9].map((p) => {
      const i = (sorted.length - 1) * p,
        lo = sorted[Math.floor(i)]!,
        hi = sorted[Math.ceil(i)]!;
      return +(lo + (hi - lo) * (i % 1)).toFixed(2);
    });
    console.log(key, "P10 / P50 / P90", stats.join(" / "));
  }
}
