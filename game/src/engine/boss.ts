import { enrage, axeWave, slam, afterDash, restGrok } from "./grok";
import { circle, plantMines } from "./skills";
import { inSight } from "./sight";
import {
  WALKABLE as bounds,
  TICKS_PER_SECOND as Hz,
  type EnemyState,
  type BossId,
  type EnemyId,
} from "../contract/types";
import { pursuit, speed, ticks, type Frame } from "./state";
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
  enrage(f, e);
  if (!born && e.action === "move") axeWave(f, e);
  function aim(chain: boolean) {
    e.action = "aim";
    e.bossSkill = chain ? "grok_dash2" : "grok_dash";
    e.dashChainLeft = e.grokEnraged && !chain ? 1 : 0;
    e.actionTicks = ticks(chain ? def.skills!.chainAimSec : def.aimSec);
    const d = Math.hypot(p.x - e.x, p.y - e.y);
    e.dirX = d ? (p.x - e.x) / d : 1;
    e.dirY = d ? (p.y - e.y) / d : 0;
    e.dashSpeed = def.dashSpeed;
    warn(f, e, endpoint(e, (ticks(def.dashSec) * e.dashSpeed) / Hz));
    if (chain)
      events.push({
        type: "boss_skill_warned",
        enemyId: "grok_elite",
        ownerId: e.id,
        skill: e.bossSkill,
        x: e.x,
        y: e.y,
        ticksTotal: e.actionTicks,
        telegraphIds: [s.telegraphs.at(-1)!.id],
      });
  }
  if (!born && --e.actionTicks === 0) {
    switch (e.action) {
      case "move": {
        if (!inSight(p, e)) {
          e.actionTicks = 1;
          break;
        }
        aim(false);
        break;
      }
      case "aim":
        if (e.bossSkill === "grok_slam") return slam(f, e);
        if (e.bossSkill === "grok_dash2") {
          if (!inSight(p, e)) {
            s.telegraphs = s.telegraphs.filter((t) => t.ownerId !== e.id);
            resetDirection(e);
            return restGrok(f, e);
          }
          events.push({
            type: "boss_skill_triggered",
            enemyId: "grok_elite",
            ownerId: e.id,
            skill: e.bossSkill,
            x: e.x,
            y: e.y,
          });
        }
        e.action = "dash";
        e.actionTicks = ticks(def.dashSec);
        s.telegraphs = s.telegraphs.filter((t) => t.ownerId !== e.id);
        events.push({ type: "boss_dashed", id: e.id, enemyId: "grok_elite" });
        break;
      case "dash":
        resetDirection(e);
        if (e.dashChainLeft && inSight(p, e)) aim(true);
        else afterDash(f, e);
        break;
      case "rest":
        e.action = "move";
        e.actionTicks = ticks(def.chaseSec);
        e.waveShotTicks = 0;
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
  e.bossSkill = null;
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
    if (phase === "god")
      for (const e of pair) {
        e.meteorTriggered = false;
        e.ringRotationStep = 0;
      }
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
    if (phase === "god" && def.skills && pair.length === 2) {
      const purple = pair.find((e) => e.bossIndex === 1)!;
      // 本帧切态后 enemyFire 还会递减一次。
      purple.shotCooldownTicks =
        ticks(def.skills.purpleGodRing.intervalSec) + 1;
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
  const meteor = def.skills?.meteor;
  if (
    meteor &&
    a.bossPhase === "god" &&
    !a.meteorTriggered &&
    a.bossPhaseTotal! - a.bossPhaseTicks! === ticks(meteor.triggerAtGodSec)
  ) {
    const p = s.player,
      owner = pair.find((e) => inSight(p, e) && e.action === "move");
    if (owner) {
      const total = ticks(meteor.warnSec),
        ids: number[] = [];
      for (const e of pair) {
        e.bossSkill = "twin_meteor";
        e.meteorTriggered = true;
      }
      for (let i = 0; i < meteor.count; i++) {
        // 中心、前方及侧方，静止时也保留三个清晰落点。冲刺不放大预判距离。
        const lead = meteor.leadSec * speed(c, p.stats);
        const forward = i % 2 ? lead : 0,
          side = i > 0 && i % 2 === 0 ? lead : 0;
        const x = Math.max(
          bounds.minX,
          Math.min(bounds.maxX, p.x + p.facingX * forward - p.facingY * side),
        );
        const y = Math.max(
          bounds.minY,
          Math.min(bounds.maxY, p.y + p.facingY * forward + p.facingX * side),
        );
        ids.push(
          circle(s, owner, "twin_meteor", { x, y }, meteor.radius, total),
        );
      }
      events.push({
        type: "boss_skill_warned",
        ownerId: owner.id,
        enemyId: "gemini_twin",
        skill: "twin_meteor",
        x: p.x,
        y: p.y,
        radius: meteor.radius,
        ticksTotal: total,
        telegraphIds: ids,
      });
    }
  }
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
        e.bossSkill = "twin_swap";
        e.actionTicks = ticks(
          forced && def.skills
            ? def.skills.tetherSwap.warnSec
            : def.swapWarnSec,
        );
        e.swapCooldownTicks = ticks(def.swapIntervalSec);
        e.dirX = dx / (d || 1);
        e.dirY = dy / (d || 1);
        e.dashSpeed = (d * Hz) / duration;
      }
      warn(f, a, b);
      if (forced && def.skills)
        events.push({
          type: "boss_skill_warned",
          enemyId: "gemini_twin",
          ownerId: a.id,
          skill: "twin_swap",
          x: a.x,
          y: a.y,
          ticksTotal: a.actionTicks,
          telegraphIds: [s.telegraphs.at(-1)!.id],
        });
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
      if (
        e === a &&
        b &&
        def.skills &&
        a.bossPhase === "god" &&
        s.telegraphs.some(
          (t) =>
            t.kind === "gemini_swap" &&
            t.ticksTotal === ticks(def.skills!.tetherSwap.warnSec),
        ) &&
        inSight(s.player, a) &&
        inSight(s.player, b)
      ) {
        plantMines(f, a);
        events.push({
          type: "boss_skill_triggered",
          enemyId: "gemini_twin",
          ownerId: a.id,
          skill: "twin_swap",
          x: a.x,
          y: a.y,
          count: def.skills.tetherSwap.mineCount,
        });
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
            ? pursuit(c, s.player.stats, def.catchUp)
            : def.moveSpeed) / Hz,
      ux = d ? dx / d : 1,
      uy = d ? dy / d : 0;
    const radial =
      d < def.keepDistanceMin ? 1 : d > def.keepDistanceMax ? -1 : 0;
    e.x += step * (radial ? radial * ux : -uy);
    e.y += step * (radial ? radial * uy : ux);
  }
}
