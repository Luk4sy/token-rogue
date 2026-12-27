/** 《大肥鱼战斗爽》引擎契约。负责人：主程。其他会话不得修改。 */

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
export const ARENA_WIDTH = 1800;
export const ARENA_HEIGHT = 1140;
/** 玩家圆心可到达的范围 */
export const WALKABLE: Readonly<Rect> = { minX: 52, minY: 68, maxX: 1748, maxY: 1092 };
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
export type BossId = "grok_elite" | "gemini_twin";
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

// ───────────── 内容表（data/ 产出，注入引擎）─────────────

export interface WeaponTierBase {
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
/** 离玩家超过 distance 时按 speed（px/s）靠近，回到 distance 以内恢复原速 */
export interface BossCatchUp {
  distance: number;
  speed: number;
}
export type EnemyDef =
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
      /** v2 新增；数据表补上后改为必填 */
      catchUp?: BossCatchUp;
    })
  | (EnemyDefBase<"gemini_twin"> & {
      /** intervalSec 为单只的间隔，两只错开半个周期 */
      shot: EnemyShotDef;
      keepDistanceMin: number;
      keepDistanceMax: number;
      swapIntervalSec: number;
      swapWarnSec: number;
      swapDashSec: number;
      /** v2 新增；数据表补上后改为必填 */
      catchUp?: BossCatchUp;
    });
export type EnemyTable = { [K in EnemyId]: Extract<EnemyDef, { id: K }> };

export interface BossSpawnDef {
  enemyId: BossId;
  count: number;
  /** 实体出现时刻；预警提前 spawnWarningSec 开始 */
  atSec: number;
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
}

export interface RulesDef {
  spawnWarningSec: number;
  spawnMinPlayerDist: number;
  spawnRetryCandidates: number;
  /** 敌人在视野框外时，开火倒计时最低停在这里，进框后才继续。v2 新增；数据表补上后改为必填 */
  enemyHoldFireSec?: number;
  /** 敌弹离玩家超过这个距离就移除。v2 新增；数据表补上后改为必填 */
  enemyShotMaxDist?: number;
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
export interface GameContent {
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

export interface RunConfig {
  /** uint32 */
  seed: number;
  /** 打到第几波结束；完整版 5，灰盒版 1 */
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

export interface WeaponInstance {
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
  /** 基础值加全部加成；critChance 未封顶 */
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
}
/** aim = 站住瞄准（Grok 红线、双子换位预警）；dash = 冲锋或换位突进；rest 只有 Grok 用 */
export type EnemyAction = "move" | "aim" | "dash" | "rest";
export interface EnemyState extends BodyState {
  enemyId: EnemyId;
  hp: number;
  maxHp: number;
  /** 同一场 Boss 里第几只实际出场，从 0 开始；双子靠它区分配色和血条，杂兵恒为 0 */
  bossIndex: number;
  action: EnemyAction;
  /** 当前动作还剩几 tick；没有时限的 move（杂兵、双子）为 0 */
  actionTicks: number;
  /** 距下次开火的 tick，不开火的敌人为 0；双子换位期间停住不减 */
  shotCooldownTicks: number;
  /** 冲锋方向，aim 时已锁定，dash 时沿用；其他动作为 0 */
  dirX: number;
  dirY: number;
  /** 冲锋速度 px/s，aim 时已确定，dash 时沿用，其他动作为 0；双子换位按距离算出 */
  dashSpeed: number;
  /** 距下次换位预警的 tick，两只同步；只在两只都在场时减少，换位期间照减。仅双子使用，其他为 0 */
  swapCooldownTicks: number;
}
export type ProjectileKind = "whale" | "boomerang" | "turret_shot" | "enemy_orb" | "enemy_star";
export interface ProjectileState extends BodyState {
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
export interface SpawnMarkerState {
  id: EntityId;
  enemyId: EnemyId;
  x: number;
  y: number;
  ticksLeft: number;
  ticksTotal: number;
}
/**
 * 冲锋预警。线段是圆心走过的路，宽为身体直径，两端是半圆，合起来就是真实会扫过的区域。
 * grok_dash 起点是 Grok，已按 WALKABLE 截断；gemini_swap 两端是两只双子的位置，整次换位只有一条，
 * ownerId 是 bossIndex 为 0 的那只。
 */
export interface TelegraphState {
  id: EntityId;
  ownerId: EntityId;
  kind: "grok_dash" | "gemini_swap";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  ticksLeft: number;
  ticksTotal: number;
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
}
export interface RngState {
  spawn: number;
  combat: number;
  levelup: number;
  shop: number;
}
export interface GameState {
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
  upgradeOptions: [UpgradeOption, UpgradeOption, UpgradeOption] | null;
  shop: ShopRuntime | null;
  stats: RunStats;
}

// ───────────── 事件（只用于表现）─────────────

export type GameEvent =
  | { type: "run_started"; runId: number }
  | { type: "phase_changed"; from: GamePhase; to: GamePhase }
  | { type: "wave_started"; wave: number }
  | { type: "wave_cleared"; wave: number; reason: WaveClearReason }
  | { type: "spawn_warned"; markerId: EntityId; enemyId: EnemyId; x: number; y: number }
  | { type: "spawn_relocated"; markerId: EntityId; x: number; y: number }
  | { type: "enemy_spawned"; id: EntityId; enemyId: EnemyId; x: number; y: number }
  | {
      type: "weapon_fired";
      weaponId: WeaponId;
      tier: Tier;
      slot: SlotIndex;
      x: number;
      y: number;
      /** 射线终点或瞄准点；放置炮台时等于 x / y */
      targetX: number;
      targetY: number;
    }
  | { type: "turret_fired"; turretId: EntityId; x: number; y: number }
  | {
      type: "enemy_hit";
      id: EntityId;
      enemyId: EnemyId;
      x: number;
      y: number;
      damage: number;
      crit: boolean;
      weaponId: WeaponId;
      /** 造成这次伤害的武器品阶，发射时锁定；炮台弹取炮台放下时的品阶 */
      tier: Tier;
    }
  | { type: "enemy_killed"; id: EntityId; enemyId: EnemyId; x: number; y: number }
  | { type: "explosion"; x: number; y: number; radius: number }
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

export interface HudView {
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
  /** 存活的 Boss，按 bossIndex 升序；index 就是 bossIndex，和画面上的配色对应 */
  bosses: readonly {
    id: EntityId;
    enemyId: BossId;
    index: number;
    name: string;
    hp: number;
    maxHp: number;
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
}
export interface SlotView {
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
  /** 仅 victory 非空：双子全灭，还是撑满时间 */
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
export type CreateRenderer = () => StageRenderer;

export type UiCue = "click" | "denied";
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
  /** 开始或重开；种子和 RunConfig 由 app 决定。战斗中重开须先 pause */
  startRun(): void;
  dispatch(command: Exclude<GameCommand, { type: "start_run" }>): CommandResult;
  setMuted(muted: boolean): void;
  setFollowPointer(follow: boolean): void;
  cue(cue: UiCue): void;
}
/** ui/index.ts 必须导出名为 GameUi、接收此属性的 React 组件 */
export interface GameUiProps {
  snapshot: DeepReadonly<UiSnapshot>;
  settings: Readonly<AppSettings>;
  actions: UiActions;
}
