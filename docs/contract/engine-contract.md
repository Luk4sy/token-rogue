# 引擎接口契约

> **状态：v1.1 已冻结（2026-12-27）。** 变更办法见第 6 节；何时开工由主人决定。  
> **负责人**：主程。改动必须由主程提交。  
> **规则与数值**：见 [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md)。本文不定义玩法；两边冲突时退回主策裁定。  
> **类型的唯一来源**：第 5 节代码块。脚手架会把它原样提取为 `game/src/contract/types.ts`，此后以该文件为准，主程同时把第 5 节换成指向它的链接。

## 1. 目录与依赖边界

```text
game/
├── index.html, package.json, tsconfig.json, vite.config.ts …   # 工程配置
├── public/assets/deepseek.png                                   # 512×512 透明主角图
├── scripts/             # check-boundaries 等工程脚本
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

`engine`、`data`、`sim` 内禁止 `Math.random`、`Date`、`performance`、`requestAnimationFrame`、`setTimeout`、`setInterval`、`crypto`、`globalThis`、`window`、`document`。

- 测试文件 `*.test.ts(x)` 与被测代码放在一起，不受上表的导入限制（引擎测试需要导入 `data`），但禁用 API 照样适用。
- 固定导出名：`src/engine/index.ts` 导出 `createEngine: CreateEngine`；`src/data/index.ts` 导出 `gameContent: GameContent`；`src/render/index.ts` 导出 `createRenderer: CreateRenderer`；`src/audio/index.ts` 导出 `createSoundPlayer: CreateSoundPlayer`；`src/ui/index.ts` 导出 React 组件 `GameUi`，属性为 `GameUiProps`。`app` 与 `sim` 只从这些入口导入。
- 场地尺寸与可行走范围是契约常量（`ARENA_WIDTH`、`ARENA_HEIGHT`、`WALKABLE`），渲染、输入换算和引擎共用，数据表里不再重复。
- TypeScript 至少开启 `strict`、`noUncheckedIndexedAccess`、`verbatimModuleSyntax`、`isolatedModules`。

## 2. 时间推进

- `step(input)` **恰好推进 1/60 秒**，不接收 `dt`，不看真实时间。引擎内部计时一律用整数 tick；秒数先按公式算完（例如攻速加成），最后用 `Math.round(sec * 60)` 取整一次。
- 只有 `playing` 和 `wave_sweep` 会推进。其余阶段调用 `step` 是空操作：返回空数组，tick 不变。
- 外层 `app/driver.ts` 负责 `requestAnimationFrame`、累加器与掉帧保护：单帧最多补 3 步，多余时间丢弃，丢弃后余量小于一步。标签页隐藏时发 `pause`；`wave_sweep` 中会被拒绝，此时外层停止调用 `step` 即可。
- 渲染插值：实体带 `prevX / prevY`，用 `alpha = 累加器余量 / (1/60)` 插值，高刷屏才不会一顿一顿。实体新建或瞬移的那个 tick，`prev` 等于当前位置。不推进的阶段里 `alpha` 保持不变。
- 无头运行：`while (phase 未结束) step(input)`，不需要浏览器。

**每个 tick 的固定顺序**（影响可观察结果，不得调换）：
1. 波次倒计时减一。
2. 玩家移动与冲刺。
3. 刷怪预警推进、落地或改点。
4. 敌人与 Boss 行为、敌方发射。
5. 武器与炮台开火。
6. 弹丸移动与命中，结算击杀和掉落。
7. 玩家受伤：汇总本 tick 全部来源（第 6 步已死的敌人不算），只取最高一次。冲刺中或 `invulnTicks > 0` 时不受伤。血量最低记为 0。
8. 掉落吸附与拾取，结算经验和升级次数。
9. 末尾统一判定：先看过波/通关，再看死亡。只有 `phase === "playing"` 才判定，所以每波最多触发一次。

**进入 `wave_sweep` 的那个 tick**：血量为 0 则改为 1；清空敌人、双方弹丸、炮台、刷怪预警和冲锋预警。`player_hit.hp` 取改完后的值。倒计时归零与 Boss 全灭同时成立时，`wave_cleared.reason` 为 `bosses_dead`。

**`wave_sweep` 期间**只做玩家移动（含冲刺）、掉落飞行和拾取。全部掉落视为已吸住，每 tick 飞行距离取 `max(pickupFlySpeed / 60, 剩余距离 / sweepTicksLeft)`，这样再远也能按时飞到；最后一个 tick 把剩余掉落全部入账，再切换阶段。弧线由渲染层加偏移表现。

**开波重置**（`start_run` 与进入下一波的 `leave_shop`）：血量回满；第 `n` 槽冷却设为 `slotFireStaggerSec × n`；无敌、击退、冲刺及其冷却清零。玩家回到场地中心 `(600, 380)`，`prev` 等于当前位置，`moving` 为 `false`。朝向：`start_run` 设为 `(1, 0)`，`leave_shop` 保留上一波最后的朝向。最后一波之后的 `leave_shop` 进入 `victory`，不做开波重置。

双子全灭的条件是 `bossesSpawned === bossesExpected && 存活 Boss === 0`，且 `bossesExpected > 0`。

## 3. 随机数

- 玩法随机全部来自引擎内的种子随机数。`start_run` 必须带 `seed`（uint32）。
- 玩法分四条独立子流：`spawn`、`combat`、`levelup`、`shop`，由种子和流名派生，多刷一次商店不会改变下一波刷怪。算法用 mulberry32，流状态是一个 uint32，存在 `GameState.rng`。
- 归属：`spawn` 管刷怪种类、数量与位置；`combat` 管暴击、掉落散开和 Boss 行为；`levelup`、`shop` 各管自己的抽取。
- **特效随机完全不进引擎**。粒子、飘字抖动、镜头微震由 `render` 自己生成，可以用 `Math.random`。
- 确定性保证：同一构建、同一 JS 运行时下，相同种子、相同内容表、相同的 `step` / `dispatch` 序列，得到逐字段相同的 `GameState` 和事件。不承诺跨浏览器逐位一致。

## 4. 操作、事件与读取

**操作**：阶段切换、升级、商店、暂停、重开全部走 `dispatch(command)`。除 `step` 与 `dispatch` 外没有任何修改入口。
- 校验失败返回 `{ ok: false, reason }`，状态与随机流都不变，不抛异常。
- 多个原因同时成立时按此顺序返回第一个：`wrong_phase` → `invalid_target` → `already_sold` → `last_weapon` → `max_tier` → `not_mergeable` → `slots_full` → `not_enough_gold`。
- 成功返回 `{ ok: true, events }`，状态立即生效。每次返回的事件数组都是独立的，引擎之后不再改动它。
- 各操作会返回的原因：

  | 操作 | 可用阶段 | 其他拒绝原因 |
  | --- | --- | --- |
  | `start_run` | `title` `paused` `victory` `gameover` | `invalid_target`：`seed` 不是 uint32 整数，或 `lastWave` 不是 `1..waves.length` 的整数 |
  | `pause` / `resume` | `playing` / `paused` | — |
  | `choose_upgrade` | `levelup` | `invalid_target`：序号越界 |
  | `buy_card` | `shop` | `invalid_target`：序号越界；`already_sold`；`slots_full`：武器满槽且无可合并对象；`not_enough_gold` |
  | `reroll_shop` | `shop` | `not_enough_gold` |
  | `merge_weapons` | `shop` | `invalid_target`：越界、空槽或两槽相同；`max_tier`：同款且都是 4 阶；`not_mergeable`：不同款或不同阶 |
  | `merge_all` | `shop` | `not_mergeable`：没有可合并的对 |
  | `sell_weapon` | `shop` | `invalid_target`：越界或空槽；`last_weapon` |
  | `leave_shop` | `shop` | — |

- 战斗中重开要先 `pause`；商店里不能直接重开。
- `start_run` 可在 `title / paused / victory / gameover` 使用，整体替换状态并使 `runId` 加一；没有单独的重开命令。

**事件**：`step` 返回本 tick 的事件，`dispatch` 返回该操作的事件，外层按顺序拼接后分发给渲染和音效。事件是一次性的通知，只用于表现；**状态以 `getState()` 为准**，漏掉事件不得导致画面长期错误。收到 `run_started` 时表现层清空全部残留。

事件顺序约定：
- `start_run`：`run_started` → `phase_changed` → `wave_started`。
- 满槽直购：`card_bought`（`slot` 为目标槽）→ `weapon_merged`（`fromSlot: null`）。
- `merge_all`：每合并一对发一条 `weapon_merged`。
- 敌人从状态里消失而没有 `enemy_killed`，表示波末清场，渲染层据此淡出。

**读取**：
- `getState()` 返回只读的活引用，每 tick 原地更新，供渲染直接读，不得跨 tick 保存；`start_run` 会换成新对象，所以每帧都要重新调用。它必须是纯 JSON 数据（无类实例、`Map`、`Set`、函数、`undefined`、`NaN`、`Infinity`），便于测试比较。允许出现 `-0`，比较时视同 `0`。引擎运行所需的一切都在其中，不得另藏影响结果的私有状态。`title` 阶段返回主角初始值、`wave.wave = 0`。
- `getUiSnapshot()` 返回不可变快照；界面可见内容没变时返回**同一引用**，引擎不做节流：由 `app/driver.ts` 缓存一份，最高 15Hz 更新，阶段变化和 `dispatch` 之后立即更新。`useSyncExternalStore` 读的是 driver 的缓存，不直接读引擎。
- 价格、能否购买、为何不能买、卖价、可合并对象全部由快照给出，**UI 不自己算规则**。
- 商店卡的数值行由引擎写进 `CardView.statLines`，内容、标签和先后顺序照 [Spec 5.4](../superpowers/specs/2026-12-26-mvp-tech-design.md) 的表，UI 按数组顺序原样显示。数值取自注入的 `GameContent`，不得写死，也不计入玩家当前加成。`value` 是带单位的成品文字：数字直接转字符串，不补零（`1.00` 秒写 `1s`，`0.80` 秒写 `0.8s`）；比例换算成百分数后取整；加成带 `+` 号。标签与固定文字（如 `×2（去回）`、`不限`）写在引擎里。
- `buyBlock`、`sellBlock`、`rerollBlock` 恒等于此刻发对应操作会得到的拒绝原因，`null` 表示会成功。

**输入**：
- `moveX / moveY` 是方向意图，由引擎归一化；非零时优先于 `pointer`。
- `pointer` 是竞技场逻辑坐标；指针被 HUD 或弹窗遮住、离开画布、失焦、未启用跟随时必须传 `null`。
- `dash` 是边沿信号：每次按下只在紧接着的一个 `step` 里为 `true`。该帧没有 step 时保留到下一帧；补多步时只给第一步。阶段切换或失焦时，未送出的 `dash` 作废。冷却中的 `dash` 直接忽略，不排队。
- 冲刺方向在开始时锁定，记在 `dashDirX / dashDirY`。

**灰盒模式**：不写特殊分支，用 `RunConfig` 表达：`lastWave: 1`、`shopAfterLastWave: true`、`levelUpEnabled: false`。最后一波之后的商店里发 `leave_shop` 进入 `victory`。关闭升级时等级和经验照常累计，但不产生待选升级。

**表现层如何拼起来**：`render`、`ui`、`audio` 互不导入，全部由 `app` 连接。
- 每个动画帧，`app` 先推进引擎，再把同一批事件各交给 `renderer.render` 和 `sound.handle` 一次；界面只拿快照，不拿事件。
- 画布在下、界面在上。`GameUi` 的根节点设 `pointer-events: none`，只有控件和弹窗设 `auto`，这样指针移到控件上时画布自然收不到事件。
- 屏幕坐标换算成竞技场坐标由 `renderer.toArena` 提供，因为等比适配归渲染层。
- 界面自身的声音通过 `actions.cue` 发出。购买、刷新、合并、卖出、升级成功的声音由事件触发，界面不要再发一次；操作被拒绝时由界面发 `denied`。

**渲染须知**：弹丸从玩家中心发出，环绕武器只是外观，其位置由 `render` 自行计算。击退、出生保护等影响判定的位移只能由引擎产生。

**掉落**：场上掉落超过 200 枚时，新掉落的数值并入最近的同类掉落，不丢弃。金币加成的小数部分记在 `goldCarry`，单位是万分之一金币的**整数**（`gold × round(系数 × 100) × (100 + goldDropPct)`），避免浮点累加丢掉 1 枚。`系数` 对杂兵取 `mobGoldMul`，对 Boss 取 1。本次发出的整数金币平均分到 `goldPieces` 枚，余数从第一枚起各加 1，值为 0 的不生成。

**判定细则**：索敌距离按圆心算；命中按两圆半径之和算。一颗弹丸同一 tick 碰到多个敌人时，按离弹丸上一位置的距离、再按实体编号依次结算。杂兵血量乘系数后不取整。敌人互相挤开按实体编号顺序做确定性分离，不用随机数。冲锋预警在冲锋开始的 tick 移除。

**弹丸寿命**：`maxTravel` 非空时，发射时设 `ticksLeft = Math.round(maxTravel / projectileSpeed * 60)`，所以实际距离与 `maxTravel` 最多差半个 tick 的路程。所有弹丸整个圆离开 `ARENA_WIDTH × ARENA_HEIGHT` 后移除，不是离开 `WALKABLE` 就移除。

**玩家受伤取哪一次**：同一 tick 多个来源伤害相同时，取来源实体编号最小的，保证结果确定。击退方向和 `player_hit` 都以这一次为准；只有它是弹丸时，那颗弹丸才移除，其余弹丸继续飞。

## 5. `types.ts`

<!-- types:start -->
```ts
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
/** 竞技场逻辑尺寸；pointer 与所有实体坐标都用这个坐标系 */
export const ARENA_WIDTH = 1200;
export const ARENA_HEIGHT = 760;
/** 玩家圆心可到达的范围 */
export const WALKABLE: Readonly<Rect> = { minX: 52, minY: 68, maxX: 1148, maxY: 712 };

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
  /** 弹丸最远飞行距离；null = 飞出场地才消失 */
  maxTravel: number | null;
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

