/** 《Token Rogue：国模战斗爽》引擎契约。负责人：主程。其他会话不得修改。 */

// ───────────── 基础 ─────────────

export const TICKS_PER_SECOND = 60;
export const WEAPON_SLOT_COUNT = 6;
export const SHOP_CARD_COUNT = 3;

export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
/** 整张地图的逻辑尺寸，比屏幕大；pointer 与所有实体坐标都用这个坐标系，和镜头无关 */
export const ARENA_WIDTH = 3000;
export const ARENA_HEIGHT = 1900;
/** 玩家圆心可到达的范围 */
export const WALKABLE: Readonly<Rect> = { minX: 52, minY: 68, maxX: ARENA_WIDTH - 52, maxY: ARENA_HEIGHT - 48 };
/** 镜头一次看到的大小，固定不缩放；画面按它（不是按地图）等比适配窗口。只归画面，引擎不用 */
export const VIEW_WIDTH = 1200;
export const VIEW_HEIGHT = 760;
/** 镜头跟随：离主角 deadZone 以内不动，超出后按时间常数 followSec 追上，最多偏 maxOffset */
export const CAMERA = { deadZone: 24, maxOffset: 60, followSec: 0.1 } as const;
/**
 * 视野框（规则用）：以主角为中心，碰到地图边 0..ARENA 就整体往里移，不缩小。
 * 刷怪和敌人出手都按它判断，按圆心算、含边界；引擎不需要知道镜头在哪里。
 */
export const SIGHT_WIDTH = 1080;
export const SIGHT_HEIGHT = 640;

export type Tier = 1 | 2 | 3 | 4;
export type UpgradeTier = 1 | 2 | 3;
export type PerTier<T> = readonly [T, T, T, T];
export type EntityId = number;
/** 0..5，对应六个武器槽 */
export type SlotIndex = 0 | 1 | 2 | 3 | 4 | 5;
export type CardIndex = 0 | 1 | 2;

export type WeaponId = "whale_gun" | "think_ray" | "boom_whale" | "mini_turret";
export type ItemId =
  | "token_hp"
  | "compute_dmg"
  | "infer_spd"
  | "crit_hit"
  | "light_shoes"
  | "big_magnet";
export type MobId = "popup_bug" | "ad_turret" | "fat_slime";
export type BossId = "grok_elite" | "gemini_twin" | "gpt_boss";
export type EnemyId = MobId | BossId;

export type GamePhase =
  | "title"
  | "playing"
  | "paused"
  | "wave_sweep"
  | "levelup"
  | "shop"
  | "victory"
  | "gameover";

/** 可加成属性。Pct 结尾的是百分点，累加后再乘基础值；其余为固定值。 */
export type StatKey =
  | "maxHp"
  | "damagePct"
  | "attackSpeedPct"
  | "critChance"
  | "moveSpeedPct"
  | "pickupRadius"
  | "goldDropPct";
export type StatBlock = Record<StatKey, number>;
export type StatDelta = Partial<StatBlock>;

// v4 局外成长。价格数组下标是购买前的等级，长度是满级。
export const META_UPGRADE_IDS = [
  "meta_hp", "meta_dmg", "meta_spd", "meta_move", "meta_gold", "meta_greed",
] as const;
export type MetaUpgradeId = typeof META_UPGRADE_IDS[number];
export interface MetaBonuses {
  metaBonuses: StatDelta;
  metaStartGold: number;
  metaShardBonusPct: number;
}
export interface MetaUpgradeDef {
  name: string;
  prices: readonly number[];
  perRank: Partial<MetaBonuses>;
}
export type MetaUpgrades = Record<MetaUpgradeId, MetaUpgradeDef>;
export interface ShardRules {
  perWave: number;
  killsPerShard: number;
  perNode: number;
  perGrok: number;
  perGemini: number;
  perGpt: number;
  victory: number;
}
/** 各项均为结晶数量，bonus 是四舍五入后增加的部分。 */
export interface ShardBreakdown {
  waves: number;
  kills: number;
  nodes: number;
  grok: number;
  gemini: number;
  gpt: number;
  victory: number;
  bonus: number;
}
export interface MetaSave {
  version: 1;
  shards: number;
  totalShardsEarned: number;
  runsPlayed: number;
  victories: number;
  ranks: Record<MetaUpgradeId, number>;
}
/** 由 app 单独发布，不属于引擎的 UiSnapshot。 */
export interface MetaView extends MetaBonuses {
  /** 本局结晶的入账状态。产出明细仍由 ResultView 给出。 */
  settlement?: {
    runId: number;
    status: "pending" | "credited" | "session" | "failed" | "cleared";
  };
  save: MetaSave;
  storage: "persistent" | "memory" | "invalid" | "unavailable" | "conflict";
  upgrades: readonly (MetaUpgradeDef & {
    id: MetaUpgradeId;
    rank: number;
    nextPrice: number | null;
    canBuy: boolean;
  })[];
}

// ───────────── 内容表（data/ 产出，注入引擎）─────────────

/** v8 形态文案由内容表提供，UI 不按等级推断攻击方式。 */
export interface WeaponFormView {
  label: string;
  description: string;
  /** 一轮真实弹数，瞬时射线为 0，炮台指每次开火。 */
  projectileCount: number;
}
export interface VolleyPattern {
  branch?: { count: number; radius: number; damageRatio: number };
  sideAimDeg?: number;
  focusMargin?: number;
  lateralAmplitude?: number;
  alternateBarrels?: boolean;
  form: WeaponFormView;
  /** 各弹相对瞄准方向的角度（度，顺时针为正）与法向偏移（世界 px）。 */
  lanes: readonly { angleDeg: number; offset: number }[];
}
export interface WeaponCoordination {
  orbitRadius: number;
  orbitDegPerTick: number;
  /** 草案字段保留兼容，v8 不使用固定间隔、固定记忆或按槽转角。 */
  staggerTicks?: number;
  reservationTicks?: number;
  boomSlotStepDeg?: number;
  initialDelayPerSlot?: number;
  recoilPx?: number;
  estimateGraceTicks?: number;
  /** v8 塔选址占位半径，缺省 14 px。 */
  turretRadius?: number;
  turretMinDistance?: number;
  turretRetryTicks?: number;
  turretRings: readonly number[];
  turretCandidates: number;
  turretClearance: number;
}
export interface WeaponTierBase {
  /** v8 正式接入后四武器四阶均填写，damage 是每弹基础伤害。 */
  pattern?: VolleyPattern;
  damage: number;
  cooldownSec: number;
  /** 未打折原价 */
  basePrice: number;
}
interface WeaponDefBase<Id extends WeaponId, T extends WeaponTierBase> {
  id: Id;
  name: string;
  icon: string;
  description: string;
  /** 索敌射程；mini_turret 为炮台的射程；boom_whale 同时是去程终点距离 */
  range: number;
  tiers: PerTier<T>;
}
export interface WhaleGunTier extends WeaponTierBase {
  /** 一颗弹丸最多伤害几个敌人，1 = 命中第一个即消失 */
  maxHits: number;
  /** 弹丸最远飞行距离；null = 飞出场地才消失 */
  maxTravel: number | null;
  projectileSpeed: number;
  projectileRadius: number;
}
export interface ThinkRayTier extends WeaponTierBase {
  bonusCritChance: number;
  /** null = 无爆破；damageRatio 为本次伤害的比例，只作用于其他敌人 */
  explosion: { radius: number; damageRatio: number } | null;
}
export interface BoomWhaleTier extends WeaponTierBase {
  outSpeed: number;
  returnSpeed: number;
  projectileRadius: number;
  catchRadius: number;
  maxReturnSec: number;
}
export interface MiniTurretTier extends WeaponTierBase {
  /** cooldownSec 在此为放置间隔，不受攻速影响 */
  turretLifeSec: number;
  turretFireCooldownSec: number;
  /** 弹丸最远飞行距离；null = 飞出场地才消失 */
  maxTravel: number | null;
  projectileSpeed: number;
  projectileRadius: number;
}
export type WeaponDef =
  | WeaponDefBase<"whale_gun", WhaleGunTier>
  | WeaponDefBase<"think_ray", ThinkRayTier>
  | WeaponDefBase<"boom_whale", BoomWhaleTier>
  | WeaponDefBase<"mini_turret", MiniTurretTier>;
