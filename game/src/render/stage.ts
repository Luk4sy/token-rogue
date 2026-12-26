import { Application, BitmapText, Container, Graphics, Sprite, type Texture } from "pixi.js";
import type {
  DeepReadonly,
  EnemyId,
  GameState,
  RenderFrame,
  StageRenderer,
} from "../contract/types";
import { ARENA_HEIGHT, ARENA_WIDTH, WALKABLE, WEAPON_SLOT_COUNT } from "../contract/types";
import {
  FxSystem,
  MAX_BOSS_GHOSTS,
  MAX_DASH_GHOSTS,
  MAX_FLOATING_TEXTS,
  MAX_PARTICLES,
  MAX_SHOCKWAVES,
} from "./fxState";
import { createStageTextures, DAMAGE_FONT_NAME, type StageTextures } from "./textures";
import { clientToArena, computeViewport } from "./viewport";
import {
  buildTelegraphCapsule,
  CROWDED_PLAYER_SHOT_ALPHA,
  CROWDED_PROJECTILE_THRESHOLD,
  getTwinColor,
  isBossEnemy,
  isEnemyPreFiring,
  isTurretBlinking,
  PRE_FIRE_WINDUP_TICKS,
  TIER_COLORS,
  TWIN_COLORS,
} from "./visualModel";

const HERO_DISPLAY_SIZE = 88;
const WEAPON_ORBIT_RADIUS = 52;

function lerp(prev: number, curr: number, alpha: number): number {
  return prev + (curr - prev) * alpha;
}

export interface PixiStageOptions {
  /** 仅在 Vitest 无画布测试模式下跳过 Pixi 初始化；真实浏览器（dev/prod）恒为 false */
  headlessTestMode?: boolean;
}

/** 绘制机房深蓝网格地板与可行走边界框（只画一次） */
function buildArenaFloor(): Graphics {
  const g = new Graphics();

  g.rect(0, 0, ARENA_WIDTH, ARENA_HEIGHT).fill(0x071222);

  const walkW = WALKABLE.maxX - WALKABLE.minX;
  const walkH = WALKABLE.maxY - WALKABLE.minY;
  g.rect(WALKABLE.minX, WALKABLE.minY, walkW, walkH).fill(0x0b1a30);

  for (let x = 40; x < ARENA_WIDTH; x += 40) {
    const major = x % 160 === 0;
    g.moveTo(x, 0)
      .lineTo(x, ARENA_HEIGHT)
      .stroke({ color: major ? 0x1d3b66 : 0x122642, width: major ? 1.4 : 1, alpha: major ? 0.72 : 0.48 });
  }
  for (let y = 40; y < ARENA_HEIGHT; y += 40) {
    const major = y % 160 === 0;
    g.moveTo(0, y)
      .lineTo(ARENA_WIDTH, y)
      .stroke({ color: major ? 0x1d3b66 : 0x122642, width: major ? 1.4 : 1, alpha: major ? 0.72 : 0.48 });
  }

  const cx = ARENA_WIDTH / 2;
  const cy = ARENA_HEIGHT / 2;
  g.circle(cx, cy, 128).stroke({ color: 0x1d3f6e, width: 1.5, alpha: 0.45 });
  g.circle(cx, cy, 62).stroke({ color: 0x1d3f6e, width: 1, alpha: 0.35 });
  g.moveTo(cx - 24, cy).lineTo(cx + 24, cy).stroke({ color: 0x25508a, width: 1.2, alpha: 0.5 });
  g.moveTo(cx, cy - 24).lineTo(cx, cy + 24).stroke({ color: 0x25508a, width: 1.2, alpha: 0.5 });

  g.rect(1, 1, ARENA_WIDTH - 2, ARENA_HEIGHT - 2).stroke({ color: 0x1e3a5f, width: 2 });
  g.rect(WALKABLE.minX, WALKABLE.minY, walkW, walkH).stroke({
    color: 0x38bdf8,
    width: 2,
    alpha: 0.42,
  });

  const corner = 22;
  const drawCorner = (x: number, y: number, dx: number, dy: number) => {
    g.moveTo(x, y + dy * corner)
      .lineTo(x, y)
      .lineTo(x + dx * corner, y)
      .stroke({ color: 0x67e8f9, width: 3, alpha: 0.85, cap: "square" });
  };
  drawCorner(WALKABLE.minX, WALKABLE.minY, 1, 1);
  drawCorner(WALKABLE.maxX, WALKABLE.minY, -1, 1);
  drawCorner(WALKABLE.minX, WALKABLE.maxY, 1, -1);
  drawCorner(WALKABLE.maxX, WALKABLE.maxY, -1, -1);

  return g;
}

/** 构造主角判定点图形：半径 12px 半透明细环 + 半径 4px 中心白点加深蓝描边 */
function buildHitboxGraphic(radius: number): Graphics {
  const g = new Graphics();
  g.circle(0, 0, radius).stroke({ color: 0x07152b, width: 3.4, alpha: 0.72 });
  g.circle(0, 0, radius).stroke({ color: 0xffffff, width: 1.6, alpha: 0.92 });
  g.circle(0, 0, 4).fill(0xffffff).stroke({ color: 0x0b254a, width: 2 });
  return g;
}

function enemyTextureOf(
  textures: StageTextures,
  enemyId: EnemyId,
  bossIndex: number,
  flashing: boolean,
  resting = false,
): Texture {
  if (flashing) {
    switch (enemyId) {
      case "popup_bug":
        return textures.popupBugFlash;
      case "ad_turret":
        return textures.adTurretFlash;
      case "fat_slime":
        return textures.fatSlimeFlash;
      case "grok_elite":
        return textures.grokEliteFlash;
      case "gemini_twin":
        return textures.geminiTwinFlash;
    }
  }
  switch (enemyId) {
    case "popup_bug":
      return textures.popupBug;
    case "ad_turret":
      return textures.adTurret;
    case "fat_slime":
      return textures.fatSlime;
    case "grok_elite":
      return resting ? textures.grokRest : textures.grokElite;
    case "gemini_twin":
      return bossIndex === 1 ? textures.geminiTwin1 : textures.geminiTwin0;
  }
}

function enemyBaseRadius(enemyId: EnemyId): number {
  switch (enemyId) {
    case "popup_bug":
      return 15;
    case "ad_turret":
      return 18;
    case "fat_slime":
      return 24;
    case "grok_elite":
      return 30;
    case "gemini_twin":
      return 26;
  }
}

class SpritePool {
  private readonly sprites: Sprite[] = [];
  private used = 0;
  private readonly parent: Container;
  private readonly defaultTexture: Texture;

  constructor(parent: Container, defaultTexture: Texture, prewarm = 0) {
    this.parent = parent;
    this.defaultTexture = defaultTexture;
    for (let i = 0; i < prewarm; i++) {
      this.createSprite();
    }
  }

  begin(): void {
    this.used = 0;
  }

  acquire(texture?: Texture): Sprite {
    const sprite = this.used < this.sprites.length ? this.sprites[this.used]! : this.createSprite();
    this.used++;
    if (texture && sprite.texture !== texture) {
      sprite.texture = texture;
    }
    sprite.visible = true;
    return sprite;
  }