export interface RulesDef {
  spawnWarningSec: number;
  spawnMinPlayerDist: number;
  spawnRetryCandidates: number;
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
export type EnemyAction = "move" | "aim" | "dash" | "rest";
export interface EnemyState extends BodyState {
  enemyId: EnemyId;
  hp: number;
  maxHp: number;
  action: EnemyAction;
  actionTicks: number;
  shotCooldownTicks: number;
  /** 冲锋方向，aim 时已锁定；其他动作为 0 */
  dirX: number;
  dirY: number;
  /** 冲锋速度 px/s，非冲锋时为 0；双子换位按距离算出 */
  dashSpeed: number;
  /** 距下次换位的 tick，仅双子使用，其他为 0 */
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
  /** 创建画布放进 host，并自行跟随 host 尺寸等比适配；完成前不会调用 render */
  mount(host: HTMLElement): Promise<void>;
  render(frame: RenderFrame): void;
  /** 视口坐标（clientX / clientY）转竞技场坐标；落在竞技场外返回 null */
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
```
<!-- types:end -->

## 6. 变更办法

- 只有主程能改，改动单独提交，前缀 `docs`（脚手架前）或 `feat`（之后），并在下表加一行。
- 需要改接口的人写明场景、建议的类型、不改会怎样，交主程。等待期间先做不受影响的部分，不要自己加字段或用 `as any` 绕过。
- **只新增**（新事件、新字段）：小版本，如 v1.1，由主程通知受影响的会话。新增必填字段时，主程说明引擎、假引擎和表现层各要补什么。
- **改名、删除、改含义或改 tick 顺序**：大版本，如 v2，先向受影响的会话确认没有进行中的冲突改动。
- 规则或数值变化先改 Spec；如果只动数据表的值，不算契约变更。

| 版本 | 日期 | 内容 |
| --- | --- | --- |
| v1 | 2026-12-27 | 首次冻结 |
| v1.1 | 2026-12-27 | 新增 `StatLineView` 与必填字段 `CardView.statLines`；开波重置补上回到场地中心与朝向；写明弹丸寿命、同伤害时取哪一次；第 7 节的规则由 Spec 定稿 |

v1.1 各方要补的：引擎和假引擎在每张商店卡上给出 `statLines`，UI 显示它；美术、音效不受影响。

已接受的取舍：`getState()` 用活引用换性能，只靠类型约束只读；不提供直接设置状态的入口，边界用例用自定义 `GameContent` 或引擎内部测试工具构造；`levelUpEnabled` 在完整版后再议。

## 7. 已由 Spec 定稿的规则

v1 时的 6 条临时口径已由主策写进 [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md)，一律以 Spec 为准，本节只作索引。目前没有待定的规则。

| # | 问题 | Spec 位置 | 对应字段或章节 | 灰盒是否用到 |
| --- | --- | --- | --- | --- |
| 1 | 水炮和炮台的弹丸能飞多远 | 5.2 弹丸飞行距离 | `maxTravel`：水炮 `420`，炮台弹 `320` | 水炮用到；炮台只录数据 |
| 2 | 杂兵掉落枚数 | 5.5 敌人细则 | `goldPieces: 1`；经验豆固定 1 枚，不设字段 | 是 |
| 3 | 每波起始位置与朝向 | 4.2 每波起始位置 | 第 2 节「开波重置」 | 只用到开局 |
| 4 | 玩家无敌时碰到敌方弹丸 | 4.3 | 第 4 节「玩家受伤取哪一次」 | 否 |
| 5 | 敌方弹丸能飞多远 | 5.5 敌人细则 | `maxTravel: null` | 否 |
| 6 | 红色射线爆破的小数 | 5.2 | `explosion.damageRatio` | 否 |