export type WeaponTable = { [K in WeaponId]: Extract<WeaponDef, { id: K }> };

export interface ItemDef {
  id: ItemId;
  name: string;
  icon: string;
  description: string;
  basePrice: number;
  effect: StatDelta;
  /** v6 大号磁铁充能效率百分点（如 15），供快照拼装数值行 */
  empChargeEfficiencyPct?: number;
}

export interface UpgradeDef {
  stat: Exclude<StatKey, "goldDropPct">;
  name: string;
  icon: string;
  /** 白 / 蓝 / 紫 的最终数值，已取整 */
  values: readonly [number, number, number];
}

interface EnemyDefBase<Id extends EnemyId> {
  id: Id;
  name: string;
  radius: number;
  /** 杂兵会再乘波次血量系数，Boss 不乘 */
  hp: number;
  moveSpeed: number;
  contactDamage: number;
  xp: number;
  gold: number;
  /** 金币拆成几枚掉落，总额不变 */
  goldPieces: number;
}
export interface EnemyShotDef {
  damage: number;
  speed: number;
  radius: number;
  intervalSec: number;
  /** 一次发射的颗数与相邻夹角 */
  count: number;
  spreadDeg: number;
  /** 弹丸最远飞行距离；null = 没有射程，离开地图或离玩家超过 rules.enemyShotMaxDist 才消失 */
  maxTravel: number | null;
}
/** 离玩家超过 distance 时按 speed（px/s）靠近，回到 distance 以内恢复原速；v6 预留 speedPlayerMul 供大地图动态追击 */
export interface BossCatchUp {
  distance: number;
  speed: number;
  /** v7 追击：实际追击速度取 max(speed, playerMoveSpeed * speedPlayerMul) */
  speedPlayerMul?: number;
}
/** Gemini 黑心双子「常规 ↔ 成神暴走无敌 ↔ 歇菜虚弱易伤」三态配置（v3 新增，先设为可选待 data/ 录入） */
export interface GeminiPhaseCycleDef {
  /** 开场首轮 normal 时长（秒），设计案 4.0 */
  firstNormalSec: number;
  /** 后续循环 normal 时长（秒），设计案 3.0 */
  normalSec: number;
  /** normal 末尾聚能预警时长（秒），设计案 1.0 */
  chargeWarnSec: number;
  /** 成神暴走无敌时长（秒），设计案 6.0 */
  godSec: number;
  /** 成神期弹幕参数（双只在场时 7 颗 / 14° / 230 / 3.0s） */
  godShot: EnemyShotDef;
  /** 仅剩一只双子时成神期星弹颗数，设计案 5 */
  godSoloShotCount: number;
  /** 进入 god 后第几秒触发强制交叉换位（两只均在视野框内时），设计案 2.5 */
  godForcedSwapAtSec: number;
  /** 歇菜虚弱易伤时长（秒），设计案 5.5 */
  burnoutSec: number;
  /** 歇菜期受伤倍率，设计案 1.5 */
  burnoutDamageMul: number;
  /** 歇菜期移速倍率，设计案 0.35 */
  burnoutSpeedMul: number;
  /** 无敌期单只双子每秒最多发几次 enemy_immune 事件（防刷屏），设计案 3 */
  immuneNotifyPerSec: number;
}
/** v6 暴走女王 Grok 技能升级配置（半血二连冲、战斧重砸震荡波、飞斧三连弧弹） */
export interface GrokSkillsDef {
  /** 半血狂暴阈值（hp / maxHp <= 0.55） */
  enrageHpRatio: number;
  /** 狂暴期第 2 段折返冲锋重新瞄准时长（秒，0.65） */
  chainAimSec: number;
  /** 狂暴期两冲结束后的喘息时长（秒，0.9） */
  enrageRestSec: number;
  /** 狂暴期移速倍率（1.1） */
  enrageSpeedMul: number;
  /** 战斧重砸震荡波 */
  slam: {
    aimSec: number;
    radius: number;
    damage: number;
    shardCount: number;
    enrageShardCount: number;
    shardSpeed: number;
    shardRadius: number;
    shardDamage: number;
  };
  /** 狂暴期追击飞斧三连弧弹 */
  wave: {
    triggerChaseSec: number;
    count: number;
    spreadDeg: number;
    speed: number;
    radius: number;
    damage: number;
  };
}
/** v6 黑心双子 Gemini 技能升级配置（紫双子星环、成神星雷换位、陨星锁定点名） */
export interface GeminiSkillsDef {
  /** 1 号（紫）双子成神期旋转星环 */
  purpleGodRing: {
    intervalSec: number;
    count: number;
    rotateStepDeg: number;
    speed: number;
    radius: number;
    damage: number;
  };
  /** 成神期星雷连线换位 */
  tetherSwap: {
    warnSec: number;
    mineCount: number;
    mineFuseSec: number;
    mineRadius: number;
    shotSpeed: number;
    shotRadius: number;
    shotDamage: number;
  };
  /** 成神期陨星锁定点名 */
  meteor: {
    triggerAtGodSec: number;
    count: number;
    radius: number;
    warnSec: number;
    damage: number;
    leadSec: number;
  };
}
/** v6 合规总裁 GPT 技能升级配置（条款脉冲引爆、合规审查扫射、二阶段护卫召唤） */
export interface GptSkillsDef {
  wallPulse: {
    minWalls: number;
    chargeCountP1: number;
    chargeCountP2: number;
    chargeSec: number;
    shotsPerSide: number;
    shotSpeed: number;
    shotRadius: number;
    shotDamage: number;
  };
  auditBeam: {
    everyCyclesP1: number;
    everyCyclesP2: number;
    warnSec: number;
    sweepSec: number;
    sweepDeg: number;
    length: number;
    width: number;
    damage: number;
  };
  summon: {
    intervalSec: number;
    mobs: readonly MobId[];
  };
}
/** v5。直排用平行弹道，扇形用 shot.spreadDeg 表示相邻夹角。 */
export interface GptBossDef extends EnemyDefBase<"gpt_boss"> {
  catchUp: BossCatchUp;
  keepDistanceMin: number;
  keepDistanceMax: number;
  moveSec: number;
  restSec: number;
  retreatDistance: number;
  phase2HpRatio: number;
  phases: readonly [GptPhaseDef, GptPhaseDef];
  wall: GptWallDef;
  /** v6 新增：条款引爆、审查扫射与护卫召唤参数（过渡期可选） */
  skills?: GptSkillsDef;
}
export interface GptPhaseDef {
  shot: EnemyShotDef;
  aimSec: number;
  wallCount: number;
  wallCap: number;
}
export interface GptWallDef {
  length: number;
  radius: number;
  hp: number;
  durationSec: number;
  gold: number;
  shieldDistance: number;
  interceptDistance: number;
  edgeMargin: number;
  minSpacing: number;
  pushDistance: number;
  maxAttempts: number;
  nodeClearance: number;
}

export type EnemyDef =
  | GptBossDef
  | EnemyDefBase<"popup_bug">
  | (EnemyDefBase<"ad_turret"> & { shot: EnemyShotDef })
  | EnemyDefBase<"fat_slime">
  | (EnemyDefBase<"grok_elite"> & {
      chaseSec: number;
      aimSec: number;
      dashSec: number;
      dashSpeed: number;
      dashDamage: number;
      restSec: number;
      catchUp: BossCatchUp;
      /** v6 新增：半血二连冲、战斧重砸与飞斧参数（过渡期可选） */
      skills?: GrokSkillsDef;
    })
  | (EnemyDefBase<"gemini_twin"> & {
      /** intervalSec 为单只的间隔，两只错开半个周期 */
      shot: EnemyShotDef;
      keepDistanceMin: number;
      keepDistanceMax: number;
      swapIntervalSec: number;
      swapWarnSec: number;
      swapDashSec: number;
      catchUp: BossCatchUp;
      /** v3 新增：三态循环参数（先设为可选，玩法程序录入 data/ 后改为必填） */
      phaseCycle?: GeminiPhaseCycleDef;
      /** v6 新增：紫双子星环、星雷换位与陨星点名参数（过渡期可选） */
      skills?: GeminiSkillsDef;
    });
