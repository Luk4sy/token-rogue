import { inSight } from "./sight";
import {
  WALKABLE as bounds,
  TICKS_PER_SECOND as Hz,
  type EnemyState,
  type BossId,
  type EnemyId,
} from "../contract/types";
import { ticks, type Frame } from "./state";
export function isBoss(id: EnemyId): id is BossId {
  return id === "grok_elite" || id === "gemini_twin" || id === "gpt_boss";
}
type Point = { x: number; y: number };
function limit(x: number, dx: number, min: number, max: number) {
  return dx === 0 ? Infinity : Math.max(0, ((dx > 0 ? max : min) - x) / dx);
}
// 在第一次撞墙时截断整条路径，预警与实际位移共用。
function endpoint(e: EnemyState, length: number) {
  const d = Math.min(
    length,
    limit(e.x, e.dirX, bounds.minX, bounds.maxX),
    limit(e.y, e.dirY, bounds.minY, bounds.maxY),
  );
  return { x: e.x + e.dirX * d, y: e.y + e.dirY * d };
}
function warn({ s, events }: Frame, e: EnemyState, to: Point) {
  if (!isBoss(e.enemyId)) return;
  const id = s.nextEntityId++;
  s.telegraphs.push({
    id,
    ownerId: e.id,
    kind: e.enemyId === "grok_elite" ? "grok_dash" : "gemini_swap",
    x1: e.x,
    y1: e.y,
    x2: to.x,
    y2: to.y,
    width: e.radius * 2,
    ticksLeft: e.actionTicks,
    ticksTotal: e.actionTicks,
  });
  events.push({
    type: "dash_warned",
    ownerId: e.id,
    enemyId: e.enemyId,
    telegraphId: id,
  });
}
function resetDirection(e: EnemyState) {
  e.dirX = e.dirY = e.dashSpeed = 0;
}
export function grok(f: Frame, e: EnemyState, born: boolean) {
  const { s, c, events } = f,
    p = s.player,
    def = c.enemies.grok_elite;
  if (!born && --e.actionTicks === 0) {
    switch (e.action) {
      case "move": {
        if (!inSight(p, e)) {
          e.actionTicks = 1;
          break;
        }
        e.action = "aim";
        e.actionTicks = ticks(def.aimSec);
        const d = Math.hypot(p.x - e.x, p.y - e.y);
        e.dirX = d ? (p.x - e.x) / d : 1;
        e.dirY = d ? (p.y - e.y) / d : 0;
        e.dashSpeed = def.dashSpeed;
        warn(f, e, endpoint(e, (ticks(def.dashSec) * e.dashSpeed) / Hz));
        break;
      }
      case "aim":
        e.action = "dash";
        e.actionTicks = ticks(def.dashSec);
        s.telegraphs = s.telegraphs.filter((t) => t.ownerId !== e.id);
        events.push({ type: "boss_dashed", id: e.id, enemyId: "grok_elite" });
        break;
      case "dash":
        e.action = "rest";
        e.actionTicks = ticks(def.restSec);
        resetDirection(e);
        break;
      case "rest":
        e.action = "move";
        e.actionTicks = ticks(def.chaseSec);
        break;
    }
  }
  if (e.action === "aim")
    s.telegraphs.find((t) => t.ownerId === e.id)!.ticksLeft = e.actionTicks;
  if (e.action === "dash") Object.assign(e, endpoint(e, e.dashSpeed / Hz));
}
export function segmentDistance(e: EnemyState, p: Point) {
  const dx = e.x - e.prevX,
    dy = e.y - e.prevY;
  const t = Math.max(
    0,
    Math.min(
      1,
      ((p.x - e.prevX) * dx + (p.y - e.prevY) * dy) / (dx * dx + dy * dy || 1),
    ),
  );
  return Math.hypot(p.x - e.prevX - t * dx, p.y - e.prevY - t * dy);
}

