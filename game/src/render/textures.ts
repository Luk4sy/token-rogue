import { Assets, BitmapFont, Graphics, type Renderer, type Texture } from "pixi.js";

/** 品阶配色（Spec 第 6 节）：白 / 蓝 / 紫 / 红 */
export const TIER_COLORS = [0xcbd5e1, 0x38bdf8, 0xa78bfa, 0xfb5660] as const;
const TIER_GLOWS = [0x94a3b8, 0x0ea5e9, 0x8b5cf6, 0xf43f5e] as const;

export const DAMAGE_FONT_NAME = "ai-rogue-dmg-font";

export interface StageTextures {
  hero: Texture;
  heroFallback: boolean;
  popupBug: Texture;
  popupBugFlash: Texture;
  whaleShots: readonly [Texture, Texture, Texture, Texture];
  weaponCannons: readonly [Texture, Texture, Texture, Texture];
  enemyOrb: Texture;
  xpPickup: Texture;
  goldPickup: Texture;
  particleDot: Texture;
  particleDiamond: Texture;
  shockwaveRing: Texture;
  floorAura: Texture;
  destroy(): void;
}

let damageFontInstalled = false;

export function ensureDamageFont(): void {
  if (damageFontInstalled) return;
  BitmapFont.install({
    name: DAMAGE_FONT_NAME,
    style: {
      fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
      fontSize: 30,
      fontWeight: "800",
      fill: 0xffffff,
      stroke: { color: 0x07101f, width: 5, join: "round" },
    },
    chars: [["0", "9"], ["!", "!"], ["-", "-"], ["+", "+"]],
    resolution: 2,
    padding: 4,
  });
  damageFontInstalled = true;
}

function bake(renderer: Renderer, draw: (g: Graphics) => void): Texture {
  const g = new Graphics();
  draw(g);
  const texture = renderer.generateTexture({ target: g, resolution: 2, antialias: true });
  g.destroy();
  return texture;
}

function buildFallbackHero(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    g.circle(0, 0, 28).fill({ color: 0x2563eb }).stroke({ color: 0xe0f2fe, width: 3 });
    g.circle(-8, -5, 4).fill(0xffffff);
    g.circle(8, -5, 4).fill(0xffffff);
  });
}

function buildPopupBug(renderer: Renderer, whiteFlash: boolean): Texture {
  return bake(renderer, (g) => {
    if (whiteFlash) {
      g.roundRect(-17, -14, 34, 28, 7).fill(0xffffff);
      g.circle(-11, -16, 3.5).fill(0xffffff);
      g.circle(11, -16, 3.5).fill(0xffffff);
      return;
    }
    // 软阴影底座
    g.ellipse(0, 14, 15, 5).fill({ color: 0x020617, alpha: 0.45 });
    // 触角
    g.moveTo(-7, -13).lineTo(-12, -20).stroke({ color: 0xfb7185, width: 2.5, cap: "round" });
    g.moveTo(7, -13).lineTo(12, -20).stroke({ color: 0xfb7185, width: 2.5, cap: "round" });
    g.circle(-12, -20, 2.6).fill(0xfde047);
    g.circle(12, -20, 2.6).fill(0xfde047);
    // 弹窗窗口主体
    g.roundRect(-16, -13, 32, 26, 6)
      .fill(0x27193f)
      .stroke({ color: 0xfb7185, width: 2.2 });
    // 顶部红色告警标题栏
    g.roundRect(-15, -12, 30, 8, 4).fill(0xf43f5e);
    g.circle(-10, -8, 1.5).fill(0xfef08a);
    g.circle(-5.5, -8, 1.5).fill(0xffffff);
    // 凶萌双眼
    g.circle(-6, 3, 3.3).fill(0xffffff);
    g.circle(6, 3, 3.3).fill(0xffffff);
    g.circle(-5.5, 3.5, 1.7).fill(0x0f172a);
    g.circle(6.5, 3.5, 1.7).fill(0x0f172a);
    // 怒眉
    g.moveTo(-10, -1).lineTo(-3, 1.5).stroke({ color: 0xfda4af, width: 2, cap: "round" });
    g.moveTo(10, -1).lineTo(3, 1.5).stroke({ color: 0xfda4af, width: 2, cap: "round" });
  });
}

function buildWhaleShot(renderer: Renderer, tierIndex: number): Texture {
  const mainColor = TIER_COLORS[tierIndex] ?? 0x38bdf8;
  const glowColor = TIER_GLOWS[tierIndex] ?? 0x0ea5e9;
  return bake(renderer, (g) => {
    // 外层光晕（朝向 +X）
    g.ellipse(0, 0, 18, 12).fill({ color: glowColor, alpha: 0.3 });
    // 尾鳍
    g.poly([-14, 0, -21, -7, -17, 0, -21, 7]).fill(mainColor);
    // 圆滚水鲸主体
    g.ellipse(2, 0, 13, 9).fill(mainColor).stroke({ color: 0xffffff, width: 1.6, alpha: 0.85 });
    // 亮白肚皮与高光
    g.ellipse(4, 2.5, 8, 4).fill({ color: 0xffffff, alpha: 0.72 });
    g.circle(8, -2, 2).fill(0x0b1a30);
    g.circle(8.6, -2.6, 0.8).fill(0xffffff);
  });
}