export type EnemyTable = { [K in EnemyId]: Extract<EnemyDef, { id: K }> };

export interface BossSpawnDef {
  enemyId: BossId;
  count: number;
  /** 实体出现时刻；预警提前 spawnWarningSec 开始 */
  atSec: number;
}
/** 单波数据节点占点配置（v3 新增，null 表示本波不刷，例如 Wave 1） */
export interface WaveDataNodeDef {
  /** 本波经过多少秒开始定位预告（普通波 8.0 / Boss 波 10.0） */
  warnAtSec: number;
  /** 占满喷出的基础金币总额（受 goldDropPct 影响，不受 mobGoldMul 压低） */
  baseGold: number;
}
export interface WaveDef {
  /** 从 1 开始 */
  wave: number;
  durationSec: number;
  mobHpMul: number;
  /** 本波杂兵金币系数，初值 1，供数值调整 */
  mobGoldMul: number;
  firstSpawnSec: number;
  spawnIntervalSec: number;
  spawnCountMin: number;
  spawnCountMax: number;
  /** 权重，和不必为 1 */
  mobWeights: Record<MobId, number>;
  boss: BossSpawnDef | null;
  /** Boss 全灭是否立即过波 */
  clearOnBossesDead: boolean;
  /** 本波结束后的升级品阶权重：白 / 蓝 / 紫 */
  upgradeTierWeights: readonly [number, number, number];
  /** 本波结束后的商店武器品阶权重：白 / 蓝 / 紫 / 红 */
  shopTierWeights: PerTier<number>;
  /** v3 新增：本波数据节点配置（先设为可选，null/省略表示不刷；玩法程序录入 data/ 后收敛） */
  dataNode?: WaveDataNodeDef | null;
}

/** 地图数据节点占点（KOTH）全局规则配置（v3 新增，先设为可选待 data/ 录入） */
export interface DataNodeRulesDef {
  /** 定位预告时长（秒），设计案 1.5 */
  warningSec: number;
  /** 激活存在时长（秒），设计案 22.0 */
  activeSec: number;
  /** 占点判定半径（px），设计案 115 */
  radius: number;
  /** 占满所需总时长（秒），设计案 5.0 */
  captureSec: number;
  /** 出圈进度冻结宽限时长（秒），设计案 1.0 */
  graceSec: number;
  /** 宽限结束后的衰减速率（占点速率的比例，设计案 0.25） */
  decayRate: number;
  /** 节点圆心安全区，v7 由 WALKABLE 四边内缩 arenaMap.nodeInset 推导 */
  safeZone: Rect;
  /** 刷点候选采样数，设计案 12 */
  spawnCandidates: number;
  /** 优选距玩家最近距离（px），设计案 320 */
  spawnDistMin: number;
  /** 优选距玩家最远距离（px），设计案 620 */
  spawnDistMax: number;
  /** 无候选落入区间时的目标理想距离（px），设计案 450 */
  spawnDistIdeal: number;
  /** 占满喷出金币枚数，设计案 8 */
  goldPieces: number;
  /** 占满喷出经验豆枚数，设计案 3 */
  xpPieces: number;
  /** 占满喷出经验总额占当前 xpNeed 比例，设计案 0.25 */
  xpRatioOfNeed: number;
  /** 占满即时回血占 maxHp 比例，设计案 0.20 */
  healRatioOfMaxHp: number;
  /** 占满后算力超频 Buff 时长（秒），设计案 6.0 */
  overclockSec: number;
  /** 算力超频伤害加成（百分点），设计案 25 */
  overclockDamagePct: number;
  /** 算力超频攻速加成（百分点），设计案 25 */
  overclockAttackSpeedPct: number;
}

/** v6 限时战斗掉落物类型（避开 Spec 6.0 危险红，独立于 xp/gold 豆） */
export type CombatDropKind = "drop_heal" | "drop_shield" | "drop_bomb";

/** v6 算力充能电磁脉冲（拾取机制 A）全局参数 */
export interface EmpRulesDef {
  /** 基础满能所需普通豆枚数（20） */
  chargeThreshold: number;
  /** 单个 big_magnet 提供的充能效率百分点（15） */
  magnetEfficiencyPct: number;
  /** big_magnet 充能效率最多叠加层数（4，即最高 +60%） */
  magnetMaxStacks: number;
  /** 满能需求下限（12） */
  minChargeThreshold: number;
  /** 脉冲释放后的内置冷却秒数（4.5s = 270 tick） */
  cooldownSec: number;
  /** 单波触发次数上限（6） */
  waveCap: number;
  /** 基础脉冲半径 px（180） */
  baseRadius: number;
  /** 拾取范围超过 100 部分的半径放大系数（0.4） */
  pickupRadiusScale: number;
  /** 拾取范围带来的最大额外脉冲半径 px（70，总上限 250） */
  maxRadiusBonus: number;
  /** 基础伤害系数：round(baseDamage * wave.mobHpMul) * (1 + damagePct / 100)（45） */
  baseDamage: number;
  /** 对 Boss 的伤害系数（0.55） */
  bossDamageMul: number;
  /** 对 GPT 免责墙的伤害系数（1.0） */
  wallDamageMul: number;
  /** 对普通杂兵的击退距离 px（55；Boss 免疫击退） */
  mobKnockback: number;
}

/** v6 限时战斗掉落物（拾取机制 D）全局参数 */
export interface CombatDropRulesDef {
  /** 按杂兵类型的掉落概率（0..1；Boss 击杀不滚此表） */
  mobChance: Record<MobId, number>;
  /** 全局掉落冷却秒数（3.5s = 210 tick） */
  globalCooldownSec: number;
  /** 场上同时存在上限（2） */
  maxAlive: number;
  /** 地面寿命秒数（7.0s = 420 tick） */
  ttlSec: number;
  /** 剩余不高于此秒数时加速闪烁提示（2.0s = 120 tick） */
  blinkSec: number;
  /** 常规血量三类权重（heal 40 / shield 30 / bomb 30） */
  weights: Record<CombatDropKind, number>;
  /** 血量比例低于此值时提高冷却液权重（0.5） */
  lowHpRatio: number;
  /** 残血时的冷却液百分比（55），剩余概率按盾和电容权重分配 */
  lowHpHealWeight: number;
  /** 冷却液保底回血量（12） */
  healMin: number;
  /** 冷却液按 maxHp 比例回血（0.15） */
  healRatioOfMaxHp: number;
  /** 满血拾取冷却液转赠算力充能点数（5；冷却外且未达本波上限生效） */
  healFullHpEmpCharge: number;
  /** 防火墙单层护盾时长秒数（6.0s = 360 tick） */
  shieldSec: number;
  /** 过载电容爆破半径 px（220） */
  bombRadius: number;
  /** 过载电容清除敌方普通弹丸半径 px（160） */
  bombClearBulletRadius: number;
  /** 过载电容基础伤害系数：round(bombBaseDamage * wave.mobHpMul) * (1 + damagePct / 100)（70） */
  bombBaseDamage: number;
  /** 过载电容对 Boss 伤害系数（0.5） */
  bombBossDamageMul: number;
  /** 过载电容对免责墙伤害系数（1.0） */
  bombWallDamageMul: number;
  /** 过载电容对杂兵的击退距离 px（70） */
  bombMobKnockback: number;
}

