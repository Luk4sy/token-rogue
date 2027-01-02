import { tryLoad } from "./assets";
import { fitRoom, type MapArt } from "./mapLayout";
import { loadAquarium, ORB_RADIUS } from "./aquarium";
import { loadHero } from "./heroRig";
import { type AmbientArt, loadAmbient } from "./ambient";
import { loadMobs } from "./mobAtlas";
import { loadBossFx } from "./bossFx";
import { loadAtlas, PartAtlas } from "./partAtlas";
import { BitmapFont, Graphics, type Renderer, type Texture } from "pixi.js";
import type { WeaponId } from "../contract/types";
import { TIER_COLORS, TIER_GLOWS, TWIN_COLORS } from "./visualModel";

export const DAMAGE_FONT_NAME = "ai-rogue-dmg-font";

type PerTierTextures = readonly [Texture, Texture, Texture, Texture];

export interface StageTextures {
  aquarium: Awaited<ReturnType<typeof loadAquarium>>;
  hero: Awaited<ReturnType<typeof loadHero>>;

  /** 杂兵图集，缺图时为 null，退回下面的矢量图。 */
  mobs: Awaited<ReturnType<typeof loadMobs>>;
  /** 鲸鱼弹丸、水花和四阶外观，缺图时为 null，退回矢量弹丸。 */
  whales: PartAtlas | null;
  /** 水刀、分身炮台和主角事件的零件，缺图时为 null，退回矢量图。 */
  surge: PartAtlas | null;
  ambient: AmbientArt | null;
  bossFx: PartAtlas | null;
  gpt: PartAtlas | null;
  wall: PartAtlas | null;
  gptFallback: Texture;
  grok: PartAtlas | null;
  gemini: PartAtlas | null;

  // 五种敌人（含受击白闪与 Grok 硬直态、双子 0/1 固定配色）
  popupBug: Texture;
  popupBugFlash: Texture;
  adTurret: Texture;
  adTurretFlash: Texture;
  fatSlime: Texture;
  fatSlimeFlash: Texture;
  grokElite: Texture;
  grokRest: Texture;
  grokEliteFlash: Texture;
  geminiTwin0: Texture;
  geminiTwin1: Texture;
  geminiTwinFlash: Texture;

  // 四种环绕武器 × 四品阶
  weapons: Record<WeaponId, [Texture, Texture]>;

  // 友方分身炮台底座与炮管（按品阶）
  turretBases: PerTierTextures;
  turretBarrels: PerTierTextures;

  // 友方弹丸
  whaleShots: PerTierTextures;
  boomWhaleOut: PerTierTextures;
  boomWhaleReturn: PerTierTextures;
  turretShots: PerTierTextures;

  // 高对比敌方弹幕（灰度下依然与友方弹丸、掉落清晰区分）
  enemyOrb: Texture;
  gptOrb: Texture;
  enemyStar: Texture;

  // 掉落
  xpPickup: Texture;
  goldPickup: Texture;

