/**
 * 假引擎用的文字与价格，照 Spec 5.2～5.4 手写。只供表现层预览，不是数值基准；
 * 真正的数值表在 data/，接入真引擎后这里不再参与游戏。
 */
import type {
  EnemyId, ItemId, PerTier, StatBlock, StatLineView, Tier, UpgradeDef, UpgradeTier, WeaponId,
} from "../../contract/types";

const line = (label: string, value: string): StatLineView => ({ label, value });

interface FakeWeapon {
  name: string;
  icon: string;
  description: string;
  price: PerTier<number>;
  sell: PerTier<number>;
  damage: PerTier<number>;
  statLines(tier: Tier): StatLineView[];
}
type Row = PerTier<number>;
const at = (row: Row, tier: Tier) => row[tier - 1]!;

const gunDamage: Row = [18, 16, 18, 17];
export const RAY_COOLDOWN: Row = [1.15, 1, 0.85, 0.68];
export const RAY_CRIT: Row = [15, 22, 30, 40];
export const BOOM_COOLDOWN: Row = [1.25, 1.12, 0.96, 0.8];
export const BOOM_RADIUS: Row = [22, 24, 26, 30];
export const TURRET_COOLDOWN: Row = [4.2, 3.8, 3.4, 3];
export const TURRET_FIRE: Row = [0.65, 0.55, 0.45, 0.35];
export const TURRET_LIFE: Row = [8, 9, 10, 12];
const rayDamage: Row = [28, 48, 78, 120];
const boomDamage: Row = [20, 18, 21, 27];
const turretDamage: Row = [12, 21, 17, 19];

export const GUN_COOLDOWN: Row = [0.78, 0.68, 0.56, 0.44];
export const GUN_HITS: Row = [1, 2, 3, 5];
export const GUN_RADIUS: Row = [10, 11, 12, 14];

export const WEAPONS: Record<WeaponId, FakeWeapon> = {
  whale_gun: {
    name: "小鲸鱼水炮", icon: "🐋", description: "环绕错峰，分散索敌",
    price: [28, 48, 84, 140], sell: [14, 24, 42, 70], damage: gunDamage,
    statLines: (t) => [
      line("每弹×发数", `${at(gunDamage, t)} × ${[1, 2, 3, 5][t - 1]}`),
      line("冷却", `${at(GUN_COOLDOWN, t)}s`),
      line("最多命中", `${at(GUN_HITS, t)} 个`),
    ],
  },
  think_ray: {
    name: "深度思考射线", icon: "⚡", description: "想清楚了，专打血最多的",
    price: [34, 58, 98, 164], sell: [17, 29, 49, 82], damage: rayDamage,
    statLines: (t) => [
      line("伤害", `${at(rayDamage, t)}`),
      line("冷却", `${at(RAY_COOLDOWN, t)}s`),
      line("额外暴击", `+${at(RAY_CRIT, t)}%`),
      ...(t === 2 || t === 3 ? [line("分叉", t === 2 ? "1 × 15%" : "2 × 25%")] : []),
      ...(t === 4 ? [line("爆破", "50%，半径 70")] : []),
    ],
  },
  boom_whale: {
    name: "回旋大肥鱼", icon: "🌀", description: "甩出去还会飞回来",
    price: [32, 54, 94, 156], sell: [16, 27, 47, 78], damage: boomDamage,
    statLines: (t) => [
      line("每鱼×数量", `${at(boomDamage, t)} × ${t}（去回各一次）`),
      line("冷却", `${at(BOOM_COOLDOWN, t)}s`),
      line("命中", "不限"),
    ],
  },
  mini_turret: {
    name: "迷你分身炮台", icon: "🛰️", description: "在周围空位部署分身",
    price: [35, 60, 102, 172], sell: [18, 30, 51, 86], damage: turretDamage,
    statLines: (t) => [
      line("每弹×发数", `${at(turretDamage, t)} × ${[1, 1, 2, 3][t - 1]}`),
      line("射击间隔", `${at(TURRET_FIRE, t)}s`),
      line("放置间隔", `${at(TURRET_COOLDOWN, t)}s`),
      line("存在", `${at(TURRET_LIFE, t)}s`),
    ],
  },
};
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];

