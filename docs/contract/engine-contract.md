# 引擎接口契约

> **状态：草案，待主程会话独立审过再冻结。** 冻结前不要据此写代码。  
> **负责人**：主程。改动必须由主程提交。  
> **规则与数值**：见 [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md)。本文不定义玩法；两边冲突时退回主策裁定。  
> **类型的唯一来源**：第 5 节代码块。脚手架会把它原样提取为 `game/src/contract/types.ts`，此后以该文件为准，主程同时把第 5 节换成指向它的链接。

## 1. 目录与依赖边界

```text
game/
├── index.html, package.json, tsconfig.json, vite.config.ts …   # 工程配置
├── public/assets/deepseek.png                                   # 512×512 透明主角图
├── sim/                 # 无头数值模拟
└── src/
    ├── contract/types.ts    # 本契约
    ├── data/                # 数值表 weapons / items / upgrades / enemies / waves / rules → GameContent
    ├── engine/              # GameEngine / CombatSystem / WaveDirector / BossAI / ShopSystem / rng
    ├── render/              # PixiStage / SpriteRegistry / EntityRenderer / JuiceFX
    ├── audio/               # SoundFX
    ├── ui/                  # Title / Hud / LevelUp / Shop / Result
    └── app/                 # main.tsx / App.tsx / driver.ts / input.ts / fake/
```

| 目录 | 允许导入 | 禁止 |
| --- | --- | --- |
| `contract` | 无 | 任何依赖 |
| `data` | `contract` | 其余全部 |
| `engine` | `contract` | `data`（由 `createEngine(content)` 注入）、React、Pixi、DOM |
| `render` `audio` `ui` | `contract` | `engine`、`data`，以及彼此 |
| `app` | 全部 | — |
| `sim` | `contract` `data` `engine` | React、Pixi、DOM |

`engine`、`data`、`sim` 内禁止 `Math.random`、`Date`、`performance`、`requestAnimationFrame`、`setTimeout`、`window`、`document`。

## 2. 时间推进

- `step(input)` **恰好推进 1/60 秒**，不接收 `dt`，不看真实时间。引擎内部计时一律用整数 tick；数据表里的秒数用 `Math.round(sec * 60)` 换算。
- 只有 `playing` 和 `wave_sweep` 会推进。其余阶段调用 `step` 是空操作：返回空数组，tick 不变。
- 外层 `app/driver.ts` 负责 `requestAnimationFrame`、累加器与掉帧保护：单帧最多补 3 步，多余时间丢弃。标签页隐藏时发 `pause`。
- 渲染插值：实体带 `prevX / prevY`，用 `alpha = 累加器余量 / (1/60)` 插值，高刷屏才不会一顿一顿。
- 无头运行：`while (phase 未结束) step(input)`，不需要浏览器。

**每个 tick 的固定顺序**（影响可观察结果，不得调换）：
1. 波次倒计时减一。
2. 玩家移动与冲刺。
3. 刷怪预警推进、落地或改点。
4. 敌人与 Boss 行为、敌方发射。
5. 武器与炮台开火。
6. 弹丸移动与命中，结算击杀和掉落。
7. 玩家受伤：汇总本 tick 全部来源，只取最高一次。
8. 掉落吸附与拾取，结算经验和升级次数。
9. 末尾统一判定：先看过波/通关，再看死亡。只有 `phase === "playing"` 才判定，所以每波最多触发一次。

`wave_sweep` 期间只做玩家移动、掉落飞行和拾取，最后一个 tick 把剩余掉落全部入账。双子全灭的条件是 `bossesSpawned === bossesExpected && 存活 Boss === 0`，且 `bossesExpected > 0`。

## 3. 随机数

- 玩法随机全部来自引擎内的种子随机数。`start_run` 必须带 `seed`（uint32）。
- 玩法分四条独立子流：`spawn`、`combat`、`levelup`、`shop`，由种子和流名派生，多刷一次商店不会改变下一波刷怪。算法用 mulberry32，流状态是一个 uint32，存在 `GameState.rng`。
- **特效随机完全不进引擎**。粒子、飘字抖动、镜头微震由 `render` 自己生成，可以用 `Math.random`。
- 确定性保证：同一构建、同一 JS 运行时下，相同种子、相同内容表、相同的 `step` / `dispatch` 序列，得到逐字段相同的 `GameState` 和事件。不承诺跨浏览器逐位一致。

## 4. 操作、事件与读取

**操作**：阶段切换、升级、商店、暂停、重开全部走 `dispatch(command)`。除 `step` 与 `dispatch` 外没有任何修改入口。
- 校验失败返回 `{ ok: false, reason }`，状态与随机流都不变，不抛异常。
- 多个原因同时成立时按此顺序返回第一个：`wrong_phase` → `invalid_target` → `already_sold` → `last_weapon` → `max_tier` → `not_mergeable` → `slots_full` → `not_enough_gold`。
- 成功返回 `{ ok: true, events }`，状态立即生效。
- `start_run` 可在 `title / paused / victory / gameover` 使用，整体替换状态并使 `runId` 加一；没有单独的重开命令。

**事件**：`step` 返回本 tick 的事件，`dispatch` 返回该操作的事件，外层按顺序拼接后分发给渲染和音效。事件是一次性的通知，只用于表现；**状态以 `getState()` 为准**，漏掉事件不得导致画面长期错误。收到 `run_started` 时表现层清空全部残留。