  // 特效与状态叠加
  particleDot: Texture;
  particleDiamond: Texture;
  shockwaveRing: Texture;
  floorAura: Texture;
  muzzleFlare: Texture;
  dizzyStar: Texture;
  chargeAura: Texture;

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
    chars: [["0", "9"], ["!", "!"], ["-", "-"], ["+", "+"], "免疫"],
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


// ───────────── 五种敌人矢量剪影 ─────────────

function buildPopupBug(renderer: Renderer, whiteFlash: boolean): Texture {
  return bake(renderer, (g) => {
    if (whiteFlash) {
      g.roundRect(-17, -14, 34, 28, 7).fill(0xffffff);
      g.circle(-11, -16, 3.5).fill(0xffffff);
      g.circle(11, -16, 3.5).fill(0xffffff);
      return;
    }
    g.ellipse(0, 14, 15, 5).fill({ color: 0x020617, alpha: 0.45 });
    g.moveTo(-7, -13).lineTo(-12, -20).stroke({ color: 0xfb7185, width: 2.5, cap: "round" });
    g.moveTo(7, -13).lineTo(12, -20).stroke({ color: 0xfb7185, width: 2.5, cap: "round" });
    g.circle(-12, -20, 2.6).fill(0xfde047);
    g.circle(12, -20, 2.6).fill(0xfde047);
    g.roundRect(-16, -13, 32, 26, 6)
      .fill(0x27193f)
      .stroke({ color: 0xfb7185, width: 2.2 });
    g.roundRect(-15, -12, 30, 8, 4).fill(0xf43f5e);
    g.circle(-10, -8, 1.5).fill(0xfef08a);
    g.circle(-5.5, -8, 1.5).fill(0xffffff);
    g.circle(-6, 3, 3.3).fill(0xffffff);
    g.circle(6, 3, 3.3).fill(0xffffff);
    g.circle(-5.5, 3.5, 1.7).fill(0x0f172a);
    g.circle(6.5, 3.5, 1.7).fill(0x0f172a);
    g.moveTo(-10, -1).lineTo(-3, 1.5).stroke({ color: 0xfda4af, width: 2, cap: "round" });
    g.moveTo(10, -1).lineTo(3, 1.5).stroke({ color: 0xfda4af, width: 2, cap: "round" });
  });
}

/** 广告炮台：八角装甲炮座 + 三脚支架 + 朝向 +X 的重炮口（剪影一眼区别于矩形弹窗虫） */
function buildAdTurret(renderer: Renderer, whiteFlash: boolean): Texture {
  return bake(renderer, (g) => {
    const oct = [-13, -17, 13, -17, 18, -11, 18, 11, 13, 17, -13, 17, -18, 11, -18, -11];
    if (whiteFlash) {
      g.poly(oct).fill(0xffffff);
      g.roundRect(8, -7, 18, 14, 4).fill(0xffffff);
      return;
    }
    // 支架脚（前后四个斜撑）
    g.moveTo(-14, -14).lineTo(-22, -21).stroke({ color: 0x9a3412, width: 4, cap: "round" });
    g.moveTo(-14, 14).lineTo(-22, 21).stroke({ color: 0x9a3412, width: 4, cap: "round" });
    g.moveTo(10, -15).lineTo(16, -22).stroke({ color: 0x9a3412, width: 3.5, cap: "round" });
    g.moveTo(10, 15).lineTo(16, 22).stroke({ color: 0x9a3412, width: 3.5, cap: "round" });
    // 八角装甲主体（暖橙褐工业炮台）
    g.poly(oct).fill(0x3b1d12).stroke({ color: 0xfb923c, width: 2.5 });
    // 内部警示斜纹圈
    g.circle(-2, 0, 11).fill(0x5c2410).stroke({ color: 0xfdba74, width: 1.5 });
    // 朝向 +X 的重型炮管
    g.roundRect(6, -6.5, 20, 13, 3.5).fill(0x1f1414).stroke({ color: 0xfb923c, width: 2 });
    g.rect(20, -5, 5, 10).fill(0xff4d4f);
    // 顶盖广播喇叭/红灯核心
    g.circle(-2, 0, 5.5).fill(0xf97316).stroke({ color: 0xfef08a, width: 1.6 });
    g.circle(-2, 0, 2.2).fill(0xffffff);
  });
}

/** 撞击胖史莱姆：宽大圆润胶质穹顶 + 波浪底裙 + 体内气泡 + 憨厚怒眉（大而厚） */
function buildFatSlime(renderer: Renderer, whiteFlash: boolean): Texture {
  return bake(renderer, (g) => {
    if (whiteFlash) {
      g.ellipse(0, 2, 27, 23).fill(0xffffff);
      return;
    }
    // 厚重阴影
    g.ellipse(0, 21, 26, 8).fill({ color: 0x020617, alpha: 0.52 });
    // 外层胶质大穹顶
    g.ellipse(0, 2, 26, 22).fill(0x365314).stroke({ color: 0xa3e635, width: 3 });
    // 内部明亮果冻层
    g.ellipse(0, 0, 22, 18).fill(0x65a30d);
    // 波浪裙边小鼓包
    g.circle(-17, 15, 7).fill(0x65a30d).stroke({ color: 0xa3e635, width: 2 });
    g.circle(0, 17, 8).fill(0x65a30d).stroke({ color: 0xa3e635, width: 2 });
    g.circle(17, 15, 7).fill(0x65a30d).stroke({ color: 0xa3e635, width: 2 });
    // 顶部果冻高光与体内气泡
    g.ellipse(-8, -10, 9, 4.5).fill({ color: 0xecfccb, alpha: 0.55 });
    g.circle(13, -7, 3.5).fill({ color: 0xd9f99d, alpha: 0.45 });
    g.circle(-13, 6, 3).fill({ color: 0xd9f99d, alpha: 0.4 });
    // 粗眉大眼与憨厚宽嘴
    g.circle(-8, 1, 4.5).fill(0xffffff);
    g.circle(8, 1, 4.5).fill(0xffffff);
    g.circle(-7.5, 2, 2.2).fill(0x1a2e05);
    g.circle(8.5, 2, 2.2).fill(0x1a2e05);
    g.moveTo(-14, -4).lineTo(-4, -1.5).stroke({ color: 0x1a2e05, width: 2.6, cap: "round" });
    g.moveTo(14, -4).lineTo(4, -1.5).stroke({ color: 0x1a2e05, width: 2.6, cap: "round" });
    g.roundRect(-8, 8, 16, 4.5, 2.2).fill(0x1a2e05);
  });
}

/** Grok 精英 Boss：棱角重甲机械牛头剪影 + 双锋利红角 + X 形炽红核心 */
function buildGrok(renderer: Renderer, mode: "normal" | "rest" | "flash"): Texture {
  return bake(renderer, (g) => {
    if (mode === "flash") {
      g.poly([
        -28, -14, -36, -32, -16, -24, 0, -30, 16, -24, 36, -32, 28, -14,
        33, 6, 22, 27, -22, 27, -33, 6,
      ]).fill(0xffffff);
      return;
    }
    const isRest = mode === "rest";
    const bodyFill = isRest ? 0x334155 : 0x2a1019;
    const armorFill = isRest ? 0x475569 : 0x451220;
    const trim = isRest ? 0x94a3b8 : 0xf43f5e;
    const horn = isRest ? 0x64748b : 0xff4d6d;
    const visor = isRest ? 0x64748b : 0xff2a55;
    const core = isRest ? 0x94a3b8 : 0xfde047;

    // 地面重阴影与气场圈
    g.ellipse(0, 28, 32, 10).fill({ color: 0x020617, alpha: 0.55 });
    if (!isRest) {
      g.circle(0, 0, 36).fill({ color: 0xef4444, alpha: 0.14 });
    }
    // 顶部双尖角（机甲冲撞牛角）
    g.poly([-18, -18, -36, -34, -27, -8]).fill(horn).stroke({ color: 0xffffff, width: 1.4, alpha: isRest ? 0.35 : 0.85 });
    g.poly([18, -18, 36, -34, 27, -8]).fill(horn).stroke({ color: 0xffffff, width: 1.4, alpha: isRest ? 0.35 : 0.85 });
    // 厚重六边机甲躯体
    g.poly([-28, -16, 0, -28, 28, -16, 32, 8, 20, 26, -20, 26, -32, 8])
      .fill(bodyFill)
      .stroke({ color: trim, width: 3 });
    // 肩甲护板
    g.roundRect(-33, -10, 11, 20, 4).fill(armorFill).stroke({ color: trim, width: 2 });
    g.roundRect(22, -10, 11, 20, 4).fill(armorFill).stroke({ color: trim, width: 2 });
    // 胸部发光 X 徽章
    g.moveTo(-10, 6).lineTo(10, 20).stroke({ color: core, width: 3.5, cap: "round" });
    g.moveTo(10, 6).lineTo(-10, 20).stroke({ color: core, width: 3.5, cap: "round" });
    // 头部炽红目镜（硬直时暗淡成疲惫斜杠眼）
    g.roundRect(-20, -14, 40, 13, 5).fill(0x0f172a).stroke({ color: trim, width: 1.8 });
    if (isRest) {
      // 硬直疲惫眼（><）
      g.moveTo(-13, -10).lineTo(-5, -7).lineTo(-13, -4).stroke({ color: 0xcbd5e1, width: 2.2, cap: "round" });
      g.moveTo(13, -10).lineTo(5, -7).lineTo(13, -4).stroke({ color: 0xcbd5e1, width: 2.2, cap: "round" });
    } else {
      g.roundRect(-16, -11, 32, 7, 3).fill(visor);
      g.circle(-9, -7.5, 2.4).fill(0xffffff);
      g.circle(9, -7.5, 2.4).fill(0xffffff);
    }
  });
}

/** Gemini 双子 Boss：悬浮双翼星棱剪影（0 号金 #fbbf24 / 1 号紫粉 #e879f9） */
function buildGeminiTwin(renderer: Renderer, palette: "gold" | "magenta" | "flash"): Texture {
  return bake(renderer, (g) => {
    const leftWing = [-14, -4, -34, -22, -28, 4, -34, 22, -14, 10];
    const rightWing = [14, -4, 34, -22, 28, 4, 34, 22, 14, 10];
    const coreDiamond = [0, -28, 19, 0, 0, 28, -19, 0];

    if (palette === "flash") {
      g.poly(leftWing).fill(0xffffff);
      g.poly(rightWing).fill(0xffffff);
      g.poly(coreDiamond).fill(0xffffff);
      return;
    }

    const main = palette === "gold" ? TWIN_COLORS[0] : TWIN_COLORS[1];
    const dark = palette === "gold" ? 0x78350f : 0x581c87;
    const bright = palette === "gold" ? 0xfef3c7 : 0xf5d0fe;

    // 外层光环与悬浮阴影
    g.ellipse(0, 28, 22, 7).fill({ color: 0x020617, alpha: 0.48 });
    g.circle(0, 0, 32).fill({ color: main, alpha: 0.16 });
    // 顶部星冠光环
    g.ellipse(0, -26, 14, 4.5).stroke({ color: bright, width: 2.2 });
    // 双晶体翼（与 Grok 的敦实牛头形成强烈剪影对比）
    g.poly(leftWing).fill(dark).stroke({ color: main, width: 2.5 });
    g.poly(rightWing).fill(dark).stroke({ color: main, width: 2.5 });
    // 中央星棱晶体躯体
    g.poly(coreDiamond).fill(main).stroke({ color: bright, width: 2.4 });
    g.poly([0, -17, 10, 0, 0, 17, -10, 0]).fill(dark);
    // 发光核心星眼
    g.poly([0, -10, 4, -4, 10, 0, 4, 4, 0, 10, -4, 4, -10, 0, -4, -4]).fill(bright);
    g.circle(0, 0, 3.5).fill(0xffffff);
  });
}

// ───────────── 四种环绕武器 × 四品阶 ─────────────

const WEAPON_SHAPES: Record<WeaponId, (g: Graphics) => Graphics> = {
  whale_gun: (g) => g.poly([-46, -16, 50, -16, 50, 8, -10, 8, -16, 40, -40, 40]),
  think_ray: (g) => g.star(0, 0, 4, 52, 16),
  boom_whale: (g) => g.poly([-40, -44, 8, -46, 48, 0, 8, 46, -40, 44, -4, 0]),
  mini_turret: (g) => g.roundRect(-36, -6, 72, 44, 10).rect(-6, -40, 52, 28),
};

/** 图标和描边成对使用，缺任何一张就整对换成简单图形。generated 收下新建的贴图，供销毁。 */
async function loadOrbit(renderer: Renderer, base: string, id: WeaponId, generated: Texture[]): Promise<[Texture, Texture]> {
  const [icon, rim] = await Promise.all([
    tryLoad<Texture>(base + id + ".png", "环绕武器"),
    tryLoad<Texture>(base + id + "_rim.png", "环绕武器描边"),
  ]);
  if (icon && rim) return [icon, rim];
  const shape = WEAPON_SHAPES[id];
  const drawn: [Texture, Texture] = [
    bake(renderer, (g) => shape(g).fill(0x8bd8ff).stroke({ color: 0x0b254a, width: 5, join: "round" })),
    bake(renderer, (g) => shape(g).stroke({ color: 0xffffff, width: 13, join: "round" })),
  ];
  generated.push(...drawn);
  return drawn;
}

// ───────────── 友方分身炮台（底座 + 旋转炮管）─────────────

function buildTurretBase(renderer: Renderer, tierIndex: number): Texture {
  const color = TIER_COLORS[tierIndex] ?? 0xcbd5e1;
  return bake(renderer, (g) => {
    // 友方青蓝光圈（一眼看出是自己人，和敌方暖橙广告炮台彻底区分）
    g.circle(0, 0, 20).fill({ color: 0x38bdf8, alpha: 0.16 }).stroke({ color: 0x67e8f9, width: 1.5, alpha: 0.65 });
    // 六边形底座
    const hex = [0, -16, 14, -8, 14, 8, 0, 16, -14, 8, -14, -8];
    g.poly(hex).fill(0x0c2748).stroke({ color, width: 2.4 });
    // 可爱小鲸鱼侧鳍装饰
    g.ellipse(-13, 0, 4, 6).fill(0x38bdf8);
    g.ellipse(13, 0, 4, 6).fill(0x38bdf8);
    // 友方蓝白核心
    g.circle(0, 0, 7.5).fill(0x0ea5e9).stroke({ color: 0xe0f2fe, width: 1.8 });
  });
}

function buildTurretBarrel(renderer: Renderer, tierIndex: number): Texture {
  const color = TIER_COLORS[tierIndex] ?? 0xcbd5e1;
  return bake(renderer, (g) => {
    // 炮管朝向 +X，锚点在中心 (0,0)
    g.roundRect(-4, -4.5, 22, 9, 4).fill(0xe0f2fe).stroke({ color, width: 2 });
    g.roundRect(12, -3, 7, 6, 2).fill(color);
    g.circle(1, 0, 3).fill(0x0b1a30);
    g.circle(1.8, -0.8, 1.1).fill(0xffffff);
  });
}

// ───────────── 五种弹丸（灰度下敌弹 / 友方弹丸 / 掉落一眼可分）─────────────

function buildWhaleShot(renderer: Renderer, tierIndex: number): Texture {
  const mainColor = TIER_COLORS[tierIndex] ?? 0x38bdf8;
  const glowColor = TIER_GLOWS[tierIndex] ?? 0x0ea5e9;
  return bake(renderer, (g) => {
    g.ellipse(0, 0, 17, 11).fill({ color: glowColor, alpha: 0.25 });
    g.poly([-14, 0, -21, -7, -17, 0, -21, 7]).fill(mainColor);
    g.ellipse(2, 0, 13, 8.5).fill(mainColor).stroke({ color: 0xe0f2fe, width: 1.4, alpha: 0.72 });
    g.ellipse(4, 2.5, 7.5, 3.5).fill({ color: 0xffffff, alpha: 0.55 });
    g.circle(8, -2, 1.8).fill(0x0b1a30);
  });
}

/** 回旋大肥鱼：大弯月鲸鱼剪影；回程时附加醒目青金旋风回环 */
function buildBoomWhale(renderer: Renderer, tierIndex: number, returning: boolean): Texture {
  const mainColor = TIER_COLORS[tierIndex] ?? 0x38bdf8;
  const glowColor = TIER_GLOWS[tierIndex] ?? 0x0ea5e9;
  return bake(renderer, (g) => {
    // 外旋风环
    g.circle(0, 0, 25).fill({ color: returning ? 0x22d3ee : glowColor, alpha: returning ? 0.22 : 0.16 });
    if (returning) {
      // 回程醒目双弧旋涡（先 moveTo 到各弧起点，避免内部连线）
      const a1 = -0.6;
      const a2 = Math.PI - 0.6;
      g.moveTo(Math.cos(a1) * 24, Math.sin(a1) * 24)
        .arc(0, 0, 24, a1, 1.5)
        .stroke({ color: 0xfde047, width: 3, cap: "round" });
      g.moveTo(Math.cos(a2) * 24, Math.sin(a2) * 24)
        .arc(0, 0, 24, a2, Math.PI + 1.5)
        .stroke({ color: 0x67e8f9, width: 3, cap: "round" });
      g.circle(0, 0, 19).stroke({ color: 0xffffff, width: 1.6, alpha: 0.75 });
    } else {
      g.circle(0, 0, 23).stroke({ color: mainColor, width: 1.8, alpha: 0.55 });
    }
    // 弯曲大肥鱼月牙躯干
    g.poly([-18, -14, 2, -16, 20, 0, 2, 16, -18, 14, -4, 6, 0, 0, -4, -6])
      .fill(mainColor)
      .stroke({ color: returning ? 0xfef08a : 0xffffff, width: 2.2 });
    // 肥鱼眼睛与尾鳍点缀
    g.circle(8, -4, 3).fill(0x0b1a30);
    g.circle(9, -5, 1.2).fill(0xffffff);
    g.ellipse(2, 5, 7, 3.5).fill({ color: 0xffffff, alpha: 0.62 });
  });
}

/** 分身炮台弹丸：细长小巧的青色胶囊光弹 */
function buildTurretShot(renderer: Renderer, tierIndex: number): Texture {
  const color = TIER_COLORS[tierIndex] ?? 0x38bdf8;
  return bake(renderer, (g) => {
    g.roundRect(-10, -4, 20, 8, 4).fill({ color, alpha: 0.3 });
    g.roundRect(-8, -2.8, 16, 5.6, 2.8).fill(color).stroke({ color: 0xe0f2fe, width: 1.1 });
  });
}

/** 红球最外实边与判定半径一致。外部只有透明光晕，主体不随时间缩放。 */
function buildEnemyOrb(renderer: Renderer, gpt = false): Texture {
  return bake(renderer, (g) => {
    for (const r of [14, 11, 9]) g.circle(0, 0, r).fill({ color: gpt ? 0xff6b35 : 0xff264a, alpha: 0.12 });
    g.circle(0, 0, ORB_RADIUS).fill(0x160521);
    g.circle(0, 0, 5.65).fill(gpt ? 0xff501d : 0xff2444);
    g.circle(0, 0, 4.4).fill(gpt ? 0xff9742 : 0xff6871);
    g.circle(0, 0, 3.8).fill(0xffffff);
  });
}

/** 双子星弹：实心四角星主体收至贴近判定半径 r=8（尖角 9.2，外留淡光晕），灰度下形态唯一 */
function buildEnemyStar(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    // 柔和淡光晕
    g.circle(0, 0, 12.8).fill({ color: 0xff5722, alpha: 0.2 });
    // 实心锐利四角星（尖角 9.2、腰宽 3.8，整体视觉面积紧贴 r=8 判定圆）
    const outer = [0, -9.2, 3.4, -3.4, 9.2, 0, 3.4, 3.4, 0, 9.2, -3.4, 3.4, -9.2, 0, -3.4, -3.4];
    g.poly(outer).fill(0xff5a36).stroke({ color: 0x1a030a, width: 1.9, join: "miter" });
    // 内金星环
    const mid = [0, -6.2, 2.2, -2.2, 6.2, 0, 2.2, 2.2, 0, 6.2, -2.2, 2.2, -6.2, 0, -2.2, -2.2];
    g.poly(mid).fill(0xfde047);
    // 极亮白芯
    g.circle(0, 0, 2.7).fill(0xffffff);
  });
}

