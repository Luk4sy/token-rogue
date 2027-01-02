import { gpt } from "./gpt";
import { mobWalls, playerWalls } from "./obstacle";
import { randomSpawnBox } from "./sight";
import {
  WALKABLE as bounds,
  TICKS_PER_SECOND as Hz,
  type EnemyState,
  type ProjectileState,
  type InputFrame,
  type MobId,
} from "../contract/types";
import { pursuit, random, speed, ticks, weighted, type Frame } from "./state";
import { twins, grok, isBoss, segmentDistance } from "./boss";
type Point = { x: number; y: number };
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function clamp(p: Point) {
  p.x = Math.max(bounds.minX, Math.min(bounds.maxX, p.x));
  p.y = Math.max(bounds.minY, Math.min(bounds.maxY, p.y));
}
export function move({ s, c, events }: Frame, input: InputFrame) {
  const p = s.player,
    r = c.rules;
  p.prevX = p.x;
  p.prevY = p.y;
  if (p.dashCooldownTicks > 0) p.dashCooldownTicks--;
  if (p.invulnTicks > 0) p.invulnTicks--;
  if (p.dashTicks > 0) p.dashTicks--;
  let dx = input.moveX,
    dy = input.moveY;
  if (
    !dx &&
    !dy &&
    input.pointer &&
    dist(p, input.pointer) > r.pointerStopDist
  ) {
    dx = input.pointer.x - p.x;
    dy = input.pointer.y - p.y;
  }
  const len = Math.hypot(dx, dy);
  if (!p.dashTicks && len) {
    p.facingX = dx / len;
    p.facingY = dy / len;
  }
  if (input.dash && !p.dashCooldownTicks && !p.dashTicks) {
    p.dashDirX = p.facingX;
    p.dashDirY = p.facingY;
    p.dashTicks = ticks(r.dash.durationSec);
    p.dashCooldownTicks = ticks(r.dash.cooldownSec);
    s.stats.dashCount++;
    events.push({
      type: "player_dashed",
      x: p.x,
      y: p.y,
      dirX: p.dashDirX,
      dirY: p.dashDirY,
    });
  }
  p.moving = !!(p.dashTicks || len);
  if (p.moving) {
    const d = (speed(c, p.stats) / Hz) * (p.dashTicks ? r.dash.speedMul : 1);
    p.x += d * (p.dashTicks ? p.dashDirX : p.facingX);
    p.y += d * (p.dashTicks ? p.dashDirY : p.facingY);
  }
  if (p.knockbackTicks > 0) {
    const d = r.hitKnockback.distance / ticks(r.hitKnockback.durationSec);
    p.x += p.knockbackDirX * d;
    p.y += p.knockbackDirY * d;
    p.knockbackTicks--;
  }
  clamp(p);
  playerWalls({ s, c, events });
}
export function spawn({ s, c, events }: Frame) {
  const w = s.wave,
    def = c.waves[w.wave - 1]!,
    r = c.rules,
    p = s.player;
  const area = randomSpawnBox(p, c.arenaMap?.spawnLead);
  const roll = () => random(s.rng, "spawn");
  const point = () => ({
    x: area.minX + roll() * (area.maxX - area.minX),
    y: area.minY + roll() * (area.maxY - area.minY),
  });
  // 正常按均匀分布拒绝采样。自定义内容把安全距离设得过大时也能结束。
  function safePoint() {
    for (let attempt = 0; attempt < 64; attempt++) {
      const q = point();
      if (dist(p, q) >= r.spawnMinPlayerDist) return q;
    }
    const corner = {
      x: p.x - area.minX > area.maxX - p.x ? area.minX : area.maxX,
      y: p.y - area.minY > area.maxY - p.y ? area.minY : area.maxY,
    };
    return dist(p, corner) >= r.spawnMinPlayerDist ? corner : null;
  }
  const warning = ticks(r.spawnWarningSec);
  function farthest(other?: Point) {
    const score = (q: Point) =>
      other ? Math.min(dist(p, q), dist(other, q)) : dist(p, q);
    let best = safePoint();
    if (!best) return null;
    for (let i = 1; i < r.spawnRetryCandidates; i++) {
      const q = safePoint();
      if (q && score(q) > score(best)) best = q;
    }
    return best;
  }
  s.spawnMarkers = s.spawnMarkers.filter((m) => {
    if (--m.ticksLeft > 0) return true;
    if (dist(p, m) < r.spawnMinPlayerDist) {
      if (w.ticksLeft <= warning) return false;
      const other =
        m.enemyId === "gemini_twin"
          ? (s.enemies.find((e) => e.enemyId === m.enemyId) ??
            s.spawnMarkers.find((q) => q !== m && q.enemyId === m.enemyId))
          : undefined;
      const best = farthest(other);
      if (!best) return false;
      Object.assign(m, best, { ticksLeft: warning });
      events.push({ type: "spawn_relocated", markerId: m.id, ...best });
      return true;
    }
    const { enemyId, x, y } = m,
      id = s.nextEntityId++,
      enemy = c.enemies[enemyId],
      hp = enemy.hp * (isBoss(enemyId) ? 1 : def.mobHpMul);
    const bossIndex = isBoss(enemyId) ? w.bossesSpawned++ : 0;
    s.enemies.push({
      id,
      x,
      y,
      prevX: x,
      prevY: y,
      enemyId,
      hp,
      maxHp: hp,
      radius: enemy.radius,
      bossIndex,
      ...(!isBoss(enemyId) && c.arenaMap && { farTicks: 0 }),
      bossPhase: "normal",
      bossPhaseTicks: 0,
      bossPhaseTotal: 0,
      phaseCharging: false,
      invulnerable: false,
      damageTakenMul: 1,
      immuneNotifyCooldownTicks: 0,
      action: "move",
      ...(enemy.id === "gpt_boss" ? { gptPhase: 1 as const } : {}),
      actionTicks:
        enemy.id === "gpt_boss"
          ? ticks(enemy.moveSec)
          : enemy.id === "grok_elite"
            ? ticks(enemy.chaseSec)
            : 0,
      shotCooldownTicks:
        enemy.id === "gpt_boss"
          ? ticks(enemy.phases[0].shot.intervalSec)
          : enemy.id === "ad_turret"
            ? ticks(enemy.shot.intervalSec / 2)
            : enemy.id === "gemini_twin"
              ? ticks((enemy.shot.intervalSec * (bossIndex + 1)) / 2)
              : 0,
      dirX: 0,
      dirY: 0,
      dashSpeed: 0,
      swapCooldownTicks: 0,
    });
    const count = ++s.stats.spawnedByEnemy[enemyId];
    const mvt = r.mobMovement;
    if (enemyId === "popup_bug" && mvt && count % mvt.flankEvery === 0) {
      const side = (count / mvt.flankEvery) % 2 ? 1 : -1;
      s.enemies.at(-1)!.flank = {
        x: -p.facingY * side * mvt.flankOffset || 0,
        y: p.facingX * side * mvt.flankOffset || 0,
        ticks: ticks(mvt.flankSec),
      };
    }
    events.push({ type: "enemy_spawned", id, enemyId, x, y });
    return false;
  });
  if (
    def.boss &&
    w.ticksTotal - w.ticksLeft === ticks(def.boss.atSec) - warning &&
    w.ticksLeft > warning
  ) {
    const { enemyId, count } = def.boss;
    for (let i = 0; i < count; i++) {
      const pos = farthest(i ? s.spawnMarkers.at(-1) : undefined);
      if (!pos) break;
      const id = s.nextEntityId++;
      s.spawnMarkers.push({
        id,
        enemyId,
        ...pos,
        ticksLeft: warning,
        ticksTotal: warning,
      });
      events.push({ type: "spawn_warned", markerId: id, enemyId, ...pos });
    }
  }
  if (--w.nextSpawnTicks > 0) return;
  w.nextSpawnTicks = ticks(def.spawnIntervalSec);
  if (w.ticksLeft <= warning) return;
  const count =
    def.spawnCountMin +
    Math.floor(roll() * (1 + def.spawnCountMax - def.spawnCountMin));
  for (
    let i = 0;
    i < count && s.enemies.length + s.spawnMarkers.length < r.maxAliveEnemies;
    i++
  ) {
    const enemyId = (Object.keys(def.mobWeights) as MobId[])[
      weighted(Object.values(def.mobWeights), roll())
    ]!;
    const pos = safePoint();
    // 同一随机点在刷怪框内作镜像，不额外消耗随机流，也不改变批次与数量。
    if (pos && r.mobMovement) {
      const { x: startX, y: startY } = pos;
      const occupied = [...s.enemies, ...s.spawnMarkers];
      const clearance = (q: Point) => {
        let gap = Infinity;
        for (const e of occupied) gap = Math.min(gap, dist(q, e) - c.enemies[e.enemyId].radius);
        if (s.dataNode) gap = Math.min(gap, dist(q, s.dataNode) - s.dataNode.radius);
        return gap;
      };
      let best = clearance(pos);
      for (const x of [startX, area.minX + area.maxX - startX]) {
        for (const y of [startY, area.minY + area.maxY - startY]) {
          const q = { x, y };
          if (dist(p, q) < r.spawnMinPlayerDist) continue;
          const gap = clearance(q);
          if (gap > best) {
            best = gap;
            Object.assign(pos, q);
          }
        }
      }
    }
    if (!pos) break;
    const id = s.nextEntityId++;
    s.spawnMarkers.push({
      id,
      enemyId,
      ...pos,
      ticksLeft: warning,
      ticksTotal: warning,
    });
    events.push({ type: "spawn_warned", markerId: id, enemyId, ...pos });
  }
}
// 返回 null 表示本帧站定。重击沿用史莱姆触伤，蓄力和恢复期间没有额外触伤。
function mobTarget({ s, c }: Frame, e: EnemyState, d: number): Point | null {
  const p = s.player, m = c.rules.mobMovement;
  if (!m || isBoss(e.enemyId)) return p;
  if (e.flank) {
    const q = { x: p.x + e.flank.x, y: p.y + e.flank.y };
    clamp(q);
    if (d > m.flankClose && e.flank.ticks-- > 0 && dist(q, p) >= m.flankClose - p.radius - e.radius)
      return q;
    delete e.flank;
  }
  if (e.enemyId === "ad_turret") {
    if (d < m.turretBack) e.turretMode = "back";
    else if (d >= m.turretResume) e.turretMode = "chase";
    else if (e.turretMode === "back" ? d >= m.turretHold : d <= m.turretStop)
      e.turretMode = "hold";
    if (e.turretMode === "hold") return null;
    if (e.turretMode === "back") {
      const q = { x: 2 * e.x - p.x, y: 2 * e.y - p.y };
      clamp(q);
      if (dist(q, e) < 1) {
        const sign = e.id % 2 ? 1 : -1;
        q.x = e.x + sign * (p.y - e.y);
        q.y = e.y - sign * (p.x - e.x);
        clamp(q);
      }
      return q;
    }
  }
  if (e.enemyId !== "fat_slime") return p;
  if (e.action === "aim") {
    if (--e.actionTicks === 0) {
      e.action = "rest";
      e.actionTicks = ticks(m.restSec);
    }
    return null;
  }
  if (e.action === "rest") {
    delete e.slam;
    if (--e.actionTicks > 0) return null;
    e.action = "move";
    e.slamCooldown = ticks(m.cooldownSec);
  } else if (e.slamCooldown) e.slamCooldown--;
  if (d <= m.slamRange && !e.slamCooldown && !s.telegraphs.length &&
      !s.enemies.some(other => other.action === "aim" || other.action === "dash" || other.slam)) {
    e.action = "aim";
    e.actionTicks = ticks(m.aimSec);
    e.slam = { radius: m.slamRadius, aimTicks: e.actionTicks };
    return null;
  }
  if (p.dashTicks || p.knockbackTicks || !p.moving) return p;
  const lead = Math.min(m.leadLimit, speed(c, p.stats) * m.leadSec);
  const q = { x: p.x + lead * p.facingX, y: p.y + lead * p.facingY };
  clamp(q);
  return q;
}

