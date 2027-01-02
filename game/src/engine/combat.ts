import { orb } from "./skills";
import { hit } from "./damage";
import { inSight } from "./sight";
import { blockShot } from "./obstacle";
import {
  ARENA_WIDTH,
  ARENA_HEIGHT,
  TICKS_PER_SECOND as Hz,
  type ProjectileState,
} from "../contract/types";
import { dist } from "./movement";
import { ticks, type Frame } from "./state";

export { goldAmount } from "./damage";
export { collect } from "./pickup";

type Point = { x: number; y: number };
export { fire } from "./salvo";
function direction(from: Point, to: Point) {
  const d = dist(from, to);
  return d
    ? { x: (to.x - from.x) / d, y: (to.y - from.y) / d }
    : { x: 1, y: 0 };
}
function advance(f: Frame, b: ProjectileState) {
  const { s, c } = f;
  const boom =
    b.kind === "boomerang"
      ? c.weapons.boom_whale.tiers[b.tier! - 1]
      : undefined;
  if (boom && b.returning) {
    if (dist(b, s.player) <= boom.catchRadius) return false;
    const dir = direction(b, s.player);
    b.vx = dir.x * boom.returnSpeed;
    b.vy = dir.y * boom.returnSpeed;
  }
  b.prevX = b.x;
  b.prevY = b.y;
  b.x += b.vx / Hz;
  b.y += b.vy / Hz;
  b.ticksLeft--;
  if (b.curve && !b.returning) {
    const curve = b.curve,
      elapsed = curve.totalTicks - b.ticksLeft;
    const offset =
      -Math.sign(curve.nominalDeg) *
      curve.amplitude *
      Math.sin((2 * Math.PI * elapsed) / curve.totalTicks);
    const speed = Math.hypot(b.vx, b.vy);
    b.x = curve.x + (b.vx * elapsed) / Hz - (b.vy / speed) * offset;
    b.y = curve.y + (b.vy * elapsed) / Hz + (b.vx / speed) * offset;
  }
  if (!boom)
    return (
      (b.ticksLeft > 0 || b.faction === "player") &&
      b.x >= -b.radius &&
      b.y >= -b.radius &&
      b.x <= ARENA_WIDTH + b.radius &&
      b.y <= ARENA_HEIGHT + b.radius &&
      (b.faction !== "enemy" ||
        dist(b, s.player) <= (c.rules.enemyShotMaxDist ?? Infinity))
    );
  if (b.returning)
    return b.ticksLeft > 0 && dist(b, s.player) > boom.catchRadius;
  b.x = Math.min(ARENA_WIDTH, Math.max(0, b.x));
  b.y = Math.min(ARENA_HEIGHT, Math.max(0, b.y));
  return true;
}

export function shoot(f: Frame) {
  const { s, c } = f;
  s.projectiles = s.projectiles.filter((b) => {
    if (!advance(f, b)) return false;
    if (b.faction === "enemy") return true;
    if (blockShot(f, b)) return false;
    const prev = { x: b.prevX, y: b.prevY };
    const targets = s.enemies.filter(
      (e) =>
        e.hp > 0 &&
        Math.abs(b.x - e.x) <= b.radius + e.radius &&
        Math.abs(b.y - e.y) <= b.radius + e.radius &&
        !b.hitIds.includes(e.id) &&
        dist(b, e) <= b.radius + e.radius,
    );
    targets.sort((a, z) => dist(prev, a) - dist(prev, z) || a.id - z.id);
    for (const e of targets) {
      delete b.estimate;
      b.hitIds.push(e.id);
      hit(f, e, b.sourceWeapon!, b.tier!, b.damage, b.crit, b.shot);
      if (b.hitsLeft !== null && --b.hitsLeft === 0) return false;
    }
    // 折返点属于去程，结算后再清空命中记录。
    if (
      b.kind === "boomerang" &&
      !b.returning &&
      (b.ticksLeft <= 0 ||
        b.x === 0 ||
        b.y === 0 ||
        b.x === ARENA_WIDTH ||
        b.y === ARENA_HEIGHT)
    ) {
      delete b.estimate;
      b.returning = true;
      b.hitIds = [];
      b.ticksLeft = ticks(
        c.weapons.boom_whale.tiers[b.tier! - 1]!.maxReturnSec,
      );
    }
    // 水炮、塔弹先判定寿命最后一段，随后撤销弹体及其在途预估。
    return b.ticksLeft > 0;
  });
  s.enemies = s.enemies.filter((e) => e.hp > 0);
}