export interface RulesDef {
  mobMovement?: {
    flankEvery: number; flankOffset: number; flankClose: number; flankSec: number;
    turretStop: number; turretResume: number; turretBack: number; turretHold: number;
    leadSec: number; leadLimit: number; slamRange: number; slamRadius: number;
    aimSec: number; restSec: number; cooldownSec: number;
    softGap: number; softRatio: number; maxPush: number;
  };
  spawnWarningSec: number;
  spawnMinPlayerDist: number;
  spawnRetryCandidates: number;
  /** 敌人在视野框外时，开火倒计时最低停在这里（已低于它也退回来），进框后才继续 */
  enemyHoldFireSec: number;
  /** 敌弹离玩家超过这个距离就移除 */
  enemyShotMaxDist: number;
  /** 存活敌人（含 Boss）加预警的合计上限；只限制杂兵刷出，逐只判断 */
  maxAliveEnemies: number;
  sweepSec: number;
  critMultiplier: number;
  critChanceCap: number;
  minCooldownSec: number;
  slotFireStaggerSec: number;
  hitInvulnSec: number;
  hitKnockback: { distance: number; durationSec: number };
  dash: { durationSec: number; speedMul: number; cooldownSec: number };
  pointerStopDist: number;
  pickupFlySpeed: number;
  pickupCollectDist: number;
  turretPerSlot: number;
  turretGlobalCap: number;
  sellRatio: number;
  rerollBasePrice: number;
  rerollPriceStep: number;
  /** 从 level 升到 level+1 所需经验 = round(base + (lv-1)*linear + (lv-1)^power * powerMul) */
  xpCurve: { base: number; linear: number; power: number; powerMul: number };
  /** v3 新增：数据节点占点全局参数（先设为可选，玩法程序录入 data/ 后改为必填） */
  dataNode?: DataNodeRulesDef;
  /** v6 新增：拾取范围软上限 px（280） */
  pickupRadiusCap?: number;
  /** v6 新增：算力充能电磁脉冲全局参数（过渡期可选） */
  emp?: EmpRulesDef;
  /** v6 新增：3 种限时战斗掉落全局参数（过渡期可选） */
  combatDrops?: CombatDropRulesDef;
}
export interface HeroDef {
  id: "deepseek";
  name: string;
  hitRadius: number;
  baseMoveSpeed: number;
  baseStats: StatBlock;
  shopPriceMul: number;
  startingWeapons: readonly { weaponId: WeaponId; tier: Tier }[];
}
/** v7 中枢优先（含边界），其余按世界中线分翼，等号归东、南。 */
export type MapZoneId = "hub" | "nw" | "ne" | "sw" | "se";
export interface MapPoint { x: number; y: number }
export interface MapPoi extends MapPoint {
  /** 稳定唯一键，后续事件按键绑定；分区按坐标推导。 */
  id: string;
  name: string;
}
export interface ArenaMapDef {
  hub: Rect;
  pois: readonly MapPoi[];
  nodeInset: number;
  poiMinDist: number;
  poiMaxDist: number;
  spawnLead: number;
  recycleDistance: number;
  recycleTicks: number;
}
export interface GameContent {
  weaponCoordination?: WeaponCoordination;
  /** v7 玩法表提供；缺省兼容旧内容。 */
  arenaMap?: ArenaMapDef;
  /** v4 过渡期成对提供。缺表时正式入口关闭局外成长。 */
  metaUpgrades?: MetaUpgrades;
  shardRules?: ShardRules;
  hero: HeroDef;
  weapons: WeaponTable;
  items: Record<ItemId, ItemDef>;
  upgrades: readonly UpgradeDef[];
  enemies: EnemyTable;
  waves: readonly WaveDef[];
  rules: RulesDef;
}

// ───────────── 输入与操作 ─────────────

export interface InputFrame {
  moveX: number;
  moveY: number;
  pointer: { x: number; y: number } | null;
  dash: boolean;
}

/** v4 三个加成字段省略时分别视为空对象、0、0。 */
export interface RunConfig extends Partial<MetaBonuses> {
  /** uint32 */
  seed: number;
  /** 打到第几波结束；v5 完整版 8，v4 完整版 5，单波 1 */
  lastWave: number;
  /** 最后一波后是否仍进商店；完整版 false，灰盒版 true */
  shopAfterLastWave: boolean;
  /** 完整版 true，灰盒版 false */
  levelUpEnabled: boolean;
}

export type GameCommand =
  | { type: "start_run"; config: RunConfig }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "choose_upgrade"; index: CardIndex }
  | { type: "buy_card"; index: CardIndex }
  | { type: "reroll_shop" }
  | { type: "merge_weapons"; slotA: SlotIndex; slotB: SlotIndex }
  | { type: "merge_all" }
  | { type: "sell_weapon"; slot: SlotIndex }
  | { type: "leave_shop" };

export type RejectReason =
  | "wrong_phase"
  | "invalid_target"
  | "not_enough_gold"
  | "already_sold"
  | "slots_full"
  | "not_mergeable"
  | "max_tier"
  | "last_weapon";

export type CommandResult =
  | { ok: true; events: readonly GameEvent[] }
  | { ok: false; reason: RejectReason };

// ───────────── 运行状态（纯 JSON）─────────────

/** v8。局内唯一轮号；同轮的 shotIndex 从 0 开始。 */
export interface ShotRef {
  slot: SlotIndex;
  volleyId: number;
  shotIndex: number;
  turretId?: EntityId;
}
export interface WeaponMount extends MapPoint {
  slot: SlotIndex;
  weaponId: WeaponId;
  tier: Tier;
  recoilPx?: number;
}
export type VolleyShot = MapPoint & {
  /** 分叉从主靶处起；每条射线必填世界终点。弹丸填各自锁定目标，部署无靶。 */
  targetId?: EntityId | null;
  targetX?: number;
  targetY?: number;
  /** 相对主轴的名义角，弧线鱼的横移按其符号决定。 */
  nominalDeg?: number;
  shotIndex: number;
  /** 世界坐标下初速度，px/s。瞬时射线与部署为零。 */
  vx: number;
  vy: number;
} & (
  | { kind: "projectile"; projectileId: EntityId }
  | { kind: "ray" }
  | { kind: "deploy"; turretId: EntityId }
);
export interface WeaponVolley {
  /** 放置与炮台开火均填实际塔号。 */
  turretId?: EntityId;
  volleyId: number;
  tick: number;
  slot: SlotIndex;
  weaponId: WeaponId;
  tier: Tier;
  targetId: EntityId | null;
  shots: readonly VolleyShot[];
}
export interface WeaponInstance {
  /** v8 跨帧分散索敌与无靶恢复。 */
  lastTargetId?: EntityId;
  lastFiredTick?: number;
  weaponId: WeaponId;
  tier: Tier;
  cooldownTicks: number;
}
export type WeaponSlots = [
  WeaponInstance | null,
  WeaponInstance | null,
  WeaponInstance | null,
  WeaponInstance | null,
  WeaponInstance | null,
  WeaponInstance | null,
];

interface BodyState {
  id: EntityId;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  radius: number;
}
export interface PlayerState extends BodyState {
  hp: number;
  /** 基础值加全部加成（不含临时超频 Buff）；critChance 未封顶 */
  stats: StatBlock;
  facingX: number;
  facingY: number;
  moving: boolean;
  invulnTicks: number;
  knockbackTicks: number;
  knockbackDirX: number;
  knockbackDirY: number;
  dashTicks: number;
  dashDirX: number;
  dashDirY: number;
  dashCooldownTicks: number;
  /** v3 新增：算力超频 Buff 剩余 tick（0 = 未生效；占满数据节点后获得 360 tick，波末清空） */
  overclockTicks?: number;
  /** v3 新增：算力超频 Buff 总 tick（未生效时为 0） */
  overclockTotal?: number;
  /** v6 新增：算力充能当前点数（0..empMax；仅 playing 拾取普通豆 +1，波末与开波清零） */
  empCharge?: number;
  /** v6 新增：当前满能所需点数（20..12，受大号磁铁充能效率影响） */
  empMax?: number;
  /** v6 新增：电磁脉冲内置冷却剩余 tick（4.5s = 270） */
  empCooldownTicks?: number;
  empCooldownTotal?: number;
  /** v6 新增：本波已触发电磁脉冲次数（0..empWaveCap） */
  empWaveTriggers?: number;
  /** v6 新增：单波触发上限（6） */
  empWaveCap?: number;
  /** v6 新增：当前有效电磁脉冲半径 px（180..250） */
  empRadius?: number;
  /** v6 新增：防火墙单层抵伤护盾剩余 tick（6.0s = 360；>0 表示有 1 层护盾） */
  shieldTicks?: number;
  shieldTotal?: number;
}
/** aim = 站住瞄准（Grok 红线/重砸、双子换位/陨星、GPT 筑墙/扫射）；dash = 冲锋或换位突进；rest = 后撤或喘息 */
export type EnemyAction = "move" | "aim" | "dash" | "rest";
/** Gemini 双子三态（与 move/aim/dash 正交）：normal 常规 / god 成神暴走无敌 / burnout 歇菜虚弱易伤 */
export type BossPhase = "normal" | "god" | "burnout";
export type GptPhase = 1 | 2;
export type WallFormation = "shield" | "intercept" | "v_clamp";
/** v6 Boss 技能语义标识（用于动作姿态、UI 提示与音效区分，不破坏现有 EnemyAction） */
export type BossSkillId =
  | "grok_dash"
  | "grok_dash2"
  | "grok_slam"
  | "grok_wave"
  | "twin_swap"
  | "twin_meteor"
  | "gpt_wall"
  | "gpt_wall_pulse"
  | "gpt_audit_beam"
  | "gpt_summon";
