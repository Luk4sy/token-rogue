import { Application, BitmapText, Container, Graphics, Sprite, type Texture } from "pixi.js";
import type {
  DeepReadonly,
  GameState,
  RenderFrame,
  StageRenderer,
} from "../contract/types";
import { ARENA_HEIGHT, ARENA_WIDTH, WALKABLE, WEAPON_SLOT_COUNT } from "../contract/types";
import {
  FxSystem,
  MAX_DASH_GHOSTS,
  MAX_FLOATING_TEXTS,
  MAX_PARTICLES,
  MAX_SHOCKWAVES,
} from "./fxState";
import { createStageTextures, DAMAGE_FONT_NAME, type StageTextures } from "./textures";
import { clientToArena, computeViewport } from "./viewport";

const HERO_DISPLAY_SIZE = 88;
const WEAPON_ORBIT_RADIUS = 52;
const CROWDED_PROJECTILE_THRESHOLD = 25;
const CROWDED_PLAYER_SHOT_ALPHA = 0.72;

function lerp(prev: number, curr: number, alpha: number): number {
  return prev + (curr - prev) * alpha;
}

/** 仅在无真实画布实现的测试环境（如 jsdom）返回 true，避免 Pixi 初始化报错阻塞集成单测 */
function isCanvasUnavailable(): boolean {
  if (typeof document === "undefined") return true;
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) return true;
  try {
    const probe = document.createElement("canvas");
    return !(probe.getContext("webgl2") || probe.getContext("webgl") || probe.getContext("2d"));
  } catch {
    return true;
  }
}

