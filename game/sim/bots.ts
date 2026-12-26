import {
  WALKABLE,
  type GameEngine,
  type DeepReadonly,
  type GameState,
  type InputFrame,
  type GameCommand,
  type StatKey,
} from "../src/contract/types";
export const bots = {
  dodge: { name: "会躲", interval: 6, radius: 125, dash: true },
  walk: { name: "会躲但不冲刺", interval: 6, radius: 125, dash: false },
  normal: { name: "普通", interval: 15, radius: 90, dash: true },
  newbie: { name: "新手", interval: 30, radius: 70, dash: false },
};
export type Bot = keyof typeof bots;
export type Policy = "merge" | "stats";

// 沿用灰盒的排斥向量，增加侧躲和预警避让；避险优先，安全时追最近的未吸附掉落。
export function steer(s: DeepReadonly<GameState>, bot: Bot): InputFrame {
  const { radius, dash } = bots[bot],
    p = s.player;
  let x = 0,
    y = 0,
    nearest = Infinity;
  for (const e of s.enemies) {
    const dx = p.x - e.x,
      dy = p.y - e.y,
      d = Math.hypot(dx, dy);
    if (d >= radius) continue;
    nearest = Math.min(nearest, d);
    const k = (radius - d) / Math.max(1, d);
    x += dx * k;
    y += dy * k;
  }
  // 对准玩家的来弹沿速度法线躲；红线只在实际线段及端点附近生效。
  for (const b of s.projectiles) {
    if (b.faction !== "enemy") continue;
    const dx = p.x - b.x,
      dy = p.y - b.y,
      d = Math.hypot(dx, dy);
    if (d >= radius || dx * b.vx + dy * b.vy < 0) continue;
    const speed = Math.hypot(b.vx, b.vy) || 1;
    const side = (dy * b.vx - dx * b.vy) / speed;
    if (Math.abs(side) > p.radius + b.radius + 8) continue;
    nearest = Math.min(nearest, d);
    const k = ((side < 0 ? -1 : 1) * radius) / speed;
    x -= b.vy * k;
    y += b.vx * k;
  }
  for (const t of s.telegraphs) {
    const dx = t.x2 - t.x1,
      dy = t.y2 - t.y1;
    const u = Math.min(
      1,
      Math.max(
        0,
        ((p.x - t.x1) * dx + (p.y - t.y1) * dy) / (dx * dx + dy * dy || 1),
      ),
    );
    const rx = p.x - t.x1 - u * dx,
      ry = p.y - t.y1 - u * dy,
      d = Math.hypot(rx, ry);
    if (d > t.width / 2 + p.radius + 10) continue;
    nearest = Math.min(nearest, d);
    const nx = d > 1e-6 ? rx : -dy,
      ny = d > 1e-6 ? ry : dx;
    const k = radius / (Math.hypot(nx, ny) || 1);
    x += nx * k;
    y += ny * k;
  }
  if (nearest < radius) {
    x +=
      Math.max(0, WALKABLE.minX + 90 - p.x) -
      Math.max(0, p.x - WALKABLE.maxX + 90);
    y +=
      Math.max(0, WALKABLE.minY + 90 - p.y) -
      Math.max(0, p.y - WALKABLE.maxY + 90);
  } else {
    let best = Infinity;
    for (const q of s.pickups) {
      if (q.attracted) continue;
      const dx = q.x - p.x,
        dy = q.y - p.y,
        d = dx * dx + dy * dy;
      if (d < best) {
        best = d;
        x = dx;
        y = dy;
      }
    }
  }
  return { moveX: x, moveY: y, pointer: null, dash: dash && nearest < 55 };
}
export function send(g: GameEngine, command: GameCommand) {
  const result = g.dispatch(command);
  if (!result.ok) throw Error(command.type + " " + result.reason);
}
const priorities: Record<Policy, StatKey[]> = {
  merge: [
    "damagePct",
    "attackSpeedPct",
    "maxHp",
    "critChance",
    "moveSpeedPct",
    "pickupRadius",
  ],
  stats: [
    "damagePct",
    "attackSpeedPct",
    "critChance",
    "maxHp",
    "moveSpeedPct",
    "pickupRadius",
  ],
};
export function rewards(g: GameEngine, policy: Policy) {
  const order = priorities[policy];
  while (g.getState().phase === "levelup") {
    const opts = g.getUiSnapshot().upgrade!.options;
    const best = opts.reduce((a, b) =>
      order.indexOf(a.stat) < order.indexOf(b.stat) ? a : b,
    );
    send(g, { type: "choose_upgrade", index: best.index });
  }
  for (let i = 0; i < 30; i++) {
    const { slots, shop, hud } = g.getUiSnapshot();
    if (!shop) throw Error("未进入商店");
    let score = -Infinity,
      choice;
    for (const card of shop.cards) {
      if (card.buyBlock) continue;
      const pair =
        card.tier !== null &&
        card.tier < 4 &&
        slots.some((w) => w?.weaponId === card.id && w.tier === card.tier);
      const points =
        card.tier === null
          ? policy === "merge"
            ? 1.2
            : 3
          : (policy === "merge" ? 2 : 1.5) +
            (card.tier - 1) * 0.5 +
            Number(pair);
      if (points > score) {
        choice = card;
        score = points;
      }
    }
    if (!choice) {
      if (hud.gold < shop.rerollPrice + 34) break;
      send(g, { type: "reroll_shop" });
      continue;
    }
    send(g, { type: "buy_card", index: choice.index });
    if (choice.kind === "weapon") {
      const after = g.getUiSnapshot();
      if (after.slots.every(Boolean) && after.shop?.canMergeAll)
        send(g, { type: "merge_all" });
    }
  }
}