// ───────────── 掉落与特效贴图 ─────────────

function buildXpPickup(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    g.circle(0, 0, 9.5).fill({ color: 0x22d3ee, alpha: 0.2 });
    g.poly([0, -7.5, 6, 0, 0, 7.5, -6, 0])
      .fill(0x22d3ee)
      .stroke({ color: 0xecfeff, width: 1.2 });
    g.poly([0, -3.5, 2.5, 0, 0, 3.5, -2.5, 0]).fill(0xcffafe);
  });
}

function buildGoldPickup(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    g.circle(0, 0, 9).fill({ color: 0xfbbf24, alpha: 0.2 });
    g.circle(0, 0, 6.2).fill(0xf59e0b).stroke({ color: 0x78350f, width: 1.4 });
    g.circle(-1.2, -1.5, 2.2).fill({ color: 0xfef3c7, alpha: 0.88 });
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

/** 敌人开火前 0.3s 亮炮口 / 身体变亮星芒 */
function buildMuzzleFlare(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    g.circle(0, 0, 16).fill({ color: 0xfbbf24, alpha: 0.32 });
    g.poly([0, -14, 3.5, -3.5, 14, 0, 3.5, 3.5, 0, 14, -3.5, 3.5, -14, 0, -3.5, -3.5])
      .fill(0xffffff)
      .stroke({ color: 0xfef08a, width: 1.5 });
    g.circle(0, 0, 5.5).fill(0xffffff);
  });
}