export interface EnemyState extends BodyState {
  /** v7 仅已落地非 Boss 的连续远离时间，缺省为 0。 */
  farTicks?: number;
  flank?: { x: number; y: number; ticks: number };
  turretMode?: "chase" | "hold" | "back";
  slam?: { radius: number; aimTicks: number };
  slamCooldown?: number;
  gptPhase?: GptPhase;
  wallFormation?: WallFormation;
  /** v6 Grok 半血狂暴标志（hp / maxHp <= 0.55 后永久为 true） */
  grokEnraged?: boolean;
  /** v6 Boss 当前正在执行的技能语义标识（常态移动为 null 或省略） */
  bossSkill?: BossSkillId | null;
  /** v6 Grok 连续冲锋剩余段数（狂暴第 1 冲前为 1，第 2 冲前为 0） */
  dashChainLeft?: number;
  /** v6 Grok 本场已完成的冲锋轮数（用于隔次触发战斧重砸） */
  dashCount?: number;
  /** v6 Grok 狂暴期追击计时 tick（满 1.6s 触发飞斧三连弧弹） */
  waveShotTicks?: number;
  /** v6 Gemini 1 号紫双子成神期旋转星环步进序号（每轮 +30°） */
  ringRotationStep?: number;
  /** v6 Gemini 本轮成神期是否已触发 t=4.0s 陨星点名 */
  meteorTriggered?: boolean;
  /** v6 GPT 已完成的筑墙周期计数（用于 P1 每 2 轮 / P2 每轮触发审查扫射） */
  wallCycleCount?: number;
  /** v6 GPT 二阶段护卫召唤冷却剩余 tick（14s = 840） */
  summonCooldownTicks?: number;
  enemyId: EnemyId;
  hp: number;
  maxHp: number;
  /** 同一场 Boss 里第几只实际出场，从 0 开始；双子靠它区分配色和血条，杂兵恒为 0 */
  bossIndex: number;
  action: EnemyAction;
  /** 当前动作还剩几 tick；没有时限的 move（杂兵、双子）为 0 */
  actionTicks: number;
  /** 距下次开火的 tick，不开火的敌人为 0；双子换位期间与 burnout 期间停住不减 */
  shotCooldownTicks: number;
  /** 冲锋方向，aim 时已锁定，dash 时沿用；其他动作为 0 */
  dirX: number;
  dirY: number;
  /** 冲锋速度 px/s，aim 时已确定，dash 时沿用，其他动作为 0；双子换位按距离算出 */
  dashSpeed: number;
  /** 距下次换位预警的 tick，两只同步；只在两只都在场时减少，换位期间照减。仅双子使用，其他为 0 */
  swapCooldownTicks: number;
  /** v3 新增：Boss 三态（Gemini 双子使用；其余敌人恒为 "normal" 或省略） */
  bossPhase?: BossPhase;
  /** v3 新增：当前三态剩余 tick（两只双子同步计时，不受视野框离框影响） */
  bossPhaseTicks?: number;
  /** v3 新增：当前三态总 tick */
  bossPhaseTotal?: number;
  /** v3 新增：当前是否无敌（god 期为 true） */
  invulnerable?: boolean;
  /** v3 新增：当前受伤倍率（normal = 1，god = 0，burnout = 1.5） */
  damageTakenMul?: number;
  /** v3 新增：normal 期最后 1.0s 聚能预警标志，供画面/音效提前蓄力提示 */
  phaseCharging?: boolean;
  /** v3 新增：单只无敌免疫事件限频冷却 tick（发一次 enemy_immune 重置为 round(60 / immuneNotifyPerSec)） */
  immuneNotifyCooldownTicks?: number;
}
export type ProjectileKind = "whale" | "boomerang" | "turret_shot" | "enemy_orb" | "enemy_star";
export interface ProjectileState extends BodyState {
  /** 首次碰撞即撤销。 */
  estimate?: { targetId: EntityId; damage: number; expiresTick: number };
  curve?: { x: number; y: number; nominalDeg: number; amplitude: number; totalTicks: number };
  shot?: ShotRef;
  /** GPT 甩锅弹沿用 enemy_orb，按来源区分伤害归属和表现。 */
  sourceEnemy?: EnemyId;
  kind: ProjectileKind;
  faction: "player" | "enemy";
  vx: number;
  vy: number;
  damage: number;
  crit: boolean;
  tier: Tier | null;
  sourceWeapon: WeaponId | null;
  /** 还能飞几 tick；回旋大肥鱼为当前航段的剩余，折返时重设 */
  ticksLeft: number;
  /** null = 不限 */
  hitsLeft: number | null;
  /** 当前航段已命中的敌人，防止重复伤害 */
  hitIds: EntityId[];
  returning: boolean;
}
export interface TurretState extends BodyState {
  barrelIndex?: number;
  slot: SlotIndex;
  tier: Tier;
  ticksLeft: number;
  cooldownTicks: number;
  /** 炮口朝向，单位向量；没开过火时为 (1, 0) */
  aimX: number;
  aimY: number;
}
/** 掉落按圆心判定，radius 恒为 0；画多大由 render 自定，不要用 radius */
export interface PickupState extends BodyState {
  kind: "xp" | "gold";
  value: number;
  attracted: boolean;
}
/** v6 限时战斗掉落物（冷却液 / 防火墙 / 过载电容）；独立于普通豆，不参与 200 合并与波末强吸，供第 5 批小地图直读 */
export interface CombatDropState extends BodyState {
  kind: CombatDropKind;
  attracted: boolean;
  /** 剩余存在 tick（7.0s = 420；<= 120 加速闪烁） */
  ticksLeft: number;
  ticksTotal: number;
}
export interface SpawnMarkerState {
  /** v6 GPT 护卫预警归属，便于 HUD 区分常规刷怪和召唤。 */
  summonerId?: EntityId;
  id: EntityId;
  enemyId: EnemyId;
  x: number;
  y: number;
  ticksLeft: number;
  ticksTotal: number;
}
export type ObstacleBreakReason = "destroyed" | "expired" | "replaced" | "boss_dead" | "wave_sweep" | "detonated";
export interface ObstacleState {
  id: EntityId;
  ownerId: EntityId;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  radius: number;
  hp: number;
  maxHp: number;
  ticksLeft: number;
  ticksTotal: number;
  /** v6 条款脉冲引爆充能剩余 tick（>0 时亮红边蓄力，归零沿两侧法线喷弹并以 detonated 自毁） */
  detonateTicks?: number;
  detonateTotal?: number;
}
/**
 * 冲锋、筑墙、圆形落点及激光扫射预警。
 * - capsule（缺省）：线段 (x1,y1)->(x2,y2) 宽 width、两端半圆；gpt_wall 两端为端帽圆心。
 * - circle（grok_slam / twin_meteor）：x1===x2、y1===y2 为圆心，半径恒为 width / 2。
 * - gpt_audit_beam：起始扫描射线 (x1,y1)->(x2,y2)，sweepAngleRad 为带符号扫过弧度（±70°）。
 */