/** 绘制机房深蓝网格地板与可行走边界框（只画一次） */
function buildArenaFloor(): Graphics {
  const g = new Graphics();

  // 竞技场底板
  g.rect(0, 0, ARENA_WIDTH, ARENA_HEIGHT).fill(0x071222);

  // 可行走区底色
  const walkW = WALKABLE.maxX - WALKABLE.minX;
  const walkH = WALKABLE.maxY - WALKABLE.minY;
  g.rect(WALKABLE.minX, WALKABLE.minY, walkW, walkH).fill(0x0b1a30);

  // 次级 40px 网格线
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

  // 场中机房圆环水印
  const cx = ARENA_WIDTH / 2;
  const cy = ARENA_HEIGHT / 2;
  g.circle(cx, cy, 128).stroke({ color: 0x1d3f6e, width: 1.5, alpha: 0.45 });
  g.circle(cx, cy, 62).stroke({ color: 0x1d3f6e, width: 1, alpha: 0.35 });
  g.moveTo(cx - 24, cy).lineTo(cx + 24, cy).stroke({ color: 0x25508a, width: 1.2, alpha: 0.5 });
  g.moveTo(cx, cy - 24).lineTo(cx, cy + 24).stroke({ color: 0x25508a, width: 1.2, alpha: 0.5 });

  // 竞技场外框
  g.rect(1, 1, ARENA_WIDTH - 2, ARENA_HEIGHT - 2).stroke({ color: 0x1e3a5f, width: 2 });

  // 可行走边界线与四角高亮折角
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

export function createPixiStage(): StageRenderer {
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
  let playerProjPool: SpritePool | null = null;
  let enemyPool: SpritePool | null = null;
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
  // 原画小肥鱼面朝左：向右移动时水平翻转 (-1)，向左保持 (+1)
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

  const renderTelegraphs = (state: DeepReadonly<GameState>) => {
    if (!telegraphGraphic) return;
    telegraphGraphic.clear();

    // 地面刷怪红叉预警
    for (const marker of state.spawnMarkers) {
      const progress = marker.ticksTotal > 0 ? 1 - marker.ticksLeft / marker.ticksTotal : 1;
      const pulse = 0.6 + 0.4 * Math.sin(fx.elapsedMs * 0.022 + marker.id);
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

    // Boss 冲锋红线预警（契约预留字段）
    for (const tele of state.telegraphs) {
      const progress = tele.ticksTotal > 0 ? 1 - tele.ticksLeft / tele.ticksTotal : 1;
      const color = tele.kind === "gemini_swap" ? 0xf59e0b : 0xf43f5e;
      telegraphGraphic
        .moveTo(tele.x1, tele.y1)
        .lineTo(tele.x2, tele.y2)
        .stroke({ color, width: tele.width, alpha: 0.14 + progress * 0.18, cap: "butt" });
      telegraphGraphic
        .moveTo(tele.x1, tele.y1)
        .lineTo(tele.x2, tele.y2)
        .stroke({ color, width: 2.5, alpha: 0.75 + progress * 0.25 });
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
        // 波末全图吸豆：加一条轻快的法向弧线偏移，让汇聚更有动感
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
        y += Math.sin(fx.elapsedMs * 0.006 + p.id * 1.7) * 2.5;
      }

      const sprite = pickupPool.acquire(p.kind === "xp" ? textures.xpPickup : textures.goldPickup);
      sprite.position.set(x, y);
      const scale = p.attracted ? 1.12 : 0.96 + 0.06 * Math.sin(fx.elapsedMs * 0.008 + p.id);
      sprite.scale.set(scale);
      sprite.alpha = 1;
    }
    pickupPool.end();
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
        const sprite = enemyProjPool.acquire(textures.enemyOrb);
        sprite.position.set(x, y);
        const pulse = 1 + 0.08 * Math.sin(fx.elapsedMs * 0.02 + shot.id);
        sprite.scale.set((shot.radius / 7) * pulse);
        sprite.rotation = 0;
        sprite.alpha = 1;
      } else {
        const tierIndex = Math.max(0, Math.min(3, (shot.tier ?? 1) - 1));
        const sprite = playerProjPool.acquire(textures.whaleShots[tierIndex]);
        sprite.position.set(x, y);
        sprite.rotation = Math.atan2(shot.vy, shot.vx);
        const baseScale = shot.radius / 10;
        sprite.scale.set(shot.crit ? baseScale * 1.18 : baseScale);
        sprite.alpha = playerAlpha;
      }
    }

    playerProjPool.end();
    enemyProjPool.end();
  };

  const renderEnemies = (state: DeepReadonly<GameState>, alpha: number) => {
    if (!enemyPool || !textures) return;
    enemyPool.begin();

    // 波末清场淡出的敌人残影
    for (const ghost of fx.fadeGhosts) {
      if (!ghost.active) continue;
      const t = ghost.ageMs / ghost.lifeMs;
      const sprite = enemyPool.acquire(textures.popupBug);
      sprite.position.set(ghost.x, ghost.y);
      const s = (ghost.radius / 15) * (1 - t * 0.35);
      sprite.scale.set(s);
      sprite.rotation = t * 0.4;
      sprite.tint = 0x7dd3fc;
      sprite.alpha = (1 - t) * 0.72;
    }

    // 存活敌人（灰盒为弹窗虫）
    for (const e of state.enemies) {
      const x = lerp(e.prevX, e.x, alpha);
      const y = lerp(e.prevY, e.y, alpha);
      const flashing = (fx.enemyFlashMs.get(e.id) ?? 0) > 0;

      const sprite = enemyPool.acquire(flashing ? textures.popupBugFlash : textures.popupBug);
      sprite.position.set(x, y);
      const wobble = Math.sin(fx.elapsedMs * 0.014 + e.id * 1.3);
      const baseScale = e.radius / 15;
      const hitBoost = flashing ? 1.12 : 1;
      sprite.scale.set(
        baseScale * hitBoost * (1 + wobble * 0.04),
        baseScale * hitBoost * (1 - wobble * 0.04),
      );
      sprite.rotation = wobble * 0.09;
      sprite.tint = 0xffffff;
      sprite.alpha = 1;
    }

    enemyPool.end();
  };

  const renderOrbitWeapons = (
    state: DeepReadonly<GameState>,
    playerX: number,
    playerY: number,
  ) => {
    if (!textures) return;

    // 找最近敌人用于环绕小炮台朝向（纯外观，不影响引擎索敌）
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
      const tex = textures.weaponCannons[tierIndex];
      if (tex && sprite.texture !== tex) sprite.texture = tex;

      sprite.visible = true;
      sprite.position.set(wx, wy);
      if (nearestEnemyX !== null && nearestEnemyY !== null && nearestDistSq <= 440 * 440) {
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

    // Q 弹动画：奔跑垫脚弹跳 + 轻微摇摆；待机呼吸起伏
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

    // 脚底微光圈
    footAuraSprite.position.set(playerX, playerY + 26);
    footAuraSprite.scale.set(isDashing ? 1.25 : 1 + Math.sin(heroWalkPhase) * 0.05);
    footAuraSprite.alpha = isGameOver ? 0.25 : isDashing ? 0.95 : 0.72;

    // 主角精灵：anchor (0.5, 0.56) 使裙摆/身体中心对齐 12px 真实受击箱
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

    // 冲刺残影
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

    // 判定点（在主角之上、敌方弹丸之下，圆心严格等于插值后玩家位置）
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
      sprite.alpha = 1 - t;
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

      if (isCanvasUnavailable()) {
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
        pixi.destroy(true, { children: true });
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
        pixi.destroy(true, { children: true });
        app = null;
        return;
      }

      // 竞技场裁剪遮罩与根容器
      arenaMask = new Graphics();
      arenaRoot = new Container();
      arenaRoot.mask = arenaMask;
      pixi.stage.addChild(arenaMask, arenaRoot);

      // 严格按 Spec 第 6 节 Z-Order 分层
      // 1. 机房深蓝网格地板与边界边框
      const floorLayer = new Container();
      floorLayer.addChild(buildArenaFloor());

      // 2. 地面红叉刷怪预警 / 冲锋红线预警
      const telegraphLayer = new Container();
      telegraphGraphic = new Graphics();
      telegraphLayer.addChild(telegraphGraphic);

      // 3. 掉落 Token 经验豆与金币
      const pickupLayer = new Container();
      pickupPool = new SpritePool(pickupLayer, textures.xpPickup, 64);

      // 4. 友方弹道（同屏子弹 > 25 颗自动降至 0.72 透明度）
      const playerProjLayer = new Container();
      playerProjPool = new SpritePool(playerProjLayer, textures.whaleShots[0], 96);

      // 5. 敌人与清场淡出 + 6 个环绕品阶光圈悬浮武器
      const enemyLayer = new Container();
      enemyPool = new SpritePool(enemyLayer, textures.popupBug, 64);

      const weaponLayer = new Container();
      weaponSprites = Array.from({ length: WEAPON_SLOT_COUNT }, () => {
        const s = new Sprite(textures!.weaponCannons[0]);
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

      // 战斗粒子与冲击波（置于判定点与敌方弹幕之下，绝不遮挡敌弹）
      const fxParticleLayer = new Container();
      shockwavePool = new SpritePool(fxParticleLayer, textures.shockwaveRing, MAX_SHOCKWAVES);
      particlePool = new SpritePool(fxParticleLayer, textures.particleDot, MAX_PARTICLES);

      // 判定点（画在主角之上、敌方弹幕之下）
      const hitboxLayer = new Container();
      hitboxGraphic = buildHitboxGraphic(hitboxRadiusDrawn);
      hitboxLayer.addChild(hitboxGraphic);

      // 7. 最顶层战斗要素：敌方发光弹幕 + 伤害飘字
      const enemyProjLayer = new Container();
      enemyProjPool = new SpritePool(enemyProjLayer, textures.enemyOrb, 32);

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
        playerProjLayer,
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
      renderProjectiles(state, alpha);
      renderEnemies(state, alpha);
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
        app.destroy(true, { children: true });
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
      playerProjPool = null;
      enemyPool = null;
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