**读取**：
- `getState()` 返回只读的活引用，每 tick 原地更新，供渲染直接读，不得跨 tick 保存。它必须是纯 JSON 数据（无类实例、`Map`、`Set`、函数、`undefined`、`NaN`），便于测试比较。
- `getUiSnapshot()` 返回不可变快照；界面可见内容没变时返回**同一引用**，可直接配合 `useSyncExternalStore`。引擎不做节流，由 `app/driver.ts` 限到最高 15Hz，阶段变化和 `dispatch` 之后立即刷新。
- 价格、能否购买、为何不能买、卖价、可合并对象全部由快照给出，**UI 不自己算规则**。

**输入**：
- `moveX / moveY` 是方向意图，由引擎归一化；非零时优先于 `pointer`。
- `pointer` 是竞技场逻辑坐标；指针被 HUD 或弹窗遮住、离开画布、失焦、未启用跟随时必须传 `null`。
- `dash` 是边沿信号：每次按下只在紧接着的一个 `step` 里为 `true`。该帧没有 step 时保留到下一帧；补多步时只给第一步。

**灰盒模式**：不写特殊分支，用 `RunConfig` 表达：`lastWave: 1`、`shopAfterLastWave: true`、`levelUpEnabled: false`。最后一波之后的商店里发 `leave_shop` 进入 `victory`。关闭升级时等级和经验照常累计，但不产生待选升级。

**渲染须知**：弹丸从玩家中心发出，环绕武器只是外观，其位置由 `render` 自行计算。击退、出生保护等影响判定的位移只能由引擎产生。

**掉落**：场上掉落超过 200 枚时，新掉落的数值并入最近的同类掉落，不丢弃。金币加成的小数部分记在 `goldCarry`，单位是万分之一金币的**整数**（`gold × round(系数 × 100) × (100 + goldDropPct)`），避免浮点累加丢掉 1 枚。

## 5. `types.ts`

<!-- types:start -->
```ts
/** 《大肥鱼战斗爽》引擎契约。负责人：主程。其他会话不得修改。 */

// ───────────── 基础 ─────────────

export const TICKS_PER_SECOND = 60;
export const WEAPON_SLOT_COUNT = 6;
export const SHOP_CARD_COUNT = 3;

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
  /** 索敌射程；mini_turret 为炮台的射程 */
  range: number;
  tiers: PerTier<T>;
}
export interface WhaleGunTier extends WeaponTierBase {
  /** 一颗弹丸最多伤害几个敌人，1 = 命中第一个即消失 */
  maxHits: number;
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
    })
  | (EnemyDefBase<"gemini_twin"> & {
      /** intervalSec 为单只的间隔，两只错开半个周期 */
      shot: EnemyShotDef;
      keepDistanceMin: number;
      keepDistanceMax: number;
      swapIntervalSec: number;
      swapWarnSec: number;
      swapDashSec: number;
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

export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
export interface RulesDef {
  arenaWidth: number;
  arenaHeight: number;
  walkable: Rect;
  spawnWarningSec: number;
  spawnMinPlayerDist: number;
  spawnRetryCandidates: number;
  maxAliveMobs: number;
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
  dashCooldownTicks: number;
}
export type EnemyAction = "move" | "aim" | "dash" | "rest";
export interface EnemyState extends BodyState {
  enemyId: EnemyId;
  hp: number;
  maxHp: number;
  action: EnemyAction;
  actionTicks: number;
  shotCooldownTicks: number;
  /** 冲锋方向，非冲锋时为 0 */
  dirX: number;
  dirY: number;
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
  aimX: number;
  aimY: number;
}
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
/** 冲锋预警。线段和宽度就是真实会扫过的区域。 */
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
export interface WaveRuntime {
  wave: number;
  ticksLeft: number;
  ticksTotal: number;
  nextSpawnTicks: number;
  bossesExpected: number;
  bossesSpawned: number;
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
  | { type: "wave_cleared"; wave: number; reason: "timeout" | "bosses_dead" }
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
  | { type: "weapon_merged"; weaponId: WeaponId; tier: Tier; slot: SlotIndex }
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
  bosses: readonly { id: EntityId; enemyId: BossId; hp: number; maxHp: number }[];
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
export interface CardView {
  index: CardIndex;
  kind: "weapon" | "item";
  id: WeaponId | ItemId;
  name: string;
  icon: string;
  description: string;
  /** 道具为 null */
  tier: Tier | null;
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
  }[];
}
export interface ResultView {
  outcome: "victory" | "gameover";
  waveReached: number;
  secondsPlayed: number;
  kills: number;
  goldCollected: number;
  level: number;
  dashCount: number;
  topWeapon: { weaponId: WeaponId; name: string; damage: number } | null;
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

export type DeepReadonly<T> = T extends (infer U)[]
  ? readonly DeepReadonly<U>[]
  : T extends object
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
```
<!-- types:end -->

## 6. 请主程审查时重点看

1. `getState()` 用活引用换性能，靠类型约束只读，是否接受。
2. 契约里没有「直接设置状态」的测试入口，边界用例要靠自定义 `GameContent` 或引擎内部测试工具构造。
3. `UiSnapshot` 携带名称、图标、描述，UI 因此不必导入 `data`。
4. 灰盒专用的 `RunConfig.levelUpEnabled` 在完整版后是否移除。
5. `app/` 归 Gemini；接入真引擎的那次提交需主程审。
6. 敌人之间的挤开没有写进类型，建议由 Codex 用确定性的简单分离实现（不用随机数，按实体编号顺序处理）。