function buildWeaponCannon(renderer: Renderer, tierIndex: number): Texture {
  const color = TIER_COLORS[tierIndex] ?? 0xcbd5e1;
  const glow = TIER_GLOWS[tierIndex] ?? 0x94a3b8;
  return bake(renderer, (g) => {
    // 品阶光圈（Spec 第 6 节）
    g.circle(0, 0, 14).fill({ color: glow, alpha: 0.16 }).stroke({ color, width: 2, alpha: 0.9 });
    // 迷你鲸鱼水炮剪影（朝向 +X）
    g.roundRect(-8, -5, 16, 10, 5).fill(0x0f2544).stroke({ color, width: 1.8 });
    g.roundRect(5, -3.5, 7, 7, 2.5).fill(color);
    g.circle(1, -1.5, 1.6).fill(0xffffff);
  });
}

function buildEnemyOrb(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    // 最顶层高对比敌方弹幕：亮白内芯 + 珊瑚红强发光描边
    g.circle(0, 0, 14).fill({ color: 0xff3b5c, alpha: 0.34 });
    g.circle(0, 0, 9.5).fill(0xfb4e63).stroke({ color: 0xff9eb0, width: 2 });
    g.circle(0, 0, 4.8).fill(0xffffff);
  });
}

function buildXpPickup(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    // Token 经验豆：青色菱形
    g.circle(0, 0, 11).fill({ color: 0x22d3ee, alpha: 0.24 });
    g.poly([0, -8.5, 7, 0, 0, 8.5, -7, 0])
      .fill(0x22d3ee)
      .stroke({ color: 0xecfeff, width: 1.4 });
    g.poly([0, -4.5, 3.2, 0, 0, 4.5, -3.2, 0]).fill(0xcffafe);
  });
}

function buildGoldPickup(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    // 金币：金色圆片
    g.circle(0, 0, 10.5).fill({ color: 0xfbbf24, alpha: 0.24 });
    g.circle(0, 0, 7).fill(0xfbbf24).stroke({ color: 0xb45309, width: 1.6 });
    g.circle(-1.5, -1.8, 2.6).fill({ color: 0xfef3c7, alpha: 0.9 });
  });
}

function buildParticleDot(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    g.circle(0, 0, 8).fill({ color: 0xffffff, alpha: 0.32 });
    g.circle(0, 0, 5).fill(0xffffff);
  });
}

function buildParticleDiamond(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    g.poly([0, -7, 5, 0, 0, 7, -5, 0]).fill(0xffffff);
  });
}

function buildShockwaveRing(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    g.circle(0, 0, 48).stroke({ color: 0xffffff, width: 4 });
  });
}

function buildFloorAura(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    g.ellipse(0, 0, 30, 13).fill({ color: 0x38bdf8, alpha: 0.16 });
    g.ellipse(0, 0, 21, 9).fill({ color: 0x67e8f9, alpha: 0.24 });
    g.ellipse(0, 0, 24, 10).stroke({ color: 0x38bdf8, width: 1.2, alpha: 0.5 });
  });
}

export async function createStageTextures(renderer: Renderer): Promise<StageTextures> {
  ensureDamageFont();

  const base = import.meta.env.BASE_URL || "/";
  const heroUrl = `${base.endsWith("/") ? base : `${base}/`}assets/deepseek.png`;

  let hero: Texture;
  let heroFallback = false;
  try {
    hero = await Assets.load<Texture>(heroUrl);
  } catch (error) {
    console.warn("加载主角贴图失败，使用兜底图形:", heroUrl, error);
    hero = buildFallbackHero(renderer);
    heroFallback = true;
  }

  const popupBug = buildPopupBug(renderer, false);
  const popupBugFlash = buildPopupBug(renderer, true);
  const whaleShots = [
    buildWhaleShot(renderer, 0),
    buildWhaleShot(renderer, 1),
    buildWhaleShot(renderer, 2),
    buildWhaleShot(renderer, 3),
  ] as const;
  const weaponCannons = [
    buildWeaponCannon(renderer, 0),
    buildWeaponCannon(renderer, 1),
    buildWeaponCannon(renderer, 2),
    buildWeaponCannon(renderer, 3),
  ] as const;
  const enemyOrb = buildEnemyOrb(renderer);
  const xpPickup = buildXpPickup(renderer);
  const goldPickup = buildGoldPickup(renderer);
  const particleDot = buildParticleDot(renderer);
  const particleDiamond = buildParticleDiamond(renderer);
  const shockwaveRing = buildShockwaveRing(renderer);
  const floorAura = buildFloorAura(renderer);

  const generated: Texture[] = [
    popupBug,
    popupBugFlash,
    ...whaleShots,
    ...weaponCannons,
    enemyOrb,
    xpPickup,
    goldPickup,
    particleDot,
    particleDiamond,
    shockwaveRing,
    floorAura,
  ];
  if (heroFallback) generated.push(hero);

  return {
    hero,
    heroFallback,
    popupBug,
    popupBugFlash,
    whaleShots,
    weaponCannons,
    enemyOrb,
    xpPickup,
    goldPickup,
    particleDot,
    particleDiamond,
    shockwaveRing,
    floorAura,
    destroy() {
      for (const tex of generated) tex.destroy(true);
    },
  };
}
