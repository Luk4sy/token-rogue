import type {
  DeepReadonly,
  EnemyAction,
  EnemyId,
  GameState,
  ProjectileKind,
  TelegraphState,
  Tier,
  TurretState,
  WeaponId,
} from "../contract/types";

/** 四品阶配色（Spec 第 6 节）：白 / 蓝 / 紫 / 金橙 */
export const TIER_COLORS = [0xcbd5e1, 0x38bdf8, 0xa78bfa, 0xffb535] as const;
export const TIER_GLOWS = [0x94a3b8, 0x0ea5e9, 0x8b5cf6, 0xfbbf24] as const;

/** 双子配色（Spec 5.5 & mvp-art.md）：0 号金 #fbbf24，1 号紫粉 #e879f9，按 bossIndex 固定 */
export const TWIN_COLORS = [0xfbbf24, 0xe879f9] as const;

/** 广告炮台与双子开火前预警窗口：0.3s = 18 tick */
export const PRE_FIRE_WINDUP_TICKS = 18;
/** 分身炮台消失前闪烁窗口：1.5s = 90 tick */
export const TURRET_BLINK_TICKS = 90;
/** 同屏弹丸超过该阈值时，友方弹丸透明度自动降至 0.72 */
export const CROWDED_PROJECTILE_THRESHOLD = 25;
export const CROWDED_PLAYER_SHOT_ALPHA = 0.72;

export function isBossEnemy(enemyId: EnemyId): boolean {
  return enemyId === "gpt_boss" || enemyId === "grok_elite" || enemyId === "gemini_twin";
}

/**
 * 命中水花画在哪。Boss 的身体盖住整个判定圈，水花放在圈上朝着主角的那一点；其他怪返回 null，由各特效自己贴边。
 */
export function bossImpact(
  hit: { enemyId: EnemyId; x: number; y: number },
  radius: number,
  bodyX: number,
  bodyY: number,
): { x: number; y: number } | null {
  if (!isBossEnemy(hit.enemyId)) return null;
  const dx = bodyX - hit.x,
    dy = bodyY - hit.y;
  const far = Math.hypot(dx, dy) || 1;
  return { x: hit.x + (dx / far) * radius, y: hit.y + (dy / far) * radius };
}

/** 严格按 bossIndex 返回双子配色，死掉一只后另一只编号与配色都不变 */
export function getTwinColor(bossIndex: number): number {
  return bossIndex === 1 ? TWIN_COLORS[1] : TWIN_COLORS[0];
}

/** 敌人处于开火前 0.3s 预警状态：action === "move" 且 0 < shotCooldownTicks <= 18 */
export function isEnemyPreFiring(
  enemy: Pick<DeepReadonly<{ action: EnemyAction; shotCooldownTicks: number }>, "action" | "shotCooldownTicks">,
): boolean {
  return enemy.action === "move" && enemy.shotCooldownTicks > 0 && enemy.shotCooldownTicks <= PRE_FIRE_WINDUP_TICKS;
}

/** 分身炮台处于最后 1.5s（<= 90 tick）闪烁提示期 */
export function isTurretBlinking(turret: Pick<DeepReadonly<TurretState>, "ticksLeft">): boolean {
  return turret.ticksLeft > 0 && turret.ticksLeft <= TURRET_BLINK_TICKS;
}

export interface TelegraphCapsule {
  id: number;
  kind: TelegraphState["kind"];
  /** 胶囊线段起点（与 telegraph.x1/y1 严格一致） */
  x1: number;
  y1: number;
  /** 胶囊线段终点（与 telegraph.x2/y2 严格一致，含靠墙截断） */
  x2: number;
  y2: number;
  /** 胶囊总宽度（与 telegraph.width 严格一致） */
  width: number;
  /** 两端半圆半径，恒等于 width / 2 */
  capRadius: number;
  /** 线段长度 */
  length: number;
  /** 线段方向角（弧度） */
  angle: number;
  /** 预警进度 0..1 */
  progress: number;
}

/**
 * 预警线几何：严格使用 telegraph 的 (x1, y1)、(x2, y2) 和 width，
 * 两端半圆半径为 width / 2，绝不自行延长或缩短。
 */
export function buildTelegraphCapsule(tele: DeepReadonly<TelegraphState>): TelegraphCapsule {
  const dx = tele.x2 - tele.x1;
  const dy = tele.y2 - tele.y1;
  return {
    id: tele.id,
    kind: tele.kind,
    x1: tele.x1,
    y1: tele.y1,
    x2: tele.x2,
    y2: tele.y2,
    width: tele.width,
    capRadius: tele.width / 2,
    length: Math.hypot(dx, dy),
    angle: Math.atan2(dy, dx),
    progress: tele.ticksTotal > 0 ? Math.min(1, Math.max(0, 1 - tele.ticksLeft / tele.ticksTotal)) : 1,
  };
}