/** Grok 硬直喘气头顶旋转晕星 */
function buildDizzyStar(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    g.poly([0, -7, 2.2, -2.2, 7, 0, 2.2, 2.2, 0, 7, -2.2, 2.2, -7, 0, -2.2, -2.2])
      .fill(0xfde047)
      .stroke({ color: 0x78350f, width: 1.2 });
  });
}

/** Grok 瞄准蓄力脉冲红白光圈 */
function buildChargeAura(renderer: Renderer): Texture {
  return bake(renderer, (g) => {
    g.circle(0, 0, 42).fill({ color: 0xef4444, alpha: 0.16 }).stroke({ color: 0xff4d6d, width: 3.5 });
    g.circle(0, 0, 34).stroke({ color: 0xffffff, width: 1.8, alpha: 0.85 });
  });
}

function makePerTier(renderer: Renderer, builder: (r: Renderer, tierIndex: number) => Texture): PerTierTextures {
  return [
    builder(renderer, 0),
    builder(renderer, 1),
    builder(renderer, 2),
    builder(renderer, 3),
  ] as const;
}

export async function createStageTextures(renderer: Renderer, map?: MapArt): Promise<StageTextures> {
  ensureDamageFont();

  const base = import.meta.env.BASE_URL || "/";
  const root = base.replace(/\/?$/, "/") + "assets/";
  const generated: Texture[] = [];
  const [aquarium, ambient, bossFx, grokArt, geminiArt, gptArt, wallArt, hero, mobs, whaleArt, surgeArt, whale_gun, think_ray, boom_whale, mini_turret] = await Promise.all([
    loadAquarium(root), loadAmbient(root), loadBossFx(root), loadAtlas(root, "grok", "暴走女王", "bosses"),
    loadAtlas(root, "gemini", "黑心双子", "bosses"),
    loadAtlas(root, "gpt", "合规总裁", "bosses/gpt"), loadAtlas(root, "wall", "免责墙", "bosses/gpt"),
    loadHero(root), loadMobs(root), loadAtlas(root, "whales", "鲸鱼弹丸"),
    loadAtlas(root, "surge", "射线、分身炮台和升级合成特效"),
    loadOrbit(renderer, root + "orbit/", "whale_gun", generated), loadOrbit(renderer, root + "orbit/", "think_ray", generated),
    loadOrbit(renderer, root + "orbit/", "boom_whale", generated), loadOrbit(renderer, root + "orbit/", "mini_turret", generated),
  ]);
  if (aquarium.layout) {
    const { layout, groups } = fitRoom(aquarium.layout, ambient?.groups, map);
    aquarium.layout = layout;
    if (ambient) ambient.groups = groups;
    // 只烘焙一次小光斑，九点共享，随场景纹理释放。
    const light = bake(renderer, g => {
      for (let r = 48; r > 0; r--) g.circle(0, 0, r).fill({ color: 0xffffff, alpha: 0.042 });
    });
    aquarium.textures.siteLight = light;
    generated.push(light);
  }
  const whales = whaleArt && new PartAtlas(whaleArt.data, whaleArt.source);
  const gemini = geminiArt && new PartAtlas(geminiArt.data, geminiArt.source);
  const gpt = gptArt && new PartAtlas(gptArt.data, gptArt.source);
  const wall = wallArt && new PartAtlas(wallArt.data, wallArt.source);
  const gptFallback = bake(renderer, g => g.poly([-30,-32,0,-22,30,-32,28,6,0,32,-28,6])
    .fill(0x047857).stroke({color:0xa7f3d0,width:3}).circle(0,0,12).fill(0xf8fafc));
  generated.push(gptFallback);
  const grok = grokArt && new PartAtlas(grokArt.data, grokArt.source);
  // 四阶外观取自鲸鱼图集，缺了它这一套也用不了。
  const surge = whales && surgeArt && new PartAtlas(surgeArt.data, surgeArt.source);
  const weapons = { whale_gun, think_ray, boom_whale, mini_turret };

  const popupBug = buildPopupBug(renderer, false);
  const popupBugFlash = buildPopupBug(renderer, true);
  const adTurret = buildAdTurret(renderer, false);
  const adTurretFlash = buildAdTurret(renderer, true);
  const fatSlime = buildFatSlime(renderer, false);
  const fatSlimeFlash = buildFatSlime(renderer, true);
  const grokElite = buildGrok(renderer, "normal");
  const grokRest = buildGrok(renderer, "rest");
  const grokEliteFlash = buildGrok(renderer, "flash");
  const geminiTwin0 = buildGeminiTwin(renderer, "gold");
  const geminiTwin1 = buildGeminiTwin(renderer, "magenta");
  const geminiTwinFlash = buildGeminiTwin(renderer, "flash");

  const turretBases = makePerTier(renderer, buildTurretBase);
  const turretBarrels = makePerTier(renderer, buildTurretBarrel);

  const whaleShots = makePerTier(renderer, buildWhaleShot);
  const boomWhaleOut = makePerTier(renderer, (r, i) => buildBoomWhale(r, i, false));
  const boomWhaleReturn = makePerTier(renderer, (r, i) => buildBoomWhale(r, i, true));
  const turretShots = makePerTier(renderer, buildTurretShot);

  const enemyOrb = buildEnemyOrb(renderer);
  const gptOrb = buildEnemyOrb(renderer, true);
  const enemyStar = buildEnemyStar(renderer);
  const xpPickup = buildXpPickup(renderer);
  const goldPickup = buildGoldPickup(renderer);
  const particleDot = buildParticleDot(renderer);
  const particleDiamond = buildParticleDiamond(renderer);
  const shockwaveRing = buildShockwaveRing(renderer);
  const floorAura = buildFloorAura(renderer);
  const muzzleFlare = buildMuzzleFlare(renderer);
  const dizzyStar = buildDizzyStar(renderer);
  const chargeAura = buildChargeAura(renderer);

  generated.push(
    popupBug,
    popupBugFlash,
    adTurret,
    adTurretFlash,
    fatSlime,
    fatSlimeFlash,
    grokElite,
    grokRest,
    grokEliteFlash,
    geminiTwin0,
    geminiTwin1,
    geminiTwinFlash,
    ...turretBases,
    ...turretBarrels,
    ...whaleShots,
    ...boomWhaleOut,
    ...boomWhaleReturn,
    ...turretShots,
    enemyOrb,
    gptOrb,
    enemyStar,
    xpPickup,
    goldPickup,
    particleDot,
    particleDiamond,
    shockwaveRing,
    floorAura,
    muzzleFlare,
    dizzyStar,
    chargeAura,
  );


  return {
    aquarium,
    ambient,
    bossFx,
    grok,
    gpt,
    wall,
    gptFallback,
    gemini,
    hero,
    mobs,
    whales,
    surge,

    popupBug,
    popupBugFlash,
    adTurret,
    adTurretFlash,
    fatSlime,
    fatSlimeFlash,
    grokElite,
    grokRest,
    grokEliteFlash,
    geminiTwin0,
    geminiTwin1,
    geminiTwinFlash,
    weapons,
    turretBases,
    turretBarrels,
    whaleShots,
    boomWhaleOut,
    boomWhaleReturn,
    turretShots,
    enemyOrb,
    gptOrb,
    enemyStar,
    xpPickup,
    goldPickup,
    particleDot,
    particleDiamond,
    shockwaveRing,
    floorAura,
    muzzleFlare,
    dizzyStar,
    chargeAura,
    destroy() {
      hero?.destroy();
      ambient?.atlas.destroy();
      bossFx?.destroy();
      grok?.destroy();
      gpt?.destroy();
      wall?.destroy();
      gemini?.destroy();
      mobs?.destroy();
      whales?.destroy();
      surge?.destroy();
      for (const tex of generated) tex.destroy(true);
    },
  };
}