interface FakeItem {
  name: string;
  icon: string;
  description: string;
  price: number;
  effect: Partial<StatBlock>;
  statLines: StatLineView[];
}
export const ITEMS: Record<ItemId, FakeItem> = {
  token_hp: {
    name: "Token 扩容", icon: "❤️", description: "上下文更长，肚子更大", price: 18,
    effect: { maxHp: 20 }, statLines: [line("最大血量", "+20")],
  },
  compute_dmg: {
    name: "算力加压", icon: "💥", description: "大力出奇迹", price: 21,
    effect: { damagePct: 18 }, statLines: [line("伤害", "+18%")],
  },
  infer_spd: {
    name: "推理提速", icon: "⚡", description: "想得快，打得也快", price: 21,
    effect: { attackSpeedPct: 16 }, statLines: [line("攻速", "+16%")],
  },
  crit_hit: {
    name: "精准命中", icon: "🎯", description: "这次真的没有幻觉", price: 19,
    effect: { critChance: 12 }, statLines: [line("暴击率", "+12%")],
  },
  light_shoes: {
    name: "轻量化跑鞋", icon: "👟", description: "参数少了，腿脚快了", price: 17,
    effect: { moveSpeedPct: 14 }, statLines: [line("移速", "+14%")],
  },
  big_magnet: {
    name: "大号磁铁", icon: "🧲", description: "豆子自己会过来，加快算力充能", price: Math.round(24 * 0.8),
    effect: { pickupRadius: 45, goldDropPct: 15 },
    statLines: [line("吸豆范围", "+45"), line("金币掉落", "+15%"), line("充能效率", "+15%")],
  },
};
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const rerollPrice = (count: number) => Math.round((10 + 4 * count) * 0.8);

interface FakeUpgrade {
  name: string;
  icon: string;
  values: readonly [number, number, number];
  suffix: "" | "%";
}
export const UPGRADES: Record<UpgradeDef["stat"], FakeUpgrade> = {
  maxHp: { name: "最大血量", icon: "❤️", values: [12, 18, 26], suffix: "" },
  damagePct: { name: "伤害", icon: "💥", values: [10, 15, 22], suffix: "%" },
  attackSpeedPct: { name: "攻速", icon: "⚡", values: [10, 15, 22], suffix: "%" },
  critChance: { name: "暴击率", icon: "🎯", values: [6, 9, 13], suffix: "%" },
  moveSpeedPct: { name: "移速", icon: "👟", values: [8, 12, 18], suffix: "%" },
  pickupRadius: { name: "吸豆范围", icon: "🧲", values: [30, 45, 66], suffix: "" },
};
export const UPGRADE_STATS = Object.keys(UPGRADES) as UpgradeDef["stat"][];
export const upgradeOption = (stat: UpgradeDef["stat"], tier: UpgradeTier) =>
  ({ stat, tier, value: UPGRADES[stat].values[tier - 1]! });

interface FakeEnemy {
  name: string;
  radius: number;
  hp: number;
  speed: number;
  contact: number;
  xp: number;
  gold: number;
}
/** 杂兵血量另乘 Battle.hpMul；Boss 血量比 Spec 薄，好在半分钟内看完一轮 */
export const ENEMIES: Record<EnemyId, FakeEnemy> = {
  popup_bug: { name: "弹窗虫", radius: 15, hp: 24, speed: 96, contact: 8, xp: 2, gold: 3 },
  ad_turret: { name: "广告炮台", radius: 18, hp: 42, speed: 46, contact: 8, xp: 4, gold: 5 },
  fat_slime: { name: "胖史莱姆", radius: 24, hp: 92, speed: 64, contact: 13, xp: 6, gold: 8 },
  grok_elite: { name: "暴走女王 Grok", radius: 30, hp: 2400, speed: 82, contact: 12, xp: 20, gold: 80 },
  gpt_boss: { name: "合规总裁 GPT", radius: 28, hp: 8800, speed: 76, contact: 14, xp: 0, gold: 120 },
  gemini_twin: { name: "黑心双子 Gemini", radius: 26, hp: 3600, speed: 78, contact: 12, xp: 0, gold: 50 },
};