export interface PlannedEnemy {
  id: number;
  enemyId: EnemyId;
  bossIndex: number;
  x: number;
  y: number;
  radius: number;
  action: EnemyAction;
  preFiring: boolean;
  preFireProgress: number;
  accentColor: number;
}

export interface PlannedTurret {
  id: number;
  x: number;
  y: number;
  tier: Tier;
  aimAngle: number;
  blinking: boolean;
  ticksLeft: number;
}

export interface PlannedProjectile {
  id: number;
  kind: ProjectileKind;
  faction: "player" | "enemy";
  x: number;
  y: number;
  radius: number;
  tier: Tier | null;
  returning: boolean;
  angle: number;
  alpha: number;
}

export interface PlannedSpawnMarker {
  id: number;
  enemyId: EnemyId;
  x: number;
  y: number;
  isBoss: boolean;
  crossArm: number;
  ringRadius: number;
  progress: number;
}

export interface PlannedWeaponSlot {
  slot: number;
  weaponId: WeaponId;
  tier: Tier;
}

export interface StateVisualPlan {
  enemies: PlannedEnemy[];
  turrets: PlannedTurret[];
  projectiles: PlannedProjectile[];
  spawnMarkers: PlannedSpawnMarker[];
  telegraphs: TelegraphCapsule[];
  weapons: PlannedWeaponSlot[];
}

function lerp(prev: number, curr: number, alpha: number): number {
  return prev + (curr - prev) * alpha;
}

/**
 * 纯状态驱动的渲染计划：即使完全漏掉事件（events 为空），
 * 所有敌人、炮台、弹丸、刷怪预警、冲锋/换位预警线与环绕武器仍可完整正确呈现。
 */
export function buildStateVisualPlan(state: DeepReadonly<GameState>, alpha: number): StateVisualPlan {
  const enemies: PlannedEnemy[] = state.enemies.map((e) => {
    const preFiring = isEnemyPreFiring(e);
    const accentColor = e.enemyId === "gpt_boss" ? 0x10b981 :
      e.enemyId === "gemini_twin"
        ? getTwinColor(e.bossIndex)
        : e.enemyId === "grok_elite"
          ? 0xef4444
          : e.enemyId === "fat_slime"
            ? 0x84cc16
            : e.enemyId === "ad_turret"
              ? 0xfb923c
              : 0xf43f5e;
    return {
      id: e.id,
      enemyId: e.enemyId,
      bossIndex: e.bossIndex,
      x: lerp(e.prevX, e.x, alpha),
      y: lerp(e.prevY, e.y, alpha),
      radius: e.radius,
      action: e.action,
      preFiring,
      preFireProgress: preFiring ? 1 - e.shotCooldownTicks / PRE_FIRE_WINDUP_TICKS : 0,
      accentColor,
    };
  });

  const turrets: PlannedTurret[] = state.turrets.map((t) => ({
    id: t.id,
    x: lerp(t.prevX, t.x, alpha),
    y: lerp(t.prevY, t.y, alpha),
    tier: t.tier,
    aimAngle: Math.atan2(t.aimY, t.aimX),
    blinking: isTurretBlinking(t),
    ticksLeft: t.ticksLeft,
  }));

  const playerShotAlpha =
    state.projectiles.length > CROWDED_PROJECTILE_THRESHOLD ? CROWDED_PLAYER_SHOT_ALPHA : 0.96;

  const projectiles: PlannedProjectile[] = state.projectiles.map((p) => ({
    id: p.id,
    kind: p.kind,
    faction: p.faction,
    x: lerp(p.prevX, p.x, alpha),
    y: lerp(p.prevY, p.y, alpha),
    radius: p.radius,
    tier: p.tier,
    returning: p.returning,
    angle: Math.atan2(p.vy, p.vx),
    alpha: p.faction === "enemy" ? 1 : playerShotAlpha,
  }));

  const spawnMarkers: PlannedSpawnMarker[] = state.spawnMarkers.map((m) => {
    const isBoss = isBossEnemy(m.enemyId);
    const progress = m.ticksTotal > 0 ? Math.min(1, Math.max(0, 1 - m.ticksLeft / m.ticksTotal)) : 1;
    return {
      id: m.id,
      enemyId: m.enemyId,
      x: m.x,
      y: m.y,
      isBoss,
      // Boss 刷怪红叉为杂兵的 2 倍大
      crossArm: isBoss ? 24 : 12,
      ringRadius: isBoss ? 52 - progress * 20 : 26 - progress * 11,
      progress,
    };
  });

  const telegraphs = state.telegraphs.map(buildTelegraphCapsule);

  const weapons: PlannedWeaponSlot[] = [];
  for (let i = 0; i < state.weapons.length; i++) {
    const w = state.weapons[i];
    if (w) weapons.push({ slot: i, weaponId: w.weaponId, tier: w.tier });
  }

  return { enemies, turrets, projectiles, spawnMarkers, telegraphs, weapons };
}