// 出场 tick 保留完整的首发倒计时，之后按 1/60 秒推进。
export function enemyFire(
  { s, c, events }: Frame,
  firstNewId: number,
  group: "boss" | "ad_turret",
) {
  const hold = ticks(c.rules.enemyHoldFireSec ?? 0);
  for (const e of s.enemies) {
    if (
      (e.enemyId !== "ad_turret" &&
        e.enemyId !== "gemini_twin" &&
        e.enemyId !== "gpt_boss") ||
      (e.enemyId === "ad_turret" ? "ad_turret" : "boss") !== group ||
      e.hp <= 0 ||
      e.bossPhase === "burnout" ||
      e.action !== "move" ||
      e.id >= firstNewId
    )
      continue;
    // 准备开火时离框，回到框内仍需完整预警。
    if (e.enemyId === "gpt_boss" && !inSight(s.player, e)) continue;
    if (e.shotCooldownTicks <= hold && !inSight(s.player, e)) {
      e.shotCooldownTicks = hold;
      continue;
    }
    if (--e.shotCooldownTicks > 0) continue;
    const cycle =
      e.bossPhase === "god" ? c.enemies.gemini_twin.phaseCycle : undefined;
    const ring = c.enemies.gemini_twin.skills?.purpleGodRing;
    if (
      cycle &&
      ring &&
      e.bossIndex === 1 &&
      s.enemies.some((q) => q !== e && q.enemyId === "gemini_twin")
    ) {
      const step = e.ringRotationStep ?? 0;
      for (let i = 0; i < ring.count; i++)
        orb(
          s,
          "gemini_twin",
          e,
          (step * ring.rotateStepDeg * Math.PI) / 180 +
            (2 * Math.PI * i) / ring.count,
          ring.speed,
          ring.radius,
          ring.damage,
        );
      e.ringRotationStep = step + 1;
      e.shotCooldownTicks = ticks(ring.intervalSec);
      events.push({
        type: "enemy_fired",
        id: e.id,
        enemyId: e.enemyId,
        x: e.x,
        y: e.y,
      });
      continue;
    }
    const shot =
        e.enemyId === "gpt_boss"
          ? c.enemies.gpt_boss.phases[e.gptPhase === 2 ? 1 : 0].shot
          : (cycle?.godShot ?? c.enemies[e.enemyId].shot),
      count =
        cycle &&
        !s.enemies.some(
          (other) => other !== e && other.enemyId === "gemini_twin",
        )
          ? cycle.godSoloShotCount
          : shot.count,
      dir = direction(e, s.player);
    e.shotCooldownTicks = ticks(shot.intervalSec);
    const { id, enemyId } = e;
    for (let i = 0; i < count; i++) {
      const index = i - (count - 1) / 2;
      const offset =
        enemyId === "gpt_boss" && !shot.spreadDeg ? index * 2 * shot.radius : 0;
      const x = e.x - dir.y * offset,
        y = e.y + dir.x * offset;
      const angle = (index * shot.spreadDeg * Math.PI) / 180;
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      s.projectiles.push({
        id: s.nextEntityId++,
        x,
        y,
        prevX: x,
        prevY: y,
        radius: shot.radius,
        kind: enemyId === "gemini_twin" ? "enemy_star" : "enemy_orb",
        sourceEnemy: enemyId,
        faction: "enemy",
        vx: (dir.x * cos - dir.y * sin) * shot.speed,
        vy: (dir.x * sin + dir.y * cos) * shot.speed,
        damage: shot.damage,
        crit: false,
        tier: null,
        sourceWeapon: null,
        ticksLeft:
          shot.maxTravel === null
            ? Number.MAX_SAFE_INTEGER
            : ticks(shot.maxTravel / shot.speed),
        hitsLeft: 1,
        hitIds: [],
        returning: false,
      });
    }
    events.push({ type: "enemy_fired", id, enemyId, x: e.x, y: e.y });
  }
}