export interface TelegraphState {
  id: EntityId;
  ownerId: EntityId;
  kind: "grok_dash" | "gemini_swap" | "gpt_wall" | "grok_slam" | "twin_meteor" | "gpt_audit_beam";
  shape?: "capsule" | "circle";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  /** 仅 gpt_audit_beam 使用：带符号扫过扇区弧度 */
  sweepAngleRad?: number;
  ticksLeft: number;
  ticksTotal: number;
}
/** v6 Gemini 成神期星雷连线换位留下的星雷；ticksLeft 归零后沿 ±(normalX, normalY) 各射 1 颗星弹 */
export interface StarMineState {
  id: EntityId;
  ownerId: EntityId;
  x: number;
  y: number;
  normalX: number;
  normalY: number;
  radius: number;
  ticksLeft: number;
  ticksTotal: number;
}
/** v6 Boss 持续扫射光束（如 GPT 合规审查扫射）；状态驱动，漏事件不残留 */
export interface BeamState {
  id: EntityId;
  ownerId: EntityId;
  enemyId: BossId;
  kind: "gpt_audit_beam";
  x: number;
  y: number;
  angle: number;
  startAngle: number;
  endAngle: number;
  length: number;
  width: number;
  damage: number;
  ticksLeft: number;
  ticksTotal: number;
}
/** 地图数据节点占点（KOTH）运行时状态（v3 新增）。占满或超时后 GameState.dataNode 置为 null 并由事件通知。 */
export type DataNodePhase = "warning" | "active";
export interface DataNodeState {
  id: EntityId;
  x: number;
  y: number;
  radius: number;
  /** warning = 1.5s 定位预告；active = 22s 可占领期 */
  state: DataNodePhase;
  /** 占点进度 0..1 */
  progress: number;
  /** 已累计占点 tick（0..progressTotal，衰减时按 decayRate 递减） */
  progressTicks: number;
  /** 占满所需总 tick（5.0s = 300） */
  progressTotal: number;
  /** 玩家圆心此刻是否在占点圈内 */
  playerInside: boolean;
  /** 出圈宽限剩余 tick（1.0s = 60；在圈内时重置为 graceTotal） */
  graceTicks: number;
  graceTotal: number;
  /** 此刻是否处于出圈衰减（!playerInside && graceTicks === 0 && progressTicks > 0） */
  decaying: boolean;
  /** 当前阶段剩余 tick（warning 期为距激活剩余；active 期为距超时消失剩余） */
  ttlTicks: number;
  /** 当前阶段总 tick */
  ttlTotal: number;
}
export type WaveClearReason = "timeout" | "bosses_dead";
export interface WaveRuntime {
  wave: number;
  ticksLeft: number;
  ticksTotal: number;
  nextSpawnTicks: number;
  bossesExpected: number;
  bossesSpawned: number;
  /** 本波怎么过的；进入 wave_sweep 时写入，开新波时清为 null */
  clearReason: WaveClearReason | null;
  sweepTicksLeft: number;
  /** v6 限时战斗掉落全局冷却剩余 tick（3.5s = 210） */
  combatDropCooldownTicks?: number;
}
export type ShopCardState =
  | { kind: "weapon"; weaponId: WeaponId; tier: Tier; sold: boolean }
  | { kind: "item"; itemId: ItemId; sold: boolean };
export interface ShopRuntime {
  cards: [ShopCardState, ShopCardState, ShopCardState];
  rerollCount: number;
}
export interface UpgradeOption {
  stat: UpgradeDef["stat"];
  tier: UpgradeTier;
  value: number;
}
export interface RunStats {
  wallsDestroyed?: number;
  ticksPlayed: number;
  kills: number;
  killsByEnemy: Record<EnemyId, number>;
  spawnedByEnemy: Record<EnemyId, number>;
  goldCollected: number;
  goldSpent: number;
  damageByWeapon: Record<WeaponId, number>;
  damageTaken: number;
  dashCount: number;
  /** 打出致命一击的敌人，死于弹丸时是发射者；只在 gameover 时非空 */
  killedBy: EnemyId | null;
  /** v3 新增：本局成功占领的数据节点次数 */
  nodesCaptured?: number;
  /** v6 新增：本局触发算力充能电磁脉冲次数 */
  empTriggered?: number;
  /** v6 新增：本局拾取限时战斗道具次数 */
  combatDropsCollected?: number;
}
export interface RngState {
  spawn: number;
  combat: number;
  levelup: number;
  shop: number;
}
export interface GameState {
  /** v8 已装备槽的世界挂点，发射瞬间各弹原点以 volley.shots 为准。 */
  weaponMounts?: WeaponMount[];
  nextVolleyId?: number;
  /** 每次 start_run 加一；title 时为 0 */
  runId: number;
  /** null 只出现在尚未开局时 */
  config: RunConfig | null;
  /** 本局累计 tick */
  tick: number;
  phase: GamePhase;
  rng: RngState;
  nextEntityId: EntityId;
  player: PlayerState;
  weapons: WeaponSlots;
  items: Record<ItemId, number>;
  gold: number;
  /** 未发出的金币零头，整数，单位 1/10000 金币 */
  goldCarry: number;
  level: number;
  xp: number;
  xpNeed: number;
  pendingLevelUps: number;
  wave: WaveRuntime;
  enemies: EnemyState[];
  projectiles: ProjectileState[];
  turrets: TurretState[];
  pickups: PickupState[];
  spawnMarkers: SpawnMarkerState[];
  telegraphs: TelegraphState[];
  /** v5 引擎始终提供，五波兼容期缺省按空数组。 */
  obstacles?: ObstacleState[];
  /** v6 限时战斗掉落物（最多 2 个），过渡期缺省按空数组 */
  combatDrops?: CombatDropState[];
  /** v6 Gemini 成神换位星雷，过渡期缺省按空数组 */
  starMines?: StarMineState[];
  /** v6 Boss 持续扫射光束（如 GPT 合规审查扫射），过渡期缺省按空数组 */
  beams?: BeamState[];
  /** v3 新增：当前活跃或预告中的数据节点（每波最多 1 个；未刷出、已占满或超时消失为 null） */
  dataNode?: DataNodeState | null;
  upgradeOptions: [UpgradeOption, UpgradeOption, UpgradeOption] | null;
  shop: ShopRuntime | null;
  stats: RunStats;
}

// ───────────── 事件（只用于表现）─────────────

