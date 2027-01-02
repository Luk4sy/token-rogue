import { audit, warnAudit, sweep, chargeWalls, summon } from "./audit";
import { inSight } from "./sight";
import {
  WALKABLE as bounds,
  TICKS_PER_SECOND as Hz,
  type EnemyState,
  type TelegraphState,
} from "../contract/types";
import { pursuit, ticks, type Frame } from "./state";
import { land, mobWalls, removeWall, spacing } from "./obstacle";

export function updatePhase(f: Frame, e: EnemyState) {
  const { events, c } = f;
  if (
    e.hp > 0 &&
    e.gptPhase !== 2 &&
    e.hp <= e.maxHp * c.enemies.gpt_boss.phase2HpRatio
  ) {
    e.gptPhase = 2;
    events.push({
      type: "gpt_phase_changed",
      id: e.id,
      from: 1,
      to: 2,
      x: e.x,
      y: e.y,
    });
    summon(f, e);
  }
}
function warn(f: Frame, e: EnemyState) {
  const { s, c, events } = f;
  const def = c.enemies.gpt_boss,
    r = def.wall,
    phase = def.phases[e.gptPhase === 2 ? 1 : 0],
    p = s.player;
  if (!inSight(p, e)) {
    e.actionTicks = 1;
    return;
  }
  const clamp =
    !!def.skills && e.gptPhase === 2 && e.wallFormation === "intercept";
  const shield = !clamp && e.wallFormation !== "shield";
  e.wallFormation = clamp ? "v_clamp" : shield ? "shield" : "intercept";
  e.bossSkill = "gpt_wall";
  chargeWalls(f, e);
  e.action = "aim";
  e.actionTicks = ticks(phase.aimSec);
  const origin = shield ? e : p;
  const angle = shield
    ? Math.atan2(p.y - e.y, p.x - e.x)
    : clamp
      ? Math.atan2(e.y - p.y, e.x - p.x)
      : Math.atan2(p.facingY, p.facingX);
  const reach = shield ? r.shieldDistance : r.interceptDistance;
  const ids: number[] = [];
  const inside = (x: number, y: number) =>
    x >= bounds.minX + r.edgeMargin &&
    x <= bounds.maxX - r.edgeMargin &&
    y >= bounds.minY + r.edgeMargin &&
    y <= bounds.maxY - r.edgeMargin;
  for (let i = 0; i < phase.wallCount; i++) {
    // 中段先封住正面弹道，再把侧翼分置两边，避免偶数段恰好在正中留缝。
    const lane = (i % 2 ? 1 : -1) * Math.ceil(i / 2);
    for (let j = 0; j < r.maxAttempts; j++) {
      // 优先沿预定方向排布，受地形限制时向两侧交替旋转重试。
      const a = angle + ((j % 2 ? 1 : -1) * Math.ceil(j / 2) * Math.PI) / 4;
      const dx = Math.cos(a),
        dy = Math.sin(a),
        u =
          reach +
          (clamp
            ? -Math.abs(lane) * r.minSpacing
            : shield
              ? 0
              : (i % 2) * r.minSpacing),
        v = lane * (r.length + r.minSpacing + r.radius);
      const x = origin.x + dx * u - dy * v,
        y = origin.y + dy * u + dx * v;
      const tilt =
          a +
          (clamp ? (lane * Math.PI) / 4 : shield ? (lane * Math.PI) / 12 : 0),
        tx = (-Math.sin(tilt) * r.length) / 2,
        ty = (Math.cos(tilt) * r.length) / 2;
      const line = { x1: x - tx, y1: y - ty, x2: x + tx, y2: y + ty };
      if (
        !inside(line.x1, line.y1) ||
        !inside(line.x2, line.y2) ||
        s.obstacles?.some((w) => spacing(w, line) < r.minSpacing) ||
        s.telegraphs.some(
          (w) => w.kind === "gpt_wall" && spacing(w, line) < r.minSpacing,
        )
      )
        continue;
      const id = s.nextEntityId++;
      ids.push(id);
      s.telegraphs.push({
        id,
        ownerId: e.id,
        kind: "gpt_wall",
        ...line,
        width: r.radius * 2,
        ticksLeft: e.actionTicks,
        ticksTotal: e.actionTicks,
      });
      break;
    }
  }
  events.push({
    type: "gpt_wall_warned",
    ownerId: e.id,
    formation: e.wallFormation,
    ticksTotal: e.actionTicks,
    telegraphIds: ids,
  });
}
function build(f: Frame, e: EnemyState, lines: TelegraphState[]) {
  const { s, c, events } = f,
    def = c.enemies.gpt_boss,
    r = def.wall,
    cap = def.phases[e.gptPhase === 2 ? 1 : 0].wallCap;
  const walls = (s.obstacles ??= []),
    life = ticks(r.durationSec);
  s.telegraphs = s.telegraphs.filter((t) => !lines.includes(t));
  for (const { id, x1, y1, x2, y2 } of lines) {
    if (walls.length >= cap) removeWall(f, walls[0]!, "replaced");
    const w = {
      id: s.nextEntityId++,
      ownerId: e.id,
      x1,
      y1,
      x2,
      y2,
      radius: r.radius,
      hp: r.hp,
      maxHp: r.hp,
      ticksLeft: life,
      ticksTotal: life,
    };
    walls.push(w);
    land(w, s, r.pushDistance);
    events.push({
      type: "obstacle_spawned",
      obstacle: { ...w },
      telegraphId: id,
    });
  }
  // 先于 Boss 更新过的杂兵也要在落墙当帧解除重叠。
  for (const enemy of s.enemies)
    if (enemy.enemyId !== "gpt_boss") mobWalls(s, enemy, false);
}
export function gpt(f: Frame, e: EnemyState) {
  const { s, c } = f,
    p = s.player,
    def = c.enemies.gpt_boss;
  if (e.gptPhase === 2 && def.skills) {
    if (e.summonCooldownTicks) e.summonCooldownTicks--;
    if (!e.summonCooldownTicks) summon(f, e);
  }
  updatePhase(f, e);
  if (e.bossSkill === "gpt_audit_beam") {
    if (e.action === "aim") audit(f, e);
    else sweep(s, e);
    return;
  }
  const d = Math.hypot(p.x - e.x, p.y - e.y),
    dx = d ? (p.x - e.x) / d : 1,
    dy = d ? (p.y - e.y) / d : 0;
  if (e.action === "aim") {
    const lines = s.telegraphs.filter(
      (t) => t.kind === "gpt_wall" && t.ownerId === e.id,
    );
    e.actionTicks--;
    for (const t of lines) t.ticksLeft = e.actionTicks;
    if (!e.actionTicks) {
      build(f, e, lines);
      e.wallCycleCount = (e.wallCycleCount ?? 0) + 1;
      e.action = "rest";
      e.actionTicks = ticks(def.restSec);
      e.dirX = -dx;
      e.dirY = -dy;
    }
  } else if (e.action === "rest") {
    const step = def.retreatDistance / ticks(def.restSec);
    e.x += step * e.dirX;
    e.y += step * e.dirY;
    e.actionTicks--;
  } else {
    const speed =
      d > def.catchUp.distance
        ? pursuit(c, p.stats, def.catchUp)
        : d > def.keepDistanceMax
          ? def.moveSpeed
          : d < def.keepDistanceMin
            ? -def.moveSpeed
            : 0;
    e.x += (dx * speed) / Hz;
    e.y += (dy * speed) / Hz;
    e.actionTicks--;
  }
}

// 当前移动帧射击结算后再切换动作，避免把后撤末帧计入射击冷却。
export function finishGptMotion(f: Frame) {
  for (const e of f.s.enemies) {
    if (e.enemyId !== "gpt_boss" || e.actionTicks) continue;
    if (e.action === "move") warn(f, e);
    else if (e.action === "rest") {
      if (e.bossSkill === "gpt_wall" && warnAudit(f, e)) continue;
      e.bossSkill = null;
      e.action = "move";
      e.actionTicks = ticks(f.c.enemies.gpt_boss.moveSec);
      e.dirX = e.dirY = 0;
    }
  }
}