  end(): void {
    for (let i = this.used; i < this.sprites.length; i++) {
      this.sprites[i]!.visible = false;
    }
  }

  private createSprite(): Sprite {
    const sprite = new Sprite(this.defaultTexture);
    sprite.anchor.set(0.5);
    sprite.visible = false;
    this.parent.addChild(sprite);
    this.sprites.push(sprite);
    return sprite;
  }
}

export function createPixiStage(options: PixiStageOptions = {}): StageRenderer {
  const headlessTestMode = options.headlessTestMode ?? import.meta.env.MODE === "test";
  let app: Application | null = null;
  let fallbackCanvas: HTMLCanvasElement | null = null;
  let hostEl: HTMLElement | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let textures: StageTextures | null = null;
  let destroyed = false;

  const fx = new FxSystem();

  let arenaRoot: Container | null = null;
  let arenaMask: Graphics | null = null;
  let telegraphGraphic: Graphics | null = null;
  let pickupPool: SpritePool | null = null;
  let turretBasePool: SpritePool | null = null;
  let turretBarrelPool: SpritePool | null = null;
  let turretRingGraphic: Graphics | null = null;
  let playerProjPool: SpritePool | null = null;
  let beamGraphic: Graphics | null = null;
  let bossGhostPool: SpritePool | null = null;
  let enemyPool: SpritePool | null = null;
  let enemyOverlayPool: SpritePool | null = null;
  let weaponSprites: Sprite[] = [];
  let dashGhostPool: SpritePool | null = null;
  let footAuraSprite: Sprite | null = null;
  let heroSprite: Sprite | null = null;
  let particlePool: SpritePool | null = null;
  let shockwavePool: SpritePool | null = null;
  let hitboxGraphic: Graphics | null = null;
  let hitboxRadiusDrawn = 12;
  let enemyProjPool: SpritePool | null = null;
  let floatingTextSprites: BitmapText[] = [];

  let cachedWidth = 0;
  let cachedHeight = 0;
  let heroFacingFlip = -1;
  let heroWalkPhase = 0;
  let weaponOrbitAngle = 0;

  const syncLayout = (shakeX = 0, shakeY = 0) => {
    if (!app || !hostEl || !arenaRoot || !arenaMask) return;
    const rect = hostEl.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (w !== cachedWidth || h !== cachedHeight) {
      cachedWidth = w;
      cachedHeight = h;
      app.renderer.resize(w, h);
    }
    const vp = computeViewport(w, h);
    arenaRoot.position.set(vp.offsetX + shakeX * vp.scale, vp.offsetY + shakeY * vp.scale);
    arenaRoot.scale.set(vp.scale);

    arenaMask.clear();
    arenaMask.rect(vp.offsetX, vp.offsetY, vp.arenaPixelWidth, vp.arenaPixelHeight).fill(0xffffff);
  };

  /**
   * 渲染刷怪预警红叉与 Boss 冲锋/换位预警线：
   * 预警线严格使用 telegraph 的 (x1, y1)、(x2, y2) 和 width，两端半圆半径 = width / 2，
   * 绝不自行延长或缩短。
   */
  const renderTelegraphs = (state: DeepReadonly<GameState>) => {
    if (!telegraphGraphic) return;
    telegraphGraphic.clear();

    // 1. Boss 冲锋红线 / 双子换位线（精确胶囊范围 + 醒目描边 + 内部箭头）
    for (const tele of state.telegraphs) {
      const cap = buildTelegraphCapsule(tele);
      const pulse = 0.5 + 0.5 * Math.sin(fx.elapsedMs * 0.028 + tele.id);
      const isSwap = cap.kind === "gemini_swap";

      const fillColor = isSwap ? 0xf59e0b : 0xef4444;
      const borderColor = isSwap ? 0xfbbf24 : 0xff4d6d;
      const secondaryColor = isSwap ? 0xe879f9 : 0xffffff;

      // 精确碰撞范围填充：线宽 = width、round 端点即两端半圆（半径 = width / 2）
      if (cap.length > 0.001) {
        telegraphGraphic
          .moveTo(cap.x1, cap.y1)
          .lineTo(cap.x2, cap.y2)
          .stroke({
            color: fillColor,
            width: cap.width,
            alpha: 0.2 + cap.progress * 0.22 + pulse * 0.06,
            cap: "round",
          });
      } else {
        telegraphGraphic.circle(cap.x1, cap.y1, cap.capRadius).fill({
          color: fillColor,
          alpha: 0.22 + cap.progress * 0.22,
        });
      }

      // 精确胶囊外轮廓描边（两条侧边线 + 两端精确半圆弧，与碰撞包络像素一致）
      const nx = cap.length > 0.001 ? -(cap.y2 - cap.y1) / cap.length : 0;
      const ny = cap.length > 0.001 ? (cap.x2 - cap.x1) / cap.length : 1;
      const r = cap.capRadius;
      const borderAlpha = 0.78 + pulse * 0.22;

      if (cap.length > 0.001) {
        telegraphGraphic
          .moveTo(cap.x1 + nx * r, cap.y1 + ny * r)
          .lineTo(cap.x2 + nx * r, cap.y2 + ny * r)
          .moveTo(cap.x1 - nx * r, cap.y1 - ny * r)
          .lineTo(cap.x2 - nx * r, cap.y2 - ny * r)
          .stroke({ color: borderColor, width: 2.8, alpha: borderAlpha });

        // 起点与终点精确半圆外弧（先 moveTo 到弧起点，避免与上一笔连出内部斜线）
        const startA1 = cap.angle + Math.PI / 2;
        const startA2 = cap.angle - Math.PI / 2;
        telegraphGraphic
          .moveTo(cap.x1 + Math.cos(startA1) * r, cap.y1 + Math.sin(startA1) * r)
          .arc(cap.x1, cap.y1, r, startA1, cap.angle + (Math.PI * 3) / 2)
          .stroke({ color: isSwap ? TWIN_COLORS[0] : borderColor, width: 2.8, alpha: borderAlpha });
        telegraphGraphic
          .moveTo(cap.x2 + Math.cos(startA2) * r, cap.y2 + Math.sin(startA2) * r)
          .arc(cap.x2, cap.y2, r, startA2, cap.angle + Math.PI / 2)
          .stroke({ color: isSwap ? TWIN_COLORS[1] : borderColor, width: 2.8, alpha: borderAlpha });

        // 中心高对比警示中线与方向箭头（不超出 x1..x2）
        telegraphGraphic
          .moveTo(cap.x1, cap.y1)
          .lineTo(cap.x2, cap.y2)
          .stroke({ color: secondaryColor, width: 2.2, alpha: 0.55 + cap.progress * 0.4 });

        const ux = Math.cos(cap.angle);
        const uy = Math.sin(cap.angle);
        const spacing = 46;
        const chevronCount = Math.max(1, Math.floor(cap.length / spacing));
        for (let i = 1; i <= chevronCount; i++) {
          const t = ((i - 0.5) / chevronCount + ((fx.elapsedMs * 0.0016) % 1) / chevronCount) % 1;
          const dist = t * cap.length;
          if (dist < 14 || dist > cap.length - 14) continue;
          const cx = cap.x1 + ux * dist;
          const cy = cap.y1 + uy * dist;
          const wing = Math.min(12, r * 0.42);
          const dir = isSwap && i % 2 === 0 ? -1 : 1;
          telegraphGraphic
            .moveTo(cx - ux * wing * dir + nx * wing, cy - uy * wing * dir + ny * wing)
            .lineTo(cx + ux * 4 * dir, cy + uy * 4 * dir)
            .lineTo(cx - ux * wing * dir - nx * wing, cy - uy * wing * dir - ny * wing)
            .stroke({ color: 0xffffff, width: 2.4, alpha: 0.72 + pulse * 0.25, cap: "round", join: "round" });
        }
      } else {
        telegraphGraphic.circle(cap.x1, cap.y1, r).stroke({ color: borderColor, width: 2.8, alpha: borderAlpha });
      }
    }

    // 2. 地面红叉刷怪预警（Boss 出场预警比杂兵大一倍）
    for (const marker of state.spawnMarkers) {
      const progress = marker.ticksTotal > 0 ? 1 - marker.ticksLeft / marker.ticksTotal : 1;
      const pulse = 0.6 + 0.4 * Math.sin(fx.elapsedMs * 0.024 + marker.id);
      const boss = isBossEnemy(marker.enemyId);

      if (boss) {
        const outerR = 54 - progress * 16;
        const innerR = 30 - progress * 8;
        const crossSize = 24 + pulse * 5;
        const accent = marker.enemyId === "gemini_twin" ? 0xfbbf24 : 0xff3b5c;

        telegraphGraphic
          .circle(marker.x, marker.y, outerR)
          .fill({ color: 0xef4444, alpha: 0.14 + progress * 0.16 })
          .stroke({ color: accent, width: 3.4, alpha: 0.65 + progress * 0.35 });
        telegraphGraphic
          .circle(marker.x, marker.y, innerR)
          .stroke({ color: 0xffffff, width: 2, alpha: 0.55 + pulse * 0.35 });
        telegraphGraphic
          .moveTo(marker.x - crossSize, marker.y - crossSize)
          .lineTo(marker.x + crossSize, marker.y + crossSize)
          .moveTo(marker.x + crossSize, marker.y - crossSize)
          .lineTo(marker.x - crossSize, marker.y + crossSize)
          .stroke({ color: 0xff2a55, width: 5.5, alpha: 0.8 + pulse * 0.2, cap: "round" });
        telegraphGraphic
          .moveTo(marker.x - crossSize * 0.72, marker.y - crossSize * 0.72)
          .lineTo(marker.x + crossSize * 0.72, marker.y + crossSize * 0.72)
          .moveTo(marker.x + crossSize * 0.72, marker.y - crossSize * 0.72)
          .lineTo(marker.x - crossSize * 0.72, marker.y + crossSize * 0.72)
          .stroke({ color: 0xfef08a, width: 2.2, alpha: 0.9, cap: "round" });
      } else {
        const ringRadius = 26 - progress * 11;
        const crossSize = 11 + pulse * 3;
        telegraphGraphic
          .circle(marker.x, marker.y, ringRadius)
          .fill({ color: 0xef4444, alpha: 0.1 + progress * 0.14 })
          .stroke({ color: 0xf87171, width: 2, alpha: 0.45 + progress * 0.5 });
        telegraphGraphic
          .moveTo(marker.x - crossSize, marker.y - crossSize)
          .lineTo(marker.x + crossSize, marker.y + crossSize)
          .moveTo(marker.x + crossSize, marker.y - crossSize)
          .lineTo(marker.x - crossSize, marker.y + crossSize)
          .stroke({ color: 0xff4d6d, width: 3.2, alpha: 0.65 + pulse * 0.35, cap: "round" });
      }
    }
  };

  const renderPickups = (
    state: DeepReadonly<GameState>,
    alpha: number,
    playerX: number,
    playerY: number,
  ) => {
    if (!pickupPool || !textures) return;
    pickupPool.begin();
    const isSweep = state.phase === "wave_sweep";
    const sweepRatio = isSweep ? Math.min(1, state.wave.sweepTicksLeft / 54) : 0;

    for (const p of state.pickups) {
      let x = lerp(p.prevX, p.x, alpha);
      let y = lerp(p.prevY, p.y, alpha);

      if (isSweep) {
        const dx = playerX - x;
        const dy = playerY - y;
        const dist = Math.hypot(dx, dy);
        if (dist > 4) {
          const side = p.id % 2 === 0 ? 1 : -1;
          const arcAmp = Math.sin(sweepRatio * Math.PI) * Math.min(42, dist * 0.22) * side;
          x += (-dy / dist) * arcAmp;
          y += (dx / dist) * arcAmp;
        }
      } else if (!p.attracted) {
        y += Math.sin(fx.elapsedMs * 0.006 + p.id * 1.7) * 2.2;
      }

      // 掉落不依赖 p.radius（真引擎恒为 0），使用固定紧凑尺寸
      const sprite = pickupPool.acquire(p.kind === "xp" ? textures.xpPickup : textures.goldPickup);
      sprite.position.set(x, y);
      const scale = p.attracted ? 1.08 : 0.94 + 0.05 * Math.sin(fx.elapsedMs * 0.008 + p.id);
      sprite.scale.set(scale);
      sprite.alpha = 0.92;
    }
    pickupPool.end();
  };

  /** 渲染友方分身炮台：青蓝友方外观 + 炮口朝 aimX/aimY + 最后 1.5s（<= 90 tick）闪烁 */
  const renderTurrets = (state: DeepReadonly<GameState>, alpha: number) => {
    if (!turretBasePool || !turretBarrelPool || !turretRingGraphic || !textures) return;
    turretBasePool.begin();
    turretBarrelPool.begin();
    turretRingGraphic.clear();

    for (const t of state.turrets) {
      const x = lerp(t.prevX, t.x, alpha);
      const y = lerp(t.prevY, t.y, alpha);
      const tierIndex = Math.max(0, Math.min(3, t.tier - 1));
      const blinking = isTurretBlinking(t);

      // 最后 1.5s 明显闪烁提醒玩家炮台即将消失（最后 0.5s 闪得更快）
      let visAlpha = 1;
      if (blinking) {
        const period = t.ticksLeft <= 30 ? 8 : 14;
        visAlpha = t.ticksLeft % period < period / 2 ? 0.26 : 1;
      }

      const base = turretBasePool.acquire(textures.turretBases[tierIndex]);
      base.position.set(x, y);
      base.scale.set(1 + tierIndex * 0.04);
      base.rotation = 0;
      base.tint = blinking && visAlpha > 0.5 ? 0xe0f2fe : 0xffffff;
      base.alpha = visAlpha;

      const recoil = (fx.turretRecoilMs.get(t.id) ?? 0) / 95;
      const aimAngle = Math.atan2(t.aimY, t.aimX);
      const barrel = turretBarrelPool.acquire(textures.turretBarrels[tierIndex]);
      barrel.position.set(x - Math.cos(aimAngle) * recoil * 4, y - Math.sin(aimAngle) * recoil * 4);
      barrel.rotation = aimAngle;
      barrel.scale.set(1 + tierIndex * 0.04 + recoil * 0.1);
      barrel.tint = 0xffffff;
      barrel.alpha = visAlpha;

      // 最后 1.5s 绘制递减残余时间警示弧（先 moveTo 避免多座炮台弧线相连）
      if (blinking) {
        const ratio = Math.max(0, t.ticksLeft / 90);
        const startAngle = -Math.PI / 2;
        turretRingGraphic
          .moveTo(x + Math.cos(startAngle) * 22, y + Math.sin(startAngle) * 22)
          .arc(x, y, 22, startAngle, startAngle + Math.PI * 2 * ratio)
          .stroke({ color: 0xfef08a, width: 2.2, alpha: 0.85 });
      }
    }

    turretBasePool.end();
    turretBarrelPool.end();
  };

  /** 渲染射线光束与红阶爆破圈（位于敌方弹幕之下，不遮挡弹幕） */
  const renderBeamsAndExplosions = () => {
    if (!beamGraphic) return;
    beamGraphic.clear();

    for (const beam of fx.beams) {
      if (!beam.active) continue;
      const t = beam.ageMs / beam.lifeMs;
      const fade = 1 - t;
      const tierIndex = Math.max(0, Math.min(3, beam.tier - 1));
      const outerColor = TIER_COLORS[tierIndex] ?? 0x38bdf8;
      const baseWidth = 7 + tierIndex * 2.5;

      // 外层柔光束
      beamGraphic
        .moveTo(beam.x1, beam.y1)
        .lineTo(beam.x2, beam.y2)
        .stroke({ color: outerColor, width: baseWidth * (1.2 - t * 0.5), alpha: fade * 0.42, cap: "round" });
      // 中层品阶激光束
      beamGraphic
        .moveTo(beam.x1, beam.y1)
        .lineTo(beam.x2, beam.y2)
        .stroke({ color: outerColor, width: baseWidth * 0.55 * (1 - t * 0.45), alpha: fade * 0.9, cap: "round" });
      // 极亮白色核心束
      beamGraphic
        .moveTo(beam.x1, beam.y1)
        .lineTo(beam.x2, beam.y2)
        .stroke({ color: 0xffffff, width: Math.max(1.5, baseWidth * 0.25 * fade), alpha: fade, cap: "round" });
      // 命中点闪光星环
      beamGraphic
        .circle(beam.x2, beam.y2, (10 + tierIndex * 3) * (0.6 + t * 0.7))
        .fill({ color: outerColor, alpha: fade * 0.35 })
        .stroke({ color: 0xffffff, width: 2, alpha: fade * 0.9 });
    }

    // 红阶射线爆破圈（严格采用事件里的 radius）
    for (const ex of fx.explosions) {
      if (!ex.active) continue;
      const t = ex.ageMs / ex.lifeMs;
      const fade = 1 - t;
      const expand = 0.72 + 0.28 * (1 - (1 - t) * (1 - t));
      const fillRadius = ex.radius * expand;

      // 低不透明度内填充，绝不遮挡上层敌弹
      beamGraphic
        .circle(ex.x, ex.y, fillRadius)
        .fill({ color: 0xfb5660, alpha: fade * 0.24 });
      // 精确标出真实爆破半径外圈
      beamGraphic
        .circle(ex.x, ex.y, ex.radius)
        .stroke({ color: 0xfb5660, width: 3.2 * (0.5 + fade * 0.5), alpha: fade * 0.95 });
      beamGraphic
        .circle(ex.x, ex.y, ex.radius * 0.92)
        .stroke({ color: 0xfde047, width: 1.8, alpha: fade * 0.75 });
    }
  };

  const renderProjectiles = (state: DeepReadonly<GameState>, alpha: number) => {
    if (!playerProjPool || !enemyProjPool || !textures) return;
    playerProjPool.begin();
    enemyProjPool.begin();

    const playerAlpha =
      state.projectiles.length > CROWDED_PROJECTILE_THRESHOLD ? CROWDED_PLAYER_SHOT_ALPHA : 0.96;

    for (const shot of state.projectiles) {
      const x = lerp(shot.prevX, shot.x, alpha);
      const y = lerp(shot.prevY, shot.y, alpha);

      if (shot.faction === "enemy") {
        if (shot.kind === "enemy_star") {
          const sprite = enemyProjPool.acquire(textures.enemyStar);
          sprite.position.set(x, y);
          const pulse = 1 + 0.04 * Math.sin(fx.elapsedMs * 0.022 + shot.id);
          sprite.scale.set((shot.radius / 8) * pulse);
          sprite.rotation = fx.elapsedMs * 0.008 + shot.id;
          sprite.alpha = 1;
        } else {
          const sprite = enemyProjPool.acquire(textures.enemyOrb);
          sprite.position.set(x, y);
          const pulse = 1 + 0.04 * Math.sin(fx.elapsedMs * 0.02 + shot.id);
          sprite.scale.set((shot.radius / 7) * pulse);
          sprite.rotation = 0;
          sprite.alpha = 1;
        }
      } else {
        const tierIndex = Math.max(0, Math.min(3, (shot.tier ?? 1) - 1));
        if (shot.kind === "boomerang") {
          // 回旋大肥鱼：去程与回程使用不同贴图与转速/方向，回程一眼可见正在飞回
          const tex = shot.returning
            ? textures.boomWhaleReturn[tierIndex]
            : textures.boomWhaleOut[tierIndex];
          const sprite = playerProjPool.acquire(tex);
          sprite.position.set(x, y);
          const spinDir = shot.returning ? -0.024 : 0.014;
          sprite.rotation = fx.elapsedMs * spinDir + shot.id;
          const baseScale = shot.radius / 22;
          sprite.scale.set(shot.returning ? baseScale * 1.06 : baseScale);
          sprite.alpha = Math.min(1, playerAlpha + (shot.returning ? 0.12 : 0));
        } else if (shot.kind === "turret_shot") {
          const sprite = playerProjPool.acquire(textures.turretShots[tierIndex]);
          sprite.position.set(x, y);
          sprite.rotation = Math.atan2(shot.vy, shot.vx);
          sprite.scale.set(shot.radius / 7);
          sprite.alpha = playerAlpha * 0.92;
        } else {
          const sprite = playerProjPool.acquire(textures.whaleShots[tierIndex]);
          sprite.position.set(x, y);
          sprite.rotation = Math.atan2(shot.vy, shot.vx);
          const baseScale = shot.radius / 10;
          sprite.scale.set(shot.crit ? baseScale * 1.15 : baseScale);
          sprite.alpha = playerAlpha;
        }
      }
    }

    playerProjPool.end();
    enemyProjPool.end();
  };

  const renderEnemies = (
    state: DeepReadonly<GameState>,
    alpha: number,
    playerX: number,
    playerY: number,
  ) => {
    if (!enemyPool || !enemyOverlayPool || !bossGhostPool || !textures) return;
    enemyPool.begin();
    enemyOverlayPool.begin();
    bossGhostPool.begin();

    // 1. Boss 冲锋 / 换位突进残影
    for (const ghost of fx.bossGhosts) {
      if (!ghost.active) continue;
      const t = ghost.ageMs / ghost.lifeMs;
      const tex = enemyTextureOf(textures, ghost.enemyId, ghost.bossIndex, false, false);
      const sprite = bossGhostPool.acquire(tex);
      sprite.position.set(ghost.x, ghost.y);
      sprite.scale.set(1.06 - t * 0.18);
      sprite.rotation = ghost.enemyId === "grok_elite" ? 0 : ghost.rotation * 0.1;
      sprite.tint = ghost.enemyId === "gemini_twin" ? getTwinColor(ghost.bossIndex) : 0xff4d6d;
      sprite.alpha = (1 - t) * 0.48;
    }

    // 2. 波末撤走淡出的敌人残影（保留真实剪影，向天空淡青漂浮收缩，与爆散击杀截然不同）
    for (const ghost of fx.fadeGhosts) {
      if (!ghost.active) continue;
      const t = ghost.ageMs / ghost.lifeMs;
      const tex = enemyTextureOf(textures, ghost.enemyId, ghost.bossIndex, false, false);
      const sprite = enemyPool.acquire(tex);
      sprite.position.set(ghost.x, ghost.y - t * 22);
      const baseScale = ghost.radius / enemyBaseRadius(ghost.enemyId);
      sprite.scale.set(baseScale * (1 - t * 0.35), baseScale * (1 + t * 0.12));
      sprite.rotation = 0;
      sprite.tint = 0x7dd3fc;
      sprite.alpha = (1 - t) * 0.65;
    }

    // 3. 存活敌人（弹窗虫 / 广告炮台 / 胖史莱姆 / Grok 4 态 / Gemini 双子 0金1紫粉）
    for (const e of state.enemies) {
      const x = lerp(e.prevX, e.x, alpha);
      const y = lerp(e.prevY, e.y, alpha);
      const flashing = (fx.enemyFlashMs.get(e.id) ?? 0) > 0;
      const preFiring = isEnemyPreFiring(e);
      const windup = preFiring ? 1 - e.shotCooldownTicks / PRE_FIRE_WINDUP_TICKS : 0;
      const baseScale = e.radius / enemyBaseRadius(e.enemyId);
      const resting = e.enemyId === "grok_elite" && e.action === "rest";

      const sprite = enemyPool.acquire(
        enemyTextureOf(textures, e.enemyId, e.bossIndex, flashing, resting),
      );
      sprite.tint = 0xffffff;
      sprite.alpha = 1;

      if (e.enemyId === "ad_turret") {
        // 广告炮台：炮管朝向玩家；开火前 0.3s 炮口剧烈发亮、炮体变亮
        const aimAngle = Math.atan2(playerY - y, playerX - x);
        const pulse = preFiring ? 1 + windup * 0.14 : 1;
        sprite.position.set(x, y);
        sprite.rotation = aimAngle;
        sprite.scale.set(baseScale * (flashing ? 1.1 : pulse));
        if (preFiring && !flashing) {
          sprite.tint = Math.floor(fx.elapsedMs / 55) % 2 === 0 ? 0xffffff : 0xfef08a;
          const muzzleX = x + Math.cos(aimAngle) * (e.radius + 7);
          const muzzleY = y + Math.sin(aimAngle) * (e.radius + 7);
          const flare = enemyOverlayPool.acquire(textures.muzzleFlare);
          flare.position.set(muzzleX, muzzleY);
          flare.scale.set(0.65 + windup * 0.75);
          flare.rotation = fx.elapsedMs * 0.015;
          flare.tint = 0xfef08a;
          flare.alpha = 0.7 + windup * 0.3;
        }
      } else if (e.enemyId === "fat_slime") {
        // 胖史莱姆：沉重果冻 Q 弹蠕动
        const squish = Math.sin(fx.elapsedMs * 0.009 + e.id * 1.1);
        const hitBoost = flashing ? 1.09 : 1;
        sprite.position.set(x, y + Math.abs(squish) * -2.5);
        sprite.scale.set(
          baseScale * hitBoost * (1 + squish * 0.09),
          baseScale * hitBoost * (1 - squish * 0.09),
        );
        sprite.rotation = squish * 0.05;
      } else if (e.enemyId === "grok_elite") {
        // Grok 精英四个状态各有鲜明外观
        if (e.action === "aim") {
          // 瞄准蓄力：微微抖动 + 后缩蓄势 + 脚下红白蓄力光环
          const jitterX = Math.sin(fx.elapsedMs * 0.08) * 2.5;
          const jitterY = Math.cos(fx.elapsedMs * 0.09) * 2.5;
          const coil = 1 + 0.08 * Math.sin(fx.elapsedMs * 0.03);
          sprite.position.set(x - e.dirX * 4 + jitterX, y - e.dirY * 4 + jitterY);
          sprite.scale.set(baseScale * 1.12 * coil, baseScale * 0.88 * coil);
          sprite.rotation = e.dirX * 0.14;
          if (!flashing) sprite.tint = Math.floor(fx.elapsedMs / 65) % 2 === 0 ? 0xffffff : 0xffb3c1;

          const aura = enemyOverlayPool.acquire(textures.chargeAura);
          aura.position.set(x, y);
          aura.scale.set(0.92 + 0.16 * Math.sin(fx.elapsedMs * 0.025));
          aura.rotation = fx.elapsedMs * 0.008;
          aura.tint = 0xff4d6d;
          aura.alpha = 0.85;
        } else if (e.action === "dash") {
          // 高速冲锋：沿冲锋方向拉伸狂暴突进 + 炽亮红白光效
          sprite.position.set(x, y);
          sprite.scale.set(baseScale * 1.24, baseScale * 0.86);
          sprite.rotation = Math.atan2(e.dirY, e.dirX) * 0.25;
          if (!flashing) sprite.tint = 0xffe4e6;

          const flare = enemyOverlayPool.acquire(textures.muzzleFlare);
          flare.position.set(x - e.dirX * 22, y - e.dirY * 22);
          flare.scale.set(1.45);
          flare.rotation = fx.elapsedMs * 0.02;
          flare.tint = 0xff4d6d;
          flare.alpha = 0.82;
        } else if (e.action === "rest") {
          // 喘气硬直：明显暗淡灰化 + 缓慢喘息起伏 + 头顶旋转三颗金晕星（一眼看出可以靠近）
          const pant = Math.sin(fx.elapsedMs * 0.012);
          sprite.position.set(x, y + 3 + pant * 2);
          sprite.scale.set(baseScale * (1.05 + pant * 0.06), baseScale * (0.9 - pant * 0.06));
          sprite.rotation = 0.08 * Math.sin(fx.elapsedMs * 0.006);
          if (!flashing) sprite.tint = 0xcbd5e1;

          for (let s = 0; s < 3; s++) {
            const starAngle = fx.elapsedMs * 0.007 + (Math.PI * 2 * s) / 3;
            const star = enemyOverlayPool.acquire(textures.dizzyStar);
            star.position.set(x + Math.cos(starAngle) * 24, y - 34 + Math.sin(starAngle) * 7);
            star.scale.set(0.85 + 0.2 * Math.sin(starAngle));
            star.rotation = fx.elapsedMs * 0.01;
            star.tint = 0xfde047;
            star.alpha = 0.95;
          }
        } else {
          // 追击 move：沉重迈步前倾
          const stomp = Math.sin(fx.elapsedMs * 0.012 + e.id);
          sprite.position.set(x, y - Math.abs(stomp) * 3);
          sprite.scale.set(
            baseScale * (flashing ? 1.08 : 1 + stomp * 0.04),
            baseScale * (flashing ? 1.08 : 1 - stomp * 0.04),
          );
          sprite.rotation = stomp * 0.08;
        }
      } else if (e.enemyId === "gemini_twin") {
        // 双子 Boss：0 号金 #fbbf24，1 号紫粉 #e879f9，按 bossIndex 固定不变
        const twinColor = getTwinColor(e.bossIndex);
        const hover = Math.sin(fx.elapsedMs * 0.008 + e.bossIndex * Math.PI);

        if (e.action === "aim") {
          const jitter = Math.sin(fx.elapsedMs * 0.07 + e.bossIndex) * 2;
          sprite.position.set(x + jitter, y + hover * 2);
          sprite.scale.set(baseScale * 1.1, baseScale * 0.94);
          sprite.rotation = Math.atan2(e.dirY, e.dirX) * 0.18;

          const aura = enemyOverlayPool.acquire(textures.chargeAura);
          aura.position.set(x, y);
          aura.scale.set(0.82 + 0.16 * Math.sin(fx.elapsedMs * 0.025));
          aura.rotation = -fx.elapsedMs * 0.01;
          aura.tint = twinColor;
          aura.alpha = 0.85;
        } else if (e.action === "dash") {
          sprite.position.set(x, y);
          sprite.scale.set(baseScale * 1.22, baseScale * 0.84);
          sprite.rotation = Math.atan2(e.dirY, e.dirX) * 0.25;
        } else {
          sprite.position.set(x, y + hover * 4);
          const preScale = preFiring ? 1 + windup * 0.14 : 1;
          sprite.scale.set(baseScale * (flashing ? 1.1 : preScale));
          sprite.rotation = hover * 0.08;

          // 开火前 0.3s 身体明显变亮 + 发光星环提示马上吐 5 颗扇形星弹
          if (preFiring && !flashing) {
            const flashOn = Math.floor(fx.elapsedMs / 50) % 2 === 0;
            if (flashOn) {
              sprite.texture = textures.geminiTwinFlash;
              sprite.tint = twinColor;
            }
            const flare = enemyOverlayPool.acquire(textures.muzzleFlare);
            flare.position.set(x, y);
            flare.scale.set(1.1 + windup * 0.9);
            flare.rotation = fx.elapsedMs * 0.018;
            flare.tint = twinColor;
            flare.alpha = 0.55 + windup * 0.4;
          }
        }
      } else {
        // 弹窗虫 popup_bug
        const wobble = Math.sin(fx.elapsedMs * 0.014 + e.id * 1.3);
        const hitBoost = flashing ? 1.12 : 1;
        sprite.position.set(x, y);
        sprite.scale.set(
          baseScale * hitBoost * (1 + wobble * 0.04),
          baseScale * hitBoost * (1 - wobble * 0.04),
        );
        sprite.rotation = wobble * 0.09;
      }
    }

    enemyPool.end();
    enemyOverlayPool.end();
    bossGhostPool.end();
  };

  /** 渲染 6 槽环绕武器：四种武器各有清晰剪影 + 四品阶光圈配色 */
  const renderOrbitWeapons = (
    state: DeepReadonly<GameState>,
    playerX: number,
    playerY: number,
  ) => {
    if (!textures) return;

    let nearestEnemyX: number | null = null;
    let nearestEnemyY: number | null = null;
    let nearestDistSq = Infinity;
    for (const e of state.enemies) {
      const dx = e.x - playerX;
      const dy = e.y - playerY;
      const dSq = dx * dx + dy * dy;
      if (dSq < nearestDistSq) {
        nearestDistSq = dSq;
        nearestEnemyX = e.x;
        nearestEnemyY = e.y;
      }
    }

    const activeIndices: number[] = [];
    for (let i = 0; i < WEAPON_SLOT_COUNT; i++) {
      if (state.weapons[i]) activeIndices.push(i);
    }

    for (let i = 0; i < WEAPON_SLOT_COUNT; i++) {
      const sprite = weaponSprites[i];
      if (!sprite) continue;
      const weapon = state.weapons[i];
      if (!weapon) {
        sprite.visible = false;
        continue;
      }
      const orderIndex = activeIndices.indexOf(i);
      const count = Math.max(1, activeIndices.length);
      const angle = weaponOrbitAngle + (Math.PI * 2 * orderIndex) / count;
      const recoilRatio = (fx.weaponRecoilMs[i] ?? 0) / 110;
      const radius = WEAPON_ORBIT_RADIUS - recoilRatio * 7;

      const wx = playerX + Math.cos(angle) * radius;
      const wy = playerY + Math.sin(angle) * radius;
      const tierIndex = Math.max(0, Math.min(3, weapon.tier - 1));
      const tex = textures.weapons[weapon.weaponId][tierIndex];
      if (tex && sprite.texture !== tex) sprite.texture = tex;

      sprite.visible = true;
      sprite.position.set(wx, wy);
      if (weapon.weaponId === "mini_turret") {
        sprite.rotation = fx.elapsedMs * 0.002 + i;
      } else if (weapon.weaponId === "boom_whale") {
        sprite.rotation = fx.elapsedMs * 0.006 + i;
      } else if (nearestEnemyX !== null && nearestEnemyY !== null && nearestDistSq <= 480 * 480) {
        sprite.rotation = Math.atan2(nearestEnemyY - wy, nearestEnemyX - wx);
      } else {
        sprite.rotation = angle;
      }
      const scale = 0.92 + tierIndex * 0.08 + recoilRatio * 0.16;
      sprite.scale.set(scale);
      sprite.alpha = state.phase === "gameover" ? 0.45 : 0.95;
    }
  };

  const renderPlayer = (
    state: DeepReadonly<GameState>,
    playerX: number,
    playerY: number,
    dtSec: number,
  ) => {
    if (!heroSprite || !footAuraSprite || !hitboxGraphic || !textures) return;
    const p = state.player;

    if (p.facingX > 0.12) heroFacingFlip = -1;
    else if (p.facingX < -0.12) heroFacingFlip = 1;

    if (state.phase === "playing" || state.phase === "wave_sweep") {
      heroWalkPhase += dtSec * (p.moving ? 14 : 3.2);
    }

    const baseScale = HERO_DISPLAY_SIZE / Math.max(1, textures.hero.width);
    const isDashing = p.dashTicks > 0;
    const isGameOver = state.phase === "gameover";
    const isInvuln = p.invulnTicks > 0;

    let squashX = 1;
    let squashY = 1;
    let bobY = 0;
    let tilt = 0;

    if (isGameOver) {
      tilt = 0.55 * heroFacingFlip;
      bobY = 6;
    } else if (isDashing) {
      squashX = 1.18;
      squashY = 0.86;
      tilt = p.dashDirX * 0.18;
    } else if (p.moving) {
      const bounce = Math.abs(Math.sin(heroWalkPhase));
      const sway = Math.cos(heroWalkPhase);
      squashX = 1 + (0.5 - bounce) * 0.12;
      squashY = 1 + (bounce - 0.5) * 0.14;
      bobY = -bounce * 6.5;
      tilt = sway * 0.09;
    } else {
      const breath = Math.sin(heroWalkPhase);
      squashX = 1 + breath * 0.025;
      squashY = 1 - breath * 0.03;
      bobY = breath * 1.6;
    }

    footAuraSprite.position.set(playerX, playerY + 26);
    footAuraSprite.scale.set(isDashing ? 1.25 : 1 + Math.sin(heroWalkPhase) * 0.05);
    footAuraSprite.alpha = isGameOver ? 0.25 : isDashing ? 0.95 : 0.72;

    heroSprite.position.set(playerX, playerY + bobY);
    heroSprite.scale.set(baseScale * squashX * heroFacingFlip, baseScale * squashY);
    heroSprite.rotation = tilt;

    if (isGameOver) {
      heroSprite.tint = 0x94a3b8;
      heroSprite.alpha = 0.72;
    } else if (isDashing) {
      heroSprite.tint = 0xa5f3fc;
      heroSprite.alpha = 0.95;
    } else if (isInvuln) {
      const blinkOn = Math.floor(p.invulnTicks / 3) % 2 === 0;
      heroSprite.tint = blinkOn ? 0xffffff : 0xfecdd3;
      heroSprite.alpha = blinkOn ? 0.52 : 1;
    } else {
      heroSprite.tint = 0xffffff;
      heroSprite.alpha = 1;
    }

    if (dashGhostPool) {
      dashGhostPool.begin();
      for (const ghost of fx.dashGhosts) {
        if (!ghost.active) continue;
        const t = ghost.ageMs / ghost.lifeMs;
        const s = dashGhostPool.acquire(textures.hero);
        s.anchor.set(0.5, 0.56);
        s.position.set(ghost.x, ghost.y);
        s.scale.set(baseScale * (1.04 - t * 0.1) * ghost.flipX, baseScale * (0.94 - t * 0.08));
        s.tint = 0x67e8f9;
        s.alpha = (1 - t) * 0.52;
      }
      dashGhostPool.end();
    }

    if (p.radius !== hitboxRadiusDrawn) {
      hitboxRadiusDrawn = p.radius;
      const parent = hitboxGraphic.parent;
      const index = parent ? parent.getChildIndex(hitboxGraphic) : -1;
      hitboxGraphic.destroy();
      hitboxGraphic = buildHitboxGraphic(p.radius);
      if (parent && index >= 0) parent.addChildAt(hitboxGraphic, index);
    }
    hitboxGraphic.position.set(playerX, playerY);
    hitboxGraphic.visible = state.phase !== "title";
    hitboxGraphic.alpha = isGameOver ? 0.6 : 1;
  };

  const renderFxVisuals = () => {
    if (!particlePool || !shockwavePool || !textures) return;

    particlePool.begin();
    for (const p of fx.particles) {
      if (!p.active) continue;
      const t = p.ageMs / p.lifeMs;
      const sprite = particlePool.acquire(
        p.shape === "diamond" ? textures.particleDiamond : textures.particleDot,
      );
      sprite.position.set(p.x, p.y);
      const scale = (p.size / 6) * (1 - t * 0.55);
      sprite.scale.set(scale);
      sprite.tint = p.color;
      sprite.alpha = (1 - t) * 0.9;
    }
    particlePool.end();

    shockwavePool.begin();
    for (const s of fx.shockwaves) {
      if (!s.active) continue;
      const t = s.ageMs / s.lifeMs;
      const eased = 1 - (1 - t) * (1 - t);
      const radius = s.startRadius + (s.endRadius - s.startRadius) * eased;
      const sprite = shockwavePool.acquire(textures.shockwaveRing);
      sprite.position.set(s.x, s.y);
      sprite.scale.set(radius / 48);
      sprite.tint = s.color;
      sprite.alpha = (1 - t) * 0.85;
    }
    shockwavePool.end();

    for (let i = 0; i < fx.floatingTexts.length; i++) {
      const item = fx.floatingTexts[i]!;
      const label = floatingTextSprites[i];
      if (!label) continue;
      if (!item.active) {
        label.visible = false;
        continue;
      }
      const t = item.ageMs / item.lifeMs;
      label.visible = true;
      if (label.text !== item.text) label.text = item.text;
      label.position.set(item.x, item.y);

      const pop = t < 0.16 ? 0.72 + (t / 0.16) * 0.42 : 1.14 - Math.min(0.18, (t - 0.16) * 0.35);
      if (item.kind === "crit") {
        label.tint = 0xfde047;
        label.scale.set(0.95 * pop);
      } else if (item.kind === "player_hit") {
        label.tint = 0xfb7185;
        label.scale.set(0.84 * pop);
      } else {
        label.tint = 0xe0f7ff;
        label.scale.set(0.64 * pop);
      }
      label.alpha = t > 0.65 ? Math.max(0, 1 - (t - 0.65) / 0.35) : 1;
    }
  };

  return {
    async mount(host: HTMLElement): Promise<void> {
      if (destroyed) return;
      hostEl = host;

      if (headlessTestMode) {
        fallbackCanvas = document.createElement("canvas");
        fallbackCanvas.dataset.testid = "pixi-stage";
        fallbackCanvas.style.cssText = "display:block;width:100%;height:100%";
        host.append(fallbackCanvas);
        return;
      }

      const rect = host.getBoundingClientRect();
      cachedWidth = Math.max(1, Math.round(rect.width));
      cachedHeight = Math.max(1, Math.round(rect.height));

      const pixi = new Application();
      await pixi.init({
        background: 0x050a14,
        antialias: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoDensity: true,
        autoStart: false,
        width: cachedWidth,
        height: cachedHeight,
      });

      if (destroyed) {
        pixi.destroy({ removeView: true }, { children: true, context: true });
        return;
      }

      app = pixi;
      pixi.canvas.dataset.testid = "pixi-stage";
      pixi.canvas.style.cssText = "display:block;width:100%;height:100%";
      host.append(pixi.canvas);

      textures = await createStageTextures(pixi.renderer);
      if (destroyed) {
        textures.destroy();
        textures = null;
        pixi.destroy({ removeView: true }, { children: true, context: true });
        app = null;
        return;
      }

      arenaMask = new Graphics();
      arenaRoot = new Container();
      arenaRoot.mask = arenaMask;
      pixi.stage.addChild(arenaMask, arenaRoot);

      // 严格按 Spec 第 6 节 Z-Order 分层（保证敌方弹幕与预警线绝对清晰）
      // 1. 机房深蓝网格地板与边界边框
      const floorLayer = new Container();
      floorLayer.addChild(buildArenaFloor());

      // 2. 地面红叉刷怪预警 / Grok 与 Gemini 冲锋换位预警线
      const telegraphLayer = new Container();
      telegraphGraphic = new Graphics();
      telegraphLayer.addChild(telegraphGraphic);

      // 3. 掉落 Token 经验豆与金币
      const pickupLayer = new Container();
      pickupPool = new SpritePool(pickupLayer, textures.xpPickup, 128);

      // 4. 友方炮台、半透明友方弹道与射线/爆破圈
      const turretLayer = new Container();
      turretBasePool = new SpritePool(turretLayer, textures.turretBases[0], 12);
      turretBarrelPool = new SpritePool(turretLayer, textures.turretBarrels[0], 12);
      turretRingGraphic = new Graphics();
      turretLayer.addChild(turretRingGraphic);

      const playerProjLayer = new Container();
      playerProjPool = new SpritePool(playerProjLayer, textures.whaleShots[0], 128);

      const beamLayer = new Container();
      beamGraphic = new Graphics();
      beamLayer.addChild(beamGraphic);

      // 5. Boss 冲锋残影、普通怪与精英/Boss、状态叠加、6 槽环绕武器
      const bossGhostLayer = new Container();
      bossGhostPool = new SpritePool(bossGhostLayer, textures.grokElite, MAX_BOSS_GHOSTS);

      const enemyLayer = new Container();
      enemyPool = new SpritePool(enemyLayer, textures.popupBug, 72);
      enemyOverlayPool = new SpritePool(enemyLayer, textures.muzzleFlare, 32);

      const weaponLayer = new Container();
      weaponSprites = Array.from({ length: WEAPON_SLOT_COUNT }, () => {
        const s = new Sprite(textures!.weapons.whale_gun[0]);
        s.anchor.set(0.5);
        s.visible = false;
        weaponLayer.addChild(s);
        return s;
      });

      // 6. 冲刺残影 + DeepSeek 主角精灵与脚底微光圈
      const dashGhostLayer = new Container();
      dashGhostPool = new SpritePool(dashGhostLayer, textures.hero, MAX_DASH_GHOSTS);

      const playerLayer = new Container();
      footAuraSprite = new Sprite(textures.floorAura);
      footAuraSprite.anchor.set(0.5);
      heroSprite = new Sprite(textures.hero);
      heroSprite.anchor.set(0.5, 0.56);
      playerLayer.addChild(footAuraSprite, heroSprite);

      // 战斗粒子与冲击波（含 Boss 击杀特效：严格置于判定点与敌弹之下，绝不挡弹幕）
      const fxParticleLayer = new Container();
      shockwavePool = new SpritePool(fxParticleLayer, textures.shockwaveRing, MAX_SHOCKWAVES);
      particlePool = new SpritePool(fxParticleLayer, textures.particleDot, MAX_PARTICLES);

      // 判定点（主角之上、敌方弹幕之下）
      const hitboxLayer = new Container();
      hitboxGraphic = buildHitboxGraphic(hitboxRadiusDrawn);
      hitboxLayer.addChild(hitboxGraphic);

      // 7. 最顶层战斗要素：敌方高对比发光弹幕 + 伤害飘字
      const enemyProjLayer = new Container();
      enemyProjPool = new SpritePool(enemyProjLayer, textures.enemyOrb, 64);

      const floatingTextLayer = new Container();
      floatingTextSprites = Array.from({ length: MAX_FLOATING_TEXTS }, () => {
        const label = new BitmapText({
          text: "0",
          style: { fontFamily: DAMAGE_FONT_NAME, fontSize: 30 },
        });
        label.anchor.set(0.5);
        label.visible = false;
        floatingTextLayer.addChild(label);
        return label;
      });

      arenaRoot.addChild(
        floorLayer,
        telegraphLayer,
        pickupLayer,
        turretLayer,
        playerProjLayer,
        beamLayer,
        bossGhostLayer,
        enemyLayer,
        weaponLayer,
        dashGhostLayer,
        playerLayer,
        fxParticleLayer,
        hitboxLayer,
        enemyProjLayer,
        floatingTextLayer,
      );

      syncLayout();

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
          syncLayout(fx.shakeX, fx.shakeY);
        });
        resizeObserver.observe(host);
      }
    },

    render(frame: RenderFrame): void {
      if (destroyed) return;
      const { state, alpha } = frame;
      const dtSec = Math.min(Math.max(frame.deltaMs, 0), 50) / 1000;

      const playerX = lerp(state.player.prevX, state.player.x, alpha);
      const playerY = lerp(state.player.prevY, state.player.y, alpha);

      if (state.player.facingX > 0.12) heroFacingFlip = -1;
      else if (state.player.facingX < -0.12) heroFacingFlip = 1;

      fx.update(frame, playerX, playerY, heroFacingFlip);

      if (!app || !textures) return;

      if (state.phase === "playing" || state.phase === "wave_sweep") {
        weaponOrbitAngle += dtSec * 1.45;
      }

      syncLayout(fx.shakeX, fx.shakeY);

      renderTelegraphs(state);
      renderPickups(state, alpha, playerX, playerY);
      renderTurrets(state, alpha);
      renderProjectiles(state, alpha);
      renderBeamsAndExplosions();
      renderEnemies(state, alpha, playerX, playerY);
      renderOrbitWeapons(state, playerX, playerY);
      renderPlayer(state, playerX, playerY, dtSec);
      renderFxVisuals();

      app.renderer.render(app.stage);
    },

    toArena(clientX: number, clientY: number): { x: number; y: number } | null {
      const target = app?.canvas ?? fallbackCanvas ?? hostEl;
      if (!target) return null;
      return clientToArena(clientX, clientY, target.getBoundingClientRect());
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      resizeObserver?.disconnect();
      resizeObserver = null;
      fx.reset();
      if (textures) {
        textures.destroy();
        textures = null;
      }
      if (app) {
        app.destroy({ removeView: true }, { children: true, context: true });
        app = null;
      }
      if (fallbackCanvas) {
        fallbackCanvas.remove();
        fallbackCanvas = null;
      }
      hostEl = null;
      arenaRoot = null;
      arenaMask = null;
      telegraphGraphic = null;
      pickupPool = null;
      turretBasePool = null;
      turretBarrelPool = null;
      turretRingGraphic = null;
      playerProjPool = null;
      beamGraphic = null;
      bossGhostPool = null;
      enemyPool = null;
      enemyOverlayPool = null;
      weaponSprites = [];
      dashGhostPool = null;
      footAuraSprite = null;
      heroSprite = null;
      particlePool = null;
      shockwavePool = null;
      hitboxGraphic = null;
      enemyProjPool = null;
      floatingTextSprites = [];
    },
  };
}