function fixed(e: EnemyState) {
  return isBoss(e.enemyId) || !!e.slam;
}

function spread({ s, c }: Frame) {
  const m = c.rules.mobMovement;
  if (!m) return;
  const push = s.enemies.map(() => ({ x: 0, y: 0 }));
  for (const [i, a] of s.enemies.entries()) {
    for (let j = i + 1; j < s.enemies.length; j++) {
      const b = s.enemies[j]!, r = a.radius + b.radius + m.softGap;
      if (Math.abs(a.x - b.x) >= r || Math.abs(a.y - b.y) >= r) continue;
      const d = dist(a, b);
      if (d >= r) continue;
      const k = (r - d) * m.softRatio;
      const x = d ? (a.x - b.x) * k / d : k, y = d ? (a.y - b.y) * k / d : 0;
      push[i]!.x += x;
      push[i]!.y += y;
      push[j]!.x -= x;
      push[j]!.y -= y;
    }
  }
  for (const [i, e] of s.enemies.entries()) {
    if (fixed(e)) continue;
    const { x, y } = push[i]!;
    const k = m.maxPush / Math.max(m.maxPush, Math.hypot(x, y));
    e.x += x * k;
    e.y += y * k;
    clamp(e);
  }
}

export function chase(f: Frame, firstNewId: number) {
  const { s, c } = f;
  for (const e of s.enemies) {
    if (e.immuneNotifyCooldownTicks) e.immuneNotifyCooldownTicks--;
    e.prevX = e.x;
    e.prevY = e.y;
    if (e.enemyId === "gpt_boss") {
      if (e.id < firstNewId) gpt(f, e);
      clamp(e);
      continue;
    }
    if (e.enemyId === "gemini_twin") continue;
    if (e.enemyId === "grok_elite") {
      grok(f, e, e.id >= firstNewId);
      if (e.action !== "move") continue;
    }
    const target = mobTarget(f, e, dist(e, s.player));
    if (!target) continue;
    const d = dist(e, target);
    if (!d) continue;
    const def = c.enemies[e.enemyId];
    const boost = "catchUp" in def ? def.catchUp : undefined;
    const speed =
      boost && d > boost.distance
        ? pursuit(c, s.player.stats, boost)
        : def.moveSpeed * (e.grokEnraged ? (c.enemies.grok_elite.skills?.enrageSpeedMul ?? 1) : 1);
    const k = Math.min(1, speed / Hz / d);
    e.x += (target.x - e.x) * k;
    e.y += (target.y - e.y) * k;
    if (s.obstacles?.length && !isBoss(e.enemyId)) mobWalls(s, e, true);
  }
  if (
    s.wave.bossesSpawned &&
    c.waves[s.wave.wave - 1]?.boss?.enemyId === "gemini_twin"
  ) {
    twins(f, firstNewId);
    for (const e of s.enemies) if (e.enemyId === "gemini_twin") clamp(e);
  }
  // Boss 抢占路径时撤掉重击，绝不把预警圆推到玩家脚下。
  for (const e of s.enemies) {
    if (e.slam && (s.telegraphs.length || s.enemies.some(b => isBoss(b.enemyId) &&
        (b.action === "dash" || dist(e, b) < e.radius + b.radius)))) {
      delete e.slam;
      e.action = "rest";
      e.actionTicks = ticks(c.rules.mobMovement!.restSec);
    }
  }
  spread(f);
  if (s.obstacles?.length)
    for (const e of s.enemies) if (!isBoss(e.enemyId)) mobWalls(s, e, false);
  // 实体按编号追加，移除时保序。挤开一对可能影响相邻对，迭代消除残余重叠。
  for (let pass = 0; pass < 16; pass++) {
    let overlap = false;
    for (const [i, a] of s.enemies.entries())
      for (let j = i + 1; j < s.enemies.length; j++) {
        const b = s.enemies[j]!,
          r = a.radius + b.radius;
        if (Math.abs(a.x - b.x) >= r || Math.abs(a.y - b.y) >= r) continue;
        const d = dist(a, b);
        if (d >= r - 1e-6) continue;
        const fixedA = fixed(a),
          fixedB = fixed(b);
        if (fixedA && fixedB) continue;
        overlap = true;
        const dx = d ? (a.x - b.x) / d : 1,
          dy = d ? (a.y - b.y) / d : 0;
        const offset = (r - d) / (fixedA || fixedB ? 1 : 2);
        if (!fixedA) {
          a.x += dx * offset;
          a.y += dy * offset;
          clamp(a);
        }
        if (!fixedB) {
          b.x -= dx * offset;
          b.y -= dy * offset;
          clamp(b);
        }
      }
    if (!overlap) break;
    if (s.obstacles?.length)
      for (const e of s.enemies) if (!isBoss(e.enemyId)) mobWalls(s, e, false);
  }
}
export function hurt({ s, c, events, impacts }: Frame, clearing = false) {
  const p = s.player;
  if (p.dashTicks || p.invulnTicks) return;
  type Source =
    EnemyState | ProjectileState | NonNullable<Frame["impacts"]>[number];
  let source: Source | undefined,
    damage = 0;
  function consider(body: Source, value: number, radius = body.radius) {
    if (
      value <= 0 ||
      value < damage ||
      (value === damage && source && body.id >= source.id)
    )
      return;
    const distance =
      "action" in body && body.action === "dash"
        ? segmentDistance(body, p)
        : dist(body, p);
    if (distance <= radius + p.radius) {
      source = body;
      damage = value;
    }
  }
  for (const e of s.enemies) {
    if (e.enemyId === "fat_slime" && e.action !== "move") {
      if (e.action === "rest" && e.slam)
        consider(e, c.enemies.fat_slime.contactDamage, e.slam.radius);
      continue;
    }
    consider(
      e,
      e.enemyId === "grok_elite" && e.action === "dash"
        ? c.enemies.grok_elite.dashDamage
        : c.enemies[e.enemyId].contactDamage,
    );
  }
  for (const b of s.projectiles)
    if (b.faction === "enemy") consider(b, b.damage);
  for (const area of impacts ?? [])
    if (s.enemies.some((e) => e.id === area.ownerId && e.hp > 0))
      consider(area, area.damage);
  for (const b of s.beams ?? []) {
    const dx = Math.cos(b.angle),
      dy = Math.sin(b.angle);
    const t = Math.max(
      0,
      Math.min(b.length, (p.x - b.x) * dx + (p.y - b.y) * dy),
    );
    consider(
      {
        id: b.id,
        ownerId: b.ownerId,
        enemyId: b.enemyId,
        x: b.x + t * dx,
        y: b.y + t * dy,
        radius: b.width / 2,
        damage: b.damage,
      },
      b.damage,
    );
  }
  if (!source) return;
  // 旧弹丸无来源字段时按原弹种回退。
  const killer =
    "enemyId" in source
      ? source.enemyId
      : (source.sourceEnemy ??
        (source.kind === "enemy_orb" ? "ad_turret" : "gemini_twin"));
  if ("kind" in source) s.projectiles.splice(s.projectiles.indexOf(source), 1);
  const d = dist(p, source);
  p.knockbackDirX = d ? (p.x - source.x) / d : 1;
  p.knockbackDirY = d ? (p.y - source.y) / d : 0;
  p.knockbackTicks = ticks(c.rules.hitKnockback.durationSec);
  p.invulnTicks = ticks(c.rules.hitInvulnSec);
  if (p.shieldTicks) {
    p.shieldTicks = p.shieldTotal = 0;
    events.push({
      type: "shield_blocked",
      blockedDamage: damage,
      x: p.x,
      y: p.y,
    });
    return;
  }
  p.hp = Math.max(0, p.hp - damage);
  s.stats.damageTaken += damage;
  if (!p.hp && !clearing) s.stats.killedBy = killer;
  events.push({
    type: "player_hit",
    damage,
    hp: clearing ? Math.max(1, p.hp) : p.hp,
    x: p.x,
    y: p.y,
  });
}