function unlock(e: EnemyState) {
  e.action = "move";
  e.actionTicks = 0;
  resetDirection(e);
}
export function twinDown({ s }: Frame) {
  s.telegraphs = s.telegraphs.filter((t) => t.kind !== "gemini_swap");
  for (const e of s.enemies)
    if (e.enemyId === "gemini_twin" && e.hp > 0) {
      if (e.action === "aim") unlock(e);
      e.swapCooldownTicks = 0;
    }
}
// 存活队首保存共享时钟，每帧同步给另一只，延迟落地或队首死亡都能接续。
function cycleTwins({ s, c, events }: Frame, pair: EnemyState[]) {
  const def = c.enemies.gemini_twin,
    r = def.phaseCycle;
  if (!r) return false;
  const a = pair[0]!;
  let phase = a.bossPhase ?? "normal",
    total = a.bossPhaseTotal || ticks(r.firstNormalSec);
  let left = a.bossPhaseTotal ? Math.max(0, a.bossPhaseTicks! - 1) : total;
  if (
    left === 0 &&
    !pair.some(
      (e) => e.action === "dash" && e.actionTicks > 1 && phase === "god",
    )
  ) {
    const from = phase;
    phase = from === "normal" ? "god" : from === "god" ? "burnout" : "normal";
    const durationSec =
      phase === "god"
        ? r.godSec
        : phase === "normal"
          ? r.normalSec
          : r.burnoutSec;
    left = total = ticks(durationSec);
    if (phase === "burnout") {
      for (const e of pair) if (e.action === "aim") unlock(e);
      s.telegraphs = s.telegraphs.filter((t) => t.kind !== "gemini_swap");
    } else {
      // 保留即将发射的一轮，按新形态的半周期错开另一只。
      const interval = ticks(
        phase === "god" ? r.godShot.intervalSec : def.shot.intervalSec,
      );
      const [next, other] = [...pair].sort(
        (x, y) => x.shotCooldownTicks - y.shotCooldownTicks,
      );
      next!.shotCooldownTicks = Math.min(
        next!.shotCooldownTicks,
        other ? interval / 2 : interval,
      );
      if (other)
        other.shotCooldownTicks = next!.shotCooldownTicks + interval / 2;
    }
    events.push({
      type: "boss_phase_changed",
      enemyId: "gemini_twin",
      from,
      to: phase,
      durationSec,
      damageTakenMul:
        phase === "god" ? 0 : phase === "burnout" ? r.burnoutDamageMul : 1,
    });
  }
  for (const e of pair) {
    e.bossPhase = phase;
    e.bossPhaseTicks = left;
    e.bossPhaseTotal = total;
    e.invulnerable = phase === "god";
    e.damageTakenMul = e.invulnerable
      ? 0
      : phase === "burnout"
        ? r.burnoutDamageMul
        : 1;
    e.phaseCharging = phase === "normal" && left <= ticks(r.chargeWarnSec);
  }
  return phase === "god" && total - left === ticks(r.godForcedSwapAtSec);
}
export function twins(f: Frame, firstNewId: number) {
  const { s, c, events } = f,
    def = c.enemies.gemini_twin;
  const pair = s.enemies.filter((e) => e.enemyId === "gemini_twin");
  const [a, b] = pair;
  if (!a) return;
  const forced = cycleTwins(f, pair);
  const burnout = a.bossPhase === "burnout";
  const duration = ticks(def.swapDashSec);
  if (b) {
    let left =
      b.id >= firstNewId ? ticks(def.swapIntervalSec) : a.swapCooldownTicks - 1;
    const ready =
      !burnout &&
      a.action === "move" &&
      b.action === "move" &&
      inSight(s.player, a) &&
      inSight(s.player, b);
    if (forced && ready) left = 0;
    if (left <= 0 && !ready) left = 1;
    a.swapCooldownTicks = b.swapCooldownTicks = left;
    if (left === 0) {
      for (const e of pair) {
        const to = e === a ? b : a;
        const dx = to.x - e.x,
          dy = to.y - e.y,
          d = Math.hypot(dx, dy);
        e.action = "aim";
        e.actionTicks = ticks(def.swapWarnSec);
        e.swapCooldownTicks = ticks(def.swapIntervalSec);
        e.dirX = dx / (d || 1);
        e.dirY = dy / (d || 1);
        e.dashSpeed = (d * Hz) / duration;
      }
      warn(f, a, b);
      return;
    }
  }
  for (const e of pair) {
    if (e.action === "aim") {
      if (--e.actionTicks > 0) {
        s.telegraphs.find((t) => t.kind === "gemini_swap")!.ticksLeft =
          e.actionTicks;
        continue;
      }
      s.telegraphs = s.telegraphs.filter((t) => t.kind !== "gemini_swap");
      e.action = "dash";
      e.actionTicks = duration;
      events.push({ type: "boss_dashed", enemyId: "gemini_twin", id: e.id });
    } else if (e.action === "dash" && --e.actionTicks === 0) unlock(e);
    if (e.action === "dash") {
      e.x += (e.dirX * e.dashSpeed) / Hz;
      e.y += (e.dirY * e.dashSpeed) / Hz;
      continue;
    }
    const dx = e.x - s.player.x,
      dy = e.y - s.player.y,
      d = Math.hypot(dx, dy);
    const step =
        (burnout
          ? def.moveSpeed * def.phaseCycle!.burnoutSpeedMul
          : def.catchUp && d > def.catchUp.distance
            ? def.catchUp.speed
            : def.moveSpeed) / Hz,
      ux = d ? dx / d : 1,
      uy = d ? dy / d : 0;
    const radial =
      d < def.keepDistanceMin ? 1 : d > def.keepDistanceMax ? -1 : 0;
    e.x += step * (radial ? radial * ux : -uy);
    e.y += step * (radial ? radial * uy : ux);
  }
}