export type GameEvent =
  | {
      type: "emp_triggered";
      x: number;
      y: number;
      radius: number;
      damage: number;
      hitCount: number;
      waveTriggers: number;
      waveCap: number;
    }
  | {
      type: "combat_drop_spawned";
      id: EntityId;
      kind: CombatDropKind;
      x: number;
      y: number;
      ttlSec: number;
    }
  | {
      type: "combat_drop_collected";
      id: EntityId;
      kind: "drop_heal" | "drop_shield";
      x: number;
      y: number;
      /** 冷却液实际回血（满血为 0） */
      heal?: number;
      /** 冷却液满血转赠的算力充能点数 */
      empChargeGained?: number;
      /** 防火墙获得的护盾时长（秒） */
      shieldSec?: number;
    }
  | {
      type: "combat_drop_collected";
      id: EntityId;
      kind: "drop_bomb";
      x: number;
      y: number;
      /** 过载电容爆破半径、基础伤害、清除敌弹数与命中敌人数 */
      bombRadius: number;
      bombDamage: number;
      clearedBullets: number;
      hitCount: number;
    }
  | {
      type: "combat_drop_expired";
      id: EntityId;
      kind: CombatDropKind;
      x: number;
      y: number;
      reason: "timeout" | "wave_sweep";
    }
  | { type: "shield_blocked"; blockedDamage: number; x: number; y: number }
  | { type: "grok_enraged"; id: EntityId; x: number; y: number }
  | {
      type: "boss_skill_warned";
      enemyId: BossId;
      ownerId: EntityId;
      skill: BossSkillId;
      x: number;
      y: number;
      ticksTotal: number;
      radius?: number;
      telegraphIds?: readonly EntityId[];
    }
  | {
      type: "boss_skill_triggered";
      enemyId: BossId;
      ownerId: EntityId;
      skill: BossSkillId;
      x: number;
      y: number;
      radius?: number;
      count?: number;
    }
  | { type: "star_mine_detonated"; id: EntityId; ownerId: EntityId; x: number; y: number }
  | { type: "obstacle_charge_started"; id: EntityId; ownerId: EntityId; x: number; y: number; ticksTotal: number }
  | { type: "gpt_phase_changed"; id: EntityId; from: 1; to: 2; x: number; y: number }
  | { type: "gpt_wall_warned"; ownerId: EntityId; formation: WallFormation; ticksTotal: number; telegraphIds: readonly EntityId[] }
  | { type: "obstacle_spawned"; obstacle: DeepReadonly<ObstacleState>; telegraphId: EntityId }
  | { type: "obstacle_hit"; shot?: ShotRef; id: EntityId; x: number; y: number; damage: number; hp: number; maxHp: number; weaponId: WeaponId }
  | { type: "obstacle_broken"; id: EntityId; x: number; y: number; reason: ObstacleBreakReason }
  | { type: "obstacle_crossed"; id: EntityId; x: number; y: number }
  | { type: "run_started"; runId: number }
  | { type: "phase_changed"; from: GamePhase; to: GamePhase }
  | { type: "wave_started"; wave: number }
  | { type: "wave_cleared"; wave: number; reason: WaveClearReason }
  | { type: "spawn_warned"; markerId: EntityId; enemyId: EnemyId; x: number; y: number }
  | { type: "spawn_relocated"; markerId: EntityId; x: number; y: number }
  | { type: "enemy_spawned"; id: EntityId; enemyId: EnemyId; x: number; y: number }
  | {
      type: "weapon_fired";
      volley?: WeaponVolley;
      weaponId: WeaponId;
      tier: Tier;
      slot: SlotIndex;
      x: number;
      y: number;
      /** 射线终点或瞄准点；放置炮台时等于 x / y */
      targetX: number;
      targetY: number;
    }
  | { type: "turret_fired"; volley?: WeaponVolley; turretId: EntityId; x: number; y: number }
  | {
      type: "enemy_hit"; shot?: ShotRef;
      id: EntityId;
      enemyId: EnemyId;
      x: number;
      y: number;
      damage: number;
      crit: boolean;
      weaponId: WeaponId;
      /** 造成这次伤害的武器品阶，发射时锁定；炮台弹取炮台放下时的品阶 */
      tier: Tier;
      /** v3 新增：是否命中处于易伤态（damageTakenMul > 1，如双子 burnout）的目标 */
      vulnerable?: boolean;
    }
  | {
      type: "enemy_immune"; shot?: ShotRef;
      id: EntityId;
      enemyId: EnemyId;
      x: number;
      y: number;
      weaponId: WeaponId;
    }
  | {
      type: "boss_phase_changed";
      enemyId: BossId;
      from: BossPhase;
      to: BossPhase;
      durationSec: number;
      damageTakenMul: number;
    }
  | {
      type: "node_warned";
      nodeId: EntityId;
      x: number;
      y: number;
      radius: number;
      warningSec: number;
    }
  | {
      type: "node_spawned";
      nodeId: EntityId;
      x: number;
      y: number;
      radius: number;
      activeSec: number;
    }
  | {
      type: "node_progress";
      nodeId: EntityId;
      x: number;
      y: number;
      /** 当前占点进度 0..1 */
      progress: number;
      /** 刚向上跨过的进度里程碑（25 / 50 / 75） */
      milestone: 25 | 50 | 75;
    }
  | {
      type: "node_left";
      nodeId: EntityId;
      x: number;
      y: number;
      /** 离开圈内瞬间的占点进度 0..1 */
      progress: number;
    }
  | {
      type: "node_captured";
      nodeId: EntityId;
      x: number;
      y: number;
      radius: number;
      /** 喷出的金币总额 */
      gold: number;
      /** 喷出的经验总额 */
      xp: number;
      /** 实际回复的血量（已按 maxHp 截断，满血时为 0） */
      heal: number;
      /** 获得的算力超频时长（秒） */
      overclockSec: number;
    }
  | {
      type: "node_expired";
      nodeId: EntityId;
      x: number;
      y: number;
    }
  | { type: "enemy_killed"; id: EntityId; enemyId: EnemyId; x: number; y: number }
  | { type: "explosion"; shot?: ShotRef; x: number; y: number; radius: number }
  | { type: "enemy_fired"; id: EntityId; enemyId: EnemyId; x: number; y: number }
  | { type: "dash_warned"; telegraphId: EntityId; ownerId: EntityId; enemyId: BossId }
  | { type: "boss_dashed"; id: EntityId; enemyId: BossId }
  | { type: "player_dashed"; x: number; y: number; dirX: number; dirY: number }
  | { type: "player_hit"; damage: number; hp: number; x: number; y: number }
  | { type: "player_died"; x: number; y: number }
  | { type: "pickup_collected"; kind: "xp" | "gold"; value: number; x: number; y: number }
  | { type: "level_gained"; level: number }
  | { type: "upgrade_chosen"; option: UpgradeOption }
  | { type: "card_bought"; index: CardIndex; price: number; slot: SlotIndex | null }
  | { type: "weapon_merged"; weaponId: WeaponId; tier: Tier; slot: SlotIndex; fromSlot: SlotIndex | null }
  | { type: "weapon_sold"; weaponId: WeaponId; tier: Tier; slot: SlotIndex; price: number }
  | { type: "shop_rerolled"; price: number };

// ───────────── UI 快照（不可变）─────────────

/** HUD 中的算力充能电磁脉冲摘要（v6 新增） */
export interface HudEmpView {
  charge: number;
  max: number;
  /** 0..1 */
  ratio: number;
  /** 内置冷却剩余秒数（保留 1 位小数，0 = 未在冷却） */
  cooldownSecondsLeft: number;
  cooldownDurationSec: number;
  waveTriggers: number;
  waveCap: number;
  /** 达到单波触发上限时为 true（UI 显示「本波已满载」） */
  capped: boolean;
  /** 当前有效脉冲半径 px（180..250） */
  radius: number;
}
/** HUD 中的数据节点占点摘要（v3 新增） */
export interface HudDataNodeView {
  id: EntityId;
  state: DataNodePhase;
  /** 占点进度 0..1 */
  progress: number;
  playerInside: boolean;
  decaying: boolean;
  /** 向上取整的当前阶段剩余秒数（warning 为距激活，active 为距超时消失） */
  secondsLeft: number;
}
/** v7 小地图，坐标均为世界像素。不得引用可变实体或下发整张内容表。 */
export interface MinimapView {
  width: number;
  height: number;
  hub: Rect;
  zone: MapZoneId;
  player: MapPoint;
  bosses: (MapPoint & { id: EntityId; enemyId: BossId; bossIndex: number })[];
  node: (MapPoint & { id: EntityId; state: DataNodePhase }) | null;
  drops: (MapPoint & { id: EntityId; kind: CombatDropKind })[];
}
export interface HudView {
  /** v7 旧快照缺失时隐藏。 */
  minimap?: MinimapView;
  hp: number;
  maxHp: number;
  level: number;
  xp: number;
  xpNeed: number;
  gold: number;
  wave: number;
  lastWave: number;
  /** 向上取整的剩余秒数 */
  secondsLeft: number;
  /** 0 = 可用，1 = 刚用完 */
  dashCooldownRatio: number;
  /** v3 新增：当前预告或激活中的数据节点摘要；无节点为 null */
  dataNode?: HudDataNodeView | null;
  /** v3 新增：本局已成功占领的数据节点次数（供 UI 区分占满与超时消失） */
  nodesCaptured?: number;
  /** v3 新增：主角算力超频 Buff 剩余秒数（保留 1 位小数，0 表示未生效） */
  overclockSecondsLeft?: number;
  /** v3 新增：主角算力超频 Buff 总时长（秒，未生效为 0） */
  overclockDurationSec?: number;
  /** v5 当前实体墙数量，预警不计。 */
  obstacleCount?: number;
  /** v6 算力充能电磁脉冲槽摘要 */
  emp?: HudEmpView;
  /** v6 防火墙单层护盾剩余秒数（保留 1 位小数，0 表示无护盾） */
  shieldSecondsLeft?: number;
  /** v6 防火墙护盾总时长（秒，无护盾为 0） */
  shieldDurationSec?: number;
  /** v6 当前场上限时战斗掉落数量 */
  combatDropCount?: number;
  /** 存活的 Boss，按 bossIndex 升序；index 就是 bossIndex，和画面上的配色对应 */
  bosses: readonly {
    id: EntityId;
    enemyId: BossId;
    gptPhase?: GptPhase;
    /** v6 Grok 半血狂暴状态 */
    grokEnraged?: boolean;
    /** v6 Boss 当前正在执行的技能语义标识（用于血条/顶部轻量提示） */
    activeSkill?: BossSkillId | null;
    index: number;
    name: string;
    hp: number;
    maxHp: number;
    /** v3 新增：Boss 三态（Gemini 双子使用；其余 Boss 为 "normal" 或省略） */
    bossPhase?: BossPhase;
    /** v3 新增：当前形态剩余秒数（保留 1 位小数，非三态 Boss 为 0） */
    bossPhaseSecondsLeft?: number;
    /** v3 新增：当前是否处于无敌态（god 期为 true） */
    invulnerable?: boolean;
    /** v3 新增：当前受伤倍率（normal = 1，god = 0，burnout = 1.5） */
    damageTakenMul?: number;
  }[];
}
export interface StatsView {
  maxHp: number;
  damagePct: number;
  attackSpeedPct: number;
  /** 已封顶 */
  critChance: number;
  /** 实际 px/s，已取整 */
  moveSpeed: number;
  pickupRadius: number;
  /** v6 当前磁铁总充能效率加成（百分点，0..60），缺省隐藏。 */
  empChargeEfficiencyPct?: number;
}
export interface SlotView {
  form?: WeaponFormView;
  /** 满阶、道具或旧快照无此字段。 */
  nextForm?: WeaponFormView;
  slot: SlotIndex;
  weaponId: WeaponId;
  name: string;
  icon: string;
  tier: Tier;
  sellPrice: number;
  /** null = 可以卖 */
  sellBlock: RejectReason | null;
  /** 可与之合并的其他槽 */
  mergeWith: readonly SlotIndex[];
}
/** 商店卡上的一行数值，两项都是可直接显示的文字，如 { label: "冷却", value: "0.78s" } */
export interface StatLineView {
  label: string;
  value: string;
}
export interface CardView {
  form?: WeaponFormView;
  /** 满阶、道具或旧快照无此字段。 */
  nextForm?: WeaponFormView;
  index: CardIndex;
  kind: "weapon" | "item";
  id: WeaponId | ItemId;
  name: string;
  icon: string;
  description: string;
  /** 道具为 null */
  tier: Tier | null;
  /** 该品阶的原始数值，不计玩家加成；至少一行，按显示顺序排列 */
  statLines: readonly StatLineView[];
  /** 已打折的实付价 */
  price: number;
  sold: boolean;
  /** null = 可以买 */
  buyBlock: RejectReason | null;
  /** 满槽直购升阶时的目标槽，否则为 null */
  mergeIntoSlot: SlotIndex | null;
}
export interface ShopView {
  cards: readonly [CardView, CardView, CardView];
  rerollPrice: number;
  rerollBlock: RejectReason | null;
  canMergeAll: boolean;
  /** 离开后是否直接结算 */
  isFinalShop: boolean;
}
export interface UpgradeView {
  /** 含当前这次在内的剩余次数 */
  remaining: number;
  options: readonly {
    index: CardIndex;
    name: string;
    icon: string;
    stat: UpgradeDef["stat"];
    tier: UpgradeTier;
    value: number;
    /** 可直接显示的加成文字，如 "+15%"、"+30" */
    valueText: string;
  }[];
}
export interface ResultView {
  /** v5 结算统计，五波缺省为 0。 */
  gptKills?: number;
  wallsDestroyed?: number;
  /** v4 成对提供。旧引擎缺失时 app 不入账。 */
  shardsEarned?: number;
  shardBreakdown?: ShardBreakdown;
  outcome: "victory" | "gameover";
  waveReached: number;
  /** 战斗秒数，向下取整 */
  secondsPlayed: number;
  kills: number;
  goldCollected: number;
  level: number;
  dashCount: number;
  topWeapon: { weaponId: WeaponId; name: string; damage: number } | null;
  /** 仅 gameover 非空：被谁击倒 */
  killedBy: { enemyId: EnemyId; name: string } | null;
  /** 仅 victory 非空：关底击杀或撑满时间 */
  clearReason: WaveClearReason | null;
}
export interface UiSnapshot {
  runId: number;
  phase: GamePhase;
  hud: HudView;
  stats: StatsView;
  slots: readonly (SlotView | null)[];
  /** 仅 levelup 阶段非空 */
  upgrade: UpgradeView | null;
  /** 仅 shop 阶段非空 */
  shop: ShopView | null;
  /** 仅 victory / gameover 阶段非空 */
  result: ResultView | null;
}

// ───────────── 引擎 ─────────────

/** 映射类型对数组和元组同样生效，元组长度会保留 */
export type DeepReadonly<T> = T extends object
  ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
  : T;

export interface GameEngine {
  /** 恰好推进 1/60 秒；非 playing / wave_sweep 阶段为空操作 */
  step(input: InputFrame): readonly GameEvent[];
  dispatch(command: GameCommand): CommandResult;
  /** 活引用，不得跨 tick 保存 */
  getState(): DeepReadonly<GameState>;
  /** 可见内容不变时返回同一引用 */
  getUiSnapshot(): DeepReadonly<UiSnapshot>;
}

/** engine/index.ts 必须导出名为 createEngine 的此类型函数 */
export type CreateEngine = (content: GameContent) => GameEngine;

// ───────────── 表现层入口（由 app 连接）─────────────

export interface RenderFrame {
  state: DeepReadonly<GameState>;
  /** 自上一帧以来的全部事件，按发生顺序 */
  events: readonly GameEvent[];
  /** prev 与当前位置之间的插值系数，0..1 */
  alpha: number;
  /** 距上一帧的真实毫秒数，只用于粒子等纯表现动画 */
  deltaMs: number;
}
export interface StageRenderer {
  /** 创建画布放进 host，并自行把 VIEW_WIDTH × VIEW_HEIGHT 等比适配到 host；完成前不会调用 render */
  mount(host: HTMLElement): Promise<void>;
  render(frame: RenderFrame): void;
  /**
   * 视口坐标（clientX / clientY）转地图坐标，要加上当前镜头位置；落在镜头画面外（黑边）返回 null。
   * 镜头取最近一次 render 用的位置，不含震屏。app 每个 step 都会用同一个屏幕位置重新调用，
   * 所以指针不动、镜头在走时，返回值必须跟着变。
   */
  toArena(clientX: number, clientY: number): { x: number; y: number } | null;
  destroy(): void;
}
/** render/index.ts 必须导出名为 createRenderer 的此类型函数 */
export type CreateRenderer = (arenaMap?: ArenaMapDef) => StageRenderer;

export type UiCue = "click" | "denied" | "meta_buy" | "meta_refund" | "shards_earned";
export interface SoundPlayer {
  /** 在用户手势里调用，可重复调用 */
  unlock(): void;
  setMuted(muted: boolean): void;
  handle(events: readonly GameEvent[]): void;
  playCue(cue: UiCue): void;
  destroy(): void;
}
/** audio/index.ts 必须导出名为 createSoundPlayer 的此类型函数 */
export type CreateSoundPlayer = () => SoundPlayer;

/** 重开后保留的设置，由 app 保存 */
export interface AppSettings {
  muted: boolean;
  followPointer: boolean;
}
export interface UiActions {
  /** v4 在标题或结算页调用，等待操作完成再显示结果。清档需 UI 二次确认，成功音由 app 触发。 */
  buyMetaUpgrade?(id: MetaUpgradeId): Promise<boolean>;
  refundMeta?(): Promise<boolean>;
  clearMeta?(confirmed: boolean): Promise<boolean>;
  /** 开始或重开；种子和 RunConfig 由 app 决定。战斗中重开须先 pause */
  startRun(): void;
  dispatch(command: Exclude<GameCommand, { type: "start_run" }>): CommandResult;
  setMuted(muted: boolean): void;
  setFollowPointer(follow: boolean): void;
  cue(cue: UiCue): void;
}
/** ui/index.ts 必须导出名为 GameUi、接收此属性的 React 组件 */
export interface GameUiProps {
  meta?: DeepReadonly<MetaView>;
  snapshot: DeepReadonly<UiSnapshot>;
  settings: Readonly<AppSettings>;
  actions: UiActions;
}
