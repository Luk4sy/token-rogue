# 引擎接口契约

> **v8 第 6 批武器协同接口（2026-12-28）**。分岗接入见[第 6 批任务单](../tasks/v02-batch6.md)，变更办法见第 6 节。
> **负责人**：主程。改动必须由主程提交。  
> **规则与数值**：见 [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md)、[v0.2.0 玩法优化设计方案](../design/2026-12-28-v02-gameplay-upgrade.md) 与 [v0.2 拾取 A+D、三大 Boss 升级与大地图再扩容方案](../design/2026-12-28-v02-pickup-boss-map-plan.md)。本文不定义玩法；两边冲突时退回主策裁定。  
> **类型的唯一来源**：[`game/src/contract/types.ts`](../../game/src/contract/types.ts)（脚手架已合并，第 5 节不再放代码）。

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

`engine`、`data`、`sim` 内禁止 `Math.random`（`Math` 只能写成 `Math.方法名`，不得另存、解构或用变量取方法）、`Date`、`performance`、`requestAnimationFrame`、`setTimeout`、`setInterval`、`crypto`、`globalThis`、`window`、`document`。

- 测试文件 `*.test.ts(x)` 与被测代码放在一起，不受上表的导入限制（引擎测试需要导入 `data`），但禁用 API 照样适用。
- 固定导出名：`src/engine/index.ts` 导出 `createEngine: CreateEngine`；`src/data/index.ts` 导出 `gameContent: GameContent`；`src/render/index.ts` 导出 `createRenderer: CreateRenderer`；`src/audio/index.ts` 导出 `createSoundPlayer: CreateSoundPlayer`；`src/ui/index.ts` 导出 React 组件 `GameUi`，属性为 `GameUiProps`。`app` 与 `sim` 只从这些入口导入。
- 场地尺寸是契约常量，数据表里不再重复：

  | 常量 | 值 | 谁用 |
  | --- | --- | --- |
  | `ARENA_WIDTH / HEIGHT` | `3000 × 1900`，整张地图 | 引擎、渲染 |
  | `WALKABLE` | `x 52..2948`、`y 68..1852` | 引擎、渲染 |
  | `VIEW_WIDTH / HEIGHT` | `1200 × 760`，镜头一次看到的大小 | 只有渲染。**引擎不得使用** |
  | `CAMERA` | 不动区 `24px`、最多偏 `60px`、时间常数 `0.1s` | 只有渲染 |
  | `SIGHT_WIDTH / HEIGHT` | `1080 × 640`，视野框 | 引擎 |
- TypeScript 至少开启 `strict`、`noUncheckedIndexedAccess`、`verbatimModuleSyntax`、`isolatedModules`。

## 2. 时间推进

- `step(input)` **恰好推进 1/60 秒**，不接收 `dt`，不看真实时间。引擎内部计时一律用整数 tick；秒数先按公式算完（例如攻速加成），最后用 `Math.round(sec * 60)` 取整一次。
- 只有 `playing` 和 `wave_sweep` 会推进。其余阶段调用 `step` 是空操作：返回空数组，tick 不变。
- 外层 `app/driver.ts` 负责 `requestAnimationFrame`、累加器与掉帧保护：单帧最多补 3 步，多余时间丢弃，丢弃后余量小于一步。标签页隐藏时发 `pause`；`wave_sweep` 中会被拒绝，此时外层停止调用 `step` 即可。
- 渲染插值：实体带 `prevX / prevY`，用 `alpha = 累加器余量 / (1/60)` 插值，高刷屏才不会一顿一顿。实体新建或瞬移的那个 tick，`prev` 等于当前位置。不推进的阶段里 `alpha` 保持不变。
- 无头运行：`while (phase 未结束) step(input)`，不需要浏览器。

**每个 tick 的固定顺序**（影响可观察结果，不得调换）：
1. 波次倒计时减一；主角算力超频 `overclockTicks` 若大于 0 则减一（归零时 `overclockTotal` 同步归 0）。
2. 玩家移动与冲刺。
3. **数据节点（KOTH）推进**：到达本波 `warnAtSec` 时刷出 `warning` 节点并发 `node_warned`；`warning` 归零转 `active` 发 `node_spawned`；`active` 期按玩家圆心距节点圆心 `≤ radius` 推进 `progressTicks`（向上跨过 25%/50%/75% 发 `node_progress`），出圈瞬间（且进度 `> 0`）发 `node_left` 并按 `graceTicks` 宽限与 `decayRate` 衰减；占满立刻发放 4 项奖励（8 枚金币不受 `mobGoldMul` 压低、3 枚经验豆总额 `round(xpNeed * 0.25)`、实际回血 `min(maxHp - hp, floor(maxHp * 0.20))`、`6.0s` 算力超频）发 `node_captured` 并置 `dataNode = null`；超时发 `node_expired` 并置 `dataNode = null`。
4. 刷怪预警推进、落地或改点。
5. 敌人与 Boss 行为、Boss 发射（v7 广告炮台延至第 9 步末）；**Gemini 双子三态计时推进**（两只双子共享计时且不受视野框离框暂停影响，切态时两只同步切换并仅发一条 `boss_phase_changed`）；各敌人 `immuneNotifyCooldownTicks` 若大于 0 则减一。
6. 武器与炮台开火。射线和爆破瞬间命中，在这一步就结算伤害（或 `god` 期免疫 / `burnout` 期 `1.5×` 易伤）、击杀和掉落。
7. 弹丸移动与命中，结算伤害/免疫/易伤、击杀和掉落。本 tick 内已被打到 0 血的敌人不再被锁定、命中，也不再伤害玩家。
8. 玩家受伤：汇总本 tick 全部来源（第 7 步已死的敌人不算），只取最高一次。冲刺中或 `invulnTicks > 0` 时不受伤。血量最低记为 0。
9. 掉落吸附与拾取，结算经验和升级次数。最后按拾取击退及墙修正后的最终位置处理存活广告炮台的冷却和发射。新弹当步留在发射点，下步开始移动；既有弹和 Boss 弹时序不变。
10. 末尾统一判定：先看过波/通关，再看死亡。只有 `phase === "playing"` 才判定，所以每波最多触发一次。

**进入 `wave_sweep` 的那个 tick**：血量为 0 则改为 1；清空敌人、双方弹丸、炮台、刷怪预警、冲锋预警、`dataNode = null` 以及主角超频（`overclockTicks = 0`、`overclockTotal = 0`）。`player_hit.hp` 取改完后的值。倒计时归零与 Boss 全灭同时成立时，`wave_cleared.reason` 为 `bosses_dead`。

**`wave_sweep` 期间**只做玩家移动（含冲刺）、掉落飞行和拾取。全部掉落视为已吸住，每 tick 飞行距离取 `max(pickupFlySpeed / 60, 剩余距离 / sweepTicksLeft)`，这样再远也能按时飞到；最后一个 tick 把剩余掉落全部入账，再切换阶段。弧线由渲染层加偏移表现。

**开波重置**（`start_run` 与进入下一波的 `leave_shop`）：血量回满；第 `n` 槽冷却设为 `slotFireStaggerSec × n`；无敌、击退、冲刺及其冷却、算力超频（`overclockTicks / overclockTotal`）与 `dataNode` 清零。玩家回到地图中心 `(1500, 950)`，`prev` 等于当前位置，`moving` 为 `false`。`bossesExpected` 设为本波 `boss.count`（没有则为 0），`bossesSpawned` 归零，`clearReason` 清为 `null`。朝向：`start_run` 设为 `(1, 0)`，`leave_shop` 保留上一波最后的朝向。最后一波之后的 `leave_shop` 进入 `victory`，不做开波重置。

**吸豆结束后去哪里**（在最后一个 `wave_sweep` tick 判断）：
1. 是最后一波且 `shopAfterLastWave` 为 `false`：直接 `victory`，未选的升级作废。
2. `levelUpEnabled` 且 `pendingLevelUps > 0`：进入 `levelup`，选完最后一次再进 `shop`。
3. 其余进入 `shop`。商店的货在进入 `shop` 那一刻才生成。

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
- 选升级：`upgrade_chosen`；选完最后一次再加 `phase_changed`。
- 进入下一波：`phase_changed` → `wave_started`。
- 橙阶射线（原红阶）：`weapon_fired` → 目标的 `enemy_hit` → `explosion` → 其他敌人的 `enemy_hit`。爆破的 `enemy_hit.crit` 恒为 `false`，因为它不单独判定暴击；`tier` 与这次射线相同。
- 满槽直购：`card_bought`（`slot` 为目标槽）→ `weapon_merged`（`fromSlot: null`）。
- `merge_all`：每合并一对发一条 `weapon_merged`。
- 敌人从状态里消失而没有 `enemy_killed`，表示波末清场，渲染层据此淡出。

**表现层怎么知道发生了什么**（v1.2 逐条核对过，没有新增事件类型；v1.3 给 `enemy_hit` 加了品阶）：

| 要表现的事 | 事件 | 状态 |
| --- | --- | --- |
| 四种武器开火 | `weapon_fired`，按 `weaponId` 区分；射线从 `x / y` 画到 `targetX / targetY` | — |
| 炮台放下 / 开火 / 快消失 | `weapon_fired`（`mini_turret`，目标等于自身位置）/ `turret_fired` / 无 | `turrets[].ticksLeft`、`aimX / aimY` |
| 哪种武器、哪一阶打中的 | `enemy_hit` 的 `weaponId` 和 `tier` | — |
| 橙阶爆破 | `explosion` | — |
| 回旋鱼去程与回程 | 无 | `projectiles[].returning` |
| 敌人将要开火 | 无 | `action === "move"` 且 `0 < shotCooldownTicks ≤ 18`（0.3 秒） |
| 敌人开火 | `enemy_fired`，每次发射一条，双子五颗星弹也只有一条 | — |
| Boss 将要出场 | `spawn_warned`，`enemyId` 是 Boss；双子两条在同一 tick | `spawnMarkers[].enemyId` |
| 红线、换位预警 | `dash_warned`，每次预警一条；换位也只有一条 | `telegraphs[]` |
| 冲锋、突进开始 | `boss_dashed`；换位时两只各一条，在同一 tick | `action === "dash"` |
| Boss 被击杀 | `enemy_killed`，`enemyId` 是 Boss | — |
| 数据节点预告 / 激活 / 占领 / 离开 / 占满 / 超时 | `node_warned` / `node_spawned` / `node_progress`（25/50/75%）/ `node_left` / `node_captured` / `node_expired` | `GameState.dataNode`、`HudView.dataNode`、`HudView.nodesCaptured` |
| 主角算力超频 Buff | `node_captured`（`overclockSec`） | `player.overclockTicks / overclockTotal`、`HudView.overclockSecondsLeft / overclockDurationSec` |
| Gemini 双子三态切换 / 聚能预警 | `boss_phase_changed`（两只共享仅发一条） | `EnemyState.bossPhase / bossPhaseTicks / bossPhaseTotal / invulnerable / damageTakenMul / phaseCharging`、`HudView.bosses[]` |
| Gemini 成神期免疫 / 歇菜期易伤命中 | `enemy_immune`（单只每秒最多 3 次）/ `enemy_hit`（`vulnerable: true`） | `EnemyState.invulnerable / damageTakenMul` |
| 升级选中 | `upgrade_chosen` | — |
| 通关 / 阵亡 | `phase_changed` 到 `victory` / `player_died` | — |

**读取**：
- `getState()` 返回只读的活引用，每 tick 原地更新，供渲染直接读，不得跨 tick 保存；`start_run` 会换成新对象，所以每帧都要重新调用。它必须是纯 JSON 数据（无类实例、`Map`、`Set`、函数、`undefined`、`NaN`、`Infinity`），便于测试比较。允许出现 `-0`，比较时视同 `0`。引擎运行所需的一切都在其中，不得另藏影响结果的私有状态。`title` 阶段返回主角初始值、`wave.wave = 0`。
- `getUiSnapshot()` 返回不可变快照，界面可见内容没变时返回**同一引用**。引擎不做节流。`useSyncExternalStore` 只读 `app/driver.ts` 的缓存，常规更新最高 15 Hz。
- 阶段变化、`boss_phase_changed` 和 `node_*` 事件可突破 15 Hz。每步发生阶段变化时立即执行阶段回调。同一动画帧的所有补步结束后，驱动将这些刷新请求与到期的常规刷新合并，在渲染前只读取一次末态快照。仅当引用变化时通知订阅者一次。
- 每次成功的 `dispatch` 同步刷新一次。命令事件保留到下一帧，和补步事件按发生顺序一次性交付给 `onFrame`，已同步刷新的命令事件不再触发额外读取。
- 价格、能否购买、为何不能买、卖价、可合并对象全部由快照给出，**UI 不自己算规则**。
- 商店卡的数值行由引擎写进 `CardView.statLines`，内容、标签和先后顺序照 [Spec 5.4](../superpowers/specs/2026-12-26-mvp-tech-design.md) 的表，UI 按数组顺序原样显示。数值取自注入的 `GameContent`，不得写死，也不计入玩家当前加成。`value` 是带单位的成品文字：数字直接转字符串，不补零（`1.00` 秒写 `1s`，`0.80` 秒写 `0.8s`）；比例换算成百分数后取整；加成带 `+` 号。标签与固定文字（如 `×2（去回）`、`不限`）写在引擎里。
- 升级选项的 `valueText` 也由引擎写好：`maxHp` 和 `pickupRadius` 写 `+30`，其余写 `+15%`。UI 原样显示。
- 双子两只同名，`HudView.bosses[].index` 与 `EnemyState.bossIndex` 相同，血条和画面靠它对上配色。先死一只时，另一只的编号不变。
- `buyBlock`、`sellBlock`、`rerollBlock` 恒等于此刻发对应操作会得到的拒绝原因，`null` 表示会成功。

**输入**：
- `moveX / moveY` 是方向意图，由引擎归一化；非零时优先于 `pointer`。
- `pointer` 是地图坐标，已经算上镜头位置，引擎直接用；指针被 HUD 或弹窗遮住、离开画布、失焦、未启用跟随时必须传 `null`。
- `dash` 是边沿信号：每次按下只在紧接着的一个 `step` 里为 `true`。该帧没有 step 时保留到下一帧；补多步时只给第一步。阶段切换或失焦时，未送出的 `dash` 作废。冷却中的 `dash` 直接忽略，不排队。
- 冲刺方向在开始时锁定，记在 `dashDirX / dashDirY`。

**完整版**的 `RunConfig` 是 `lastWave: 5`、`shopAfterLastWave: false`、`levelUpEnabled: true`。

**灰盒模式**（只留给测试）：不写特殊分支，用 `RunConfig` 表达：`lastWave: 1`、`shopAfterLastWave: true`、`levelUpEnabled: false`。最后一波之后的商店里发 `leave_shop` 进入 `victory`。关闭升级时等级和经验照常累计，但不产生待选升级。

**表现层如何拼起来**：`render`、`ui`、`audio` 互不导入，全部由 `app` 连接。
- 每个动画帧，`app` 先推进引擎，再把同一批事件各交给 `renderer.render` 和 `sound.handle` 一次；界面只拿快照，不拿事件。
- 画布在下、界面在上。`GameUi` 的根节点设 `pointer-events: none`，只有控件和弹窗设 `auto`，这样指针移到控件上时画布自然收不到事件。
- 屏幕坐标换算成地图坐标由 `renderer.toArena` 提供，因为等比适配和镜头都归渲染层。它用最近一次 `render` 的镜头位置，**不含震屏**；落在 `1200 × 760` 画面外（黑边）返回 `null`。`app` 每个 `step` 都拿同一个屏幕位置重新换算，所以指针停着不动时，主角会跟着镜头一直走。
- 镜头不进 `GameState`，也不进 `RenderFrame`。`run_started` 和 `wave_started` 时直接对准主角，`paused` 时不动。
- 界面自身的声音通过 `actions.cue` 发出。购买、刷新、合并、卖出、升级成功的声音由事件触发，界面不要再发一次；操作被拒绝时由界面发 `denied`。

**渲染须知**：v8 挂点见 `state.weaponMounts`，真实发射点见 `volley.shots`。旧快照缺省才由 render 自行补挂点。击退、出生保护等影响判定的位移只能由引擎产生。

**掉落**：场上掉落超过 200 枚时，新掉落的数值并入最近的同类掉落，不丢弃。金币加成的小数部分记在 `goldCarry`，单位是万分之一金币的**整数**（`gold × round(系数 × 100) × (100 + goldDropPct)`），避免浮点累加丢掉 1 枚。`系数` 对杂兵取 `mobGoldMul`，对 Boss 取 1。本次发出的整数金币平均分到 `goldPieces` 枚，余数从第一枚起各加 1，值为 0 的不生成。

**判定细则**：索敌距离按圆心算；命中按两圆半径之和算。一颗弹丸同一 tick 碰到多个敌人时，按离弹丸上一位置的距离、再按实体编号依次结算。杂兵血量乘系数后不取整。敌人互相挤开按实体编号顺序做确定性分离，不用随机数。冲锋预警在冲锋开始的 tick 移除。

**命中的品阶**：`enemy_hit.tier` 取**发射时**的品阶，和伤害、暴击一样在发射时锁定，命中时不再去查武器槽。射线取开火那把武器的品阶；水炮和回旋鱼（去程、回程）取弹丸的 `tier`；炮台弹取炮台的 `tier`，也就是放下炮台时的品阶。

**弹丸寿命**：`maxTravel` 非空时，发射时设 `ticksLeft = Math.round(maxTravel / projectileSpeed * 60)`，所以实际距离与 `maxTravel` 最多差半个 tick 的路程。所有弹丸整个圆离开 `ARENA_WIDTH × ARENA_HEIGHT` 后移除，不是离开 `WALKABLE` 就移除。敌弹离玩家圆心超过 `rules.enemyShotMaxDist` 也移除。**唯一例外是回旋大肥鱼**，见下。

**回旋大肥鱼**：发射时 `ticksLeft = Math.round(range / outSpeed * 60)`、`hitsLeft = null`。去程飞满，或圆心碰到 `0..ARENA_WIDTH`、`0..ARENA_HEIGHT` 的边缘（位置夹回边上），就在当 tick 折返：`returning = true`，清空 `hitIds`，`ticksLeft = Math.round(maxReturnSec * 60)`。回程每 tick 朝玩家当前位置重算速度，圆心距玩家不超过 `catchRadius` 或 `ticksLeft` 用完时移除。它不会因为出界被移除。

**视野框**：以玩家圆心为中心的 `SIGHT_WIDTH × SIGHT_HEIGHT`，碰到 `0..ARENA_WIDTH`、`0..ARENA_HEIGHT` 就整体往里移，不缩小。敌人在不在框里按圆心算，含边界。
- 刷怪点取视野框和 `WALKABLE` 的交集，首次选点、换点和 Boss 都一样；换点的随机候选也只在交集里取。
- 框外的炮台和双子，`shotCooldownTicks` 照减，但最低停在 `Math.round(enemyHoldFireSec * 60)`（18），进框后从那里继续。已低于 18 时离框也退回 18，不保留余数。**只在 `move` 时这样处理**：换位的 `aim`、`dash` 期间 `shotCooldownTicks` 完全停住，在不在框里都不变，回到 `move` 后再按本条算。画面在 `0 < shotCooldownTicks ≤ 18` 时亮开火预备，所以框外停在 18 时也会亮，这时敌人多半在屏幕外。
- 框外的 Grok 停在 `move`，`actionTicks` 停在 1 继续追；双子只要有一只在框外，两只的 `swapCooldownTicks` 就停在 1。条件满足的那个 tick 立即开始。
- 已经开始的瞄准、冲锋和换位照常做完，不看视野框。
- 三类 Boss 按下文 v7 动态追击。

**Boss 冲锋与换位**：
- `aim` 开始时就写好 `dirX / dirY` 和 `dashSpeed`，并放一条 `telegraph`；`dash` 开始的 tick 移除它。Boss 死亡，或换位预警中死了一只，当 tick 移除。
- Grok 红线的长度按真实 tick 算：`Math.round(dashSec * 60) * dashSpeed / 60`，再按 `WALKABLE` 截断。`0.42s` 是 25 tick，所以是 `250px`。碰到边界停住，不沿边滑动。
- 换位速度 = 两只距离 ÷ 突进 tick 数，走完正好到对方原来的位置。两只重合时速度为 0，不得产生 `NaN`。
- `dash` 期间碰玩家按**这一 tick 走过的线段**判定，不能只看终点：换位一 tick 可能走 60px，只看终点会穿过玩家。
- Boss 不会被挤动；两只双子之间也互不推开。
- 双子的 `bossIndex` 按实际落地先后，定下后不变；同一 tick 落地时，先发 `spawn_warned` 的是 0 号。首发时间 `2.2s / 4.4s` 按它分配。换位期间 `shotCooldownTicks` 停住，`swapCooldownTicks` 照减。

**数据节点占点（KOTH，v3 新增）**：
- v7 无可用异区 POI 时的位置采样使用 `spawn` 随机流：在 `safeZone` 内采 `spawnCandidates`（12）个点，优先取距玩家 `∈ [spawnDistMin, spawnDistMax]`（`320..620`）的首个点，否则取距 `spawnDistIdeal`（`450`）最近者。
- 判定按玩家圆心到节点圆心距离 `≤ radius`（冲刺无敌期间经过同样计入）。
- 占满瞬间发放 4 项奖励：金币（8 枚，受 `goldDropPct` 影响、不受 `mobGoldMul` 压低）、经验（3 枚，总额 `round(xpNeed * 0.25)`）、即时回血（`heal = min(maxHp - hp, floor(maxHp * 0.20))`）、算力超频 `6.0s`（`overclockTicks = 360`）。
- 超频 Buff 不写回永久属性 `player.stats`：战斗伤害与攻速公式在 `overclockTicks > 0` 时临时叠加 `+25%` 伤害与 `+25%` 攻速；`StatsView` 展示当前生效值；波末进 `wave_sweep` 时清零。

**Gemini 双子三态循环（v3 新增）**：
- 从第 1 只双子落地起开始共享计时，顺序固定：`normal`（首轮 `4.0s`，后续 `3.0s`，最后 `1.0s` 置 `phaseCharging = true`）→ `god`（`6.0s`，`invulnerable = true`，`damageTakenMul = 0`）→ `burnout`（`5.5s`，`invulnerable = false`，`damageTakenMul = 1.5`）→ 回到 `normal`。两只存活双子状态完全同步，切态仅发一条 `boss_phase_changed`，计时不受视野框离框影响。
- `god` 期星弹：两只均存活时 7 颗（`14°` 间隔、弹速 `230`、单只冷却 `3.0s`），仅剩一只时降为 5 颗（单只冷却 `3.0s`）；进入 `god` 后第 `2.5s` 若两只均在视野框内且不在换位中，强制触发 1 次交叉换位。
- `god` 结束边界：若正处于 `action === "dash"`，等当前冲刺走完立刻切 `burnout`；若正处于 `action === "aim"`，立刻取消换位并移除 `gemini_swap` 预警线后切 `burnout`。
- `burnout` 期完全停火且不换位（`shotCooldownTicks` 停住不减），移速降为原速 `35%`（不做追赶加速），接触伤害仍按 `contactDamage` 生效。
- 命中 `invulnerable === true` 的目标时：弹丸按正常规则消耗 `hitsLeft` 并写入 `hitIds`（避免同一穿透弹连续多帧触发），但不扣血、不计 `damageByWeapon`、不发 `enemy_hit`；若该敌人 `immuneNotifyCooldownTicks === 0`，重置为 `Math.round(60 / immuneNotifyPerSec)`（20 tick）并发 `enemy_immune`。
- 命中 `damageTakenMul > 1` 的目标时：伤害按 `Math.round(damage * damageTakenMul)` 结算，并在 `enemy_hit` 中带 `vulnerable: true`。

**玩家受伤取哪一次**：同一 tick 多个来源伤害相同时，取来源实体编号最小的，保证结果确定。击退方向和 `player_hit` 都以这一次为准；只有它是弹丸时，那颗弹丸才移除，其余弹丸继续飞。

## 5. `types.ts`

类型的唯一来源是 [`game/src/contract/types.ts`](../../game/src/contract/types.ts)，只有主程能改。本文不再保留副本。

### v4 局外成长

依据 [第 2 批设计案 §3.3](../design/2026-12-28-v02-gameplay-upgrade.md)。这一批先对接成长，不调整战斗难度。以下新增字段在各岗接入前可省略。

1. 玩法程序在 `GameContent` 成对提供 `metaUpgrades`（六项 ID 见 `META_UPGRADE_IDS`，每项含名称、逐级价格和每级效果 `perRank`）和 `shardRules`。价格数组长度就是上限。真实入口缺任一表时不读写成长档，假引擎可使用预览表。
2. 主程在每次开局或重开时汇总等级，复制 `RunConfig.metaBonuses`（属性加法）、`metaStartGold`（开局金币）、`metaShardBonusPct`（结晶加成百分点）。省略等于零养成。玩法程序在初始化时加一次，按新生命上限满血开局。初始金币不算拾取。战斗内不再读档，模拟器可直接注入三项。
3. 引擎在胜利与阵亡都给出 `ResultView.shardsEarned` 和 `shardBreakdown`。明细分别是到达波次乘 perWave、击杀总数除以 killsPerShard 向下取整、占点数乘 perNode、三类 Boss 各自击杀数乘相应单价、胜利奖。双子逐只算，五波 GPT 项为零。将小计乘以 (100 + metaShardBonusPct) / 100 后四舍五入一次，bonus 是最终值减小计。八项相加等于实得。引擎不写存档。
4. `app/storage.ts` 管理 `token_rogue_meta_v1`。同一运行时每个 runId 只入账一次，暂停重开不发奖。洗点退回全部已花结晶，保留累计和局数。清档移除成长键，另写 `token_rogue_meta_v1:epoch` 标识清档代次，保留当前运行时的结算去重记录。假引擎、指定单波和截短局使用隔离内存。版本不符、损坏或读写失败时不白屏，非持久状态由 UI 明示。
5. UI 从 `GameUiProps.meta` 读取余额、存储状态、改造行和总加成，只在标题或结算页使用 `actions.buyMetaUpgrade(id)`、`refundMeta()`、二次确认后的 `clearMeta(true)`。未提供 meta 时隐藏入口。三项操作均返回 `Promise<boolean>`，UI 必须 await 并在等待时防重入，仅在失败时发 denied。app 负责成功购买、洗点和有效新结算的单次 `meta_buy`、`meta_refund`、`shards_earned`，清档不发成功音。

6. 正式档每次写入都在同源 Web Locks 独占锁内复读。清档代次变化、档案变成不支持的版本或待写内存与外部修改冲突时，状态为 `conflict`，拒绝旧页操作并提示刷新。普通跨页结算在最新余额上累加。八项明细必须齐全、均为非负安全整数且合计等于实得，拒绝后同一局可提交更正后的结果。运行时对未通过明细校验的同局快照等待有效更正，不重复发起无效事务。清除坏档同样核对标识、代次和确认时的原文，不豁免。
7. `persistent` 表示已持久化，`memory` 表示隔离预览。损坏或未知版本为 `invalid`。坏档仅在可辨认为 v1、有非空 writeId 且核对提交凭据通过时允许明确清除。无法解析、无标识坏档和未知版本保留原文，拒绝清除。存储或锁不可用为 `unavailable`，UI 持续提示本页变更可能丢失。清档失败返回 false，购买、洗点或结算在内存生效时返回 true。若已知原档且未被外部改写，下次取得锁并成功写入可恢复持久化。初始读档失败需刷新重试。本页收益随后随购买或洗点成功写盘时，将对应结算从 session 更新为 credited，不补发结算音。

8. `MetaView.settlement` 仅在当前运行时的本局结算发布，包含 `runId` 和 `status`。UI 以 `ResultView` 显示本局产出，另将 pending、credited、session、failed、cleared 分别显示为处理中、已入账、仅本页有效、未入账、已清档。重开后旧局可以完成合法入账，但不能发布到新局或触发新局提示音。正式入口仅持久入账发成功音，内存预览允许模拟成功音。
9. 浏览器在同源 Web Lock 内核对 IndexedDB 同名库的 revision/last 和 localStorage。正常状态只保存最近提交的随机 writeId 或清档代次，空串表示无标识。写入期间短暂记录一份用于核对的原文与代次。prepared 表示尚未获准写盘，只能在原文、代次及原标识一致时恢复原提交。writing 表示已经获准写盘，只能在目标原文、代次及目标标识完全一致时确认提交。清档目标必须同时满足新代次及成长键不存在。恢复只更新提交凭据，不重放操作、不发结算或提示音。
10. 缓存等待只用于核对，超时不构成回退证据。旧版裸 pending、未知凭据、writing 仅见旧值、代次与正文只写一半等情况均保留现场并拒绝写入。关闭其余游戏页，重新打开后由下一次操作在锁内重试。若仍冲突，请备份浏览器配置并联系维护者核对同源成长键、代次和 IndexedDB 记录。不得通过删标记、清档或按时间强行覆盖恢复。无标识坏档遗留的 prepared 也按此处理。带匹配标识的 v1 坏档可在 prepared 中断后重新确认清档。
11. 同源迁移脚本和未来版本必须取得相同的独占锁，并按同一协议更新代次、主键和 IndexedDB 提交凭据。只改主键的外部写入不具备互斥保证。同源 localStorage 主键删除、全清或代次改变事件一旦送达，旧页立即进入 conflict，即使读缓存仍是原值。无关键和 sessionStorage 事件不影响操作。排队及尚未修改主键的在途写入取消，只撤回自己在锁内登记的写入意图。已写入的值不回滚，提交期间发生冲突不报成功。重新打开页面后根据实际存档和提交凭据核对，协议内清档从新代次开始，协议外残留不匹配凭据时仍拒写。若外部写入绕过协议、缓存和事件均未更新，或恰在核对后替换主键，localStorage 无条件写入不能保证原子比较，禁止依赖此方式迁移。

### v5 八波、合规总裁和免责墙

以修订案 §3.4 和本批明确指令为准。W4 Grok、W6 Gemini 两只各 2400（覆盖旧表 4400）、W8 合规总裁 GPT。前两场击杀后继续计时。W8 击杀 GPT 或存活到时过波，沿用吸豆后结算，不进商店。其余难度候选未定，不随接口调整。分岗接入与预览见 [第 3 批任务单](../tasks/v02-batch3.md)。

- 内容表新增 `enemies.gpt_boss: GptBossDef`，两阶段参数按序放在 `phases`。所有 EnemyId 计数表初始化 gpt_boss 为 0。GPT 半血及以下由 `EnemyState.gptPhase` 1 转 2，永久生效，同 tick 发一次 `gpt_phase_changed`。致死一击直接死亡。GPT 不复用双子三态。动作使用 move / aim / rest，剩余 tick 读 actionTicks。弹丸沿用 enemy_orb，sourceEnemy 为 gpt_boss，enemy_fired 每轮一次。
- 60 Hz 下移动 192 tick，射击冷却 108 个移动 tick，离视野暂停开火。一阶段平行三弹，二阶段五弹张角 56°。站定预警 60 / 51 tick，交替 shield / intercept，首轮 shield。锁定后不改端点、前摇和本批数量。预警每段一条 gpt_wall，整批发一次 gpt_wall_warned。结束时撤预警，按原位生成 2 / 3 段（可减少），随后 rest 后撤 72 tick。半血切态不移动已锁定的预警。
- GameState.obstacles 是按生成顺序排列的实体墙，v5 初始化为空数组，兼容旧快照缺省为空。端点是端帽圆心，相距 160，radius 14，预警 width 28，实际外框 188×28。每段 650 HP，≤325 显示裂纹，寿命 480 tick，场上上限 5 / 6，超过先移除最老段。落地逐段发 obstacle_spawned，附独立初始快照及 telegraphId。武器受击发 obstacle_hit，武器致死命中先 hit 后 broken。非武器例外见 v6。obstacle_broken.reason 仅 destroyed 计拆墙并掉 2 金，其余 expired / replaced / boss_dead / wave_sweep 无奖励。Boss 死亡或吸豆同 tick 清掉预警和墙，墙不计敌人、击杀或经验。
- 玩家和杂兵沿胶囊法线解重叠，保留切向移动，不扣血。GPT 可穿墙。冲刺中无阻挡，穿过中心线发 obstacle_crossed，收招重叠沿最短法线推出。水炮、炮台弹撞墙扣血，消耗一次命中，不穿墙打背后目标。射线及敌弹穿透且不伤墙，回旋鱼穿透且每航段每墙最多伤一次。所有 hitIds 与实体全局 ID 共用去重。
- 每个端点距 WALKABLE 四边 ≥110，中心线段最短距离 ≥95（含同批，交叉距离为零）。每段至多试 8 次，失败少生，禁止无限重试。落地玩家距中心线 <36 时沿法线无伤推出，重合时选稳定法线。新节点圆心距现有墙线段 ≥160。节点候选不达标时重试，不强放。
- HUD 从 hud.bosses[].gptPhase 和 hud.obstacleCount 读取。结算 result.gptKills、wallsDestroyed 和 shardBreakdown.gpt，五波缺省为零，击杀 GPT 每只按 perGpt 结算，超时不补发。存档格式与入账校验不变。关键阶段及墙体出现、移除突破 15 Hz，沿用每帧一次末态通知，受击只发事件。

### v6 拾取 A+D 与三大 Boss 技能升级（第 4 批）

依据 [拾取 A+D、三大 Boss 升级与大地图再扩容方案](../design/2026-12-28-v02-pickup-boss-map-plan.md) 第 4 批范围，首版**全复用现有图集与渲染管线、零美术阻塞**，分岗并行清单见 [第 4 批任务单](../tasks/v02-batch4.md)。所有新增配置、状态、快照字段均以可选字段平滑演进，确保未合入玩法前现有 v5 单测零破坏。

- **非武器事件例外**：EMP 和过载电容只发各自范围事件，不发逐目标的 `enemy_hit`、`enemy_immune` 或 `obstacle_hit`，不得伪造 `weaponId` 或品阶。先按圆对墙胶囊（圆心至线段距离 ≤ 爆破半径 + 墙半径）结算墙，再结算敌人。致死照常发 `obstacle_broken(destroyed)`、`enemy_killed`，拆墙每段计一次并掉 2 金。新掉落从下个 tick 起参与拾取。拾取结束后统一判定过波，W8 击杀优先于同帧超时和阵亡。
- **快照**：`StatsView.empChargeEfficiencyPct` 为当前总加成百分点（最多 4 层，0..60），缺省隐藏。商店 statLines 只显示单件增量。护卫红叉以 `SpawnMarkerState.summonerId` 关联 GPT；`activeSkill` 依次取本体护卫预警 `gpt_summon`、本体墙充能 `gpt_wall_pulse`、原 `bossSkill`。飞斧在追击第 48 tick 预警并显示 `grok_wave`，第 96 tick 发射。二冲及重砸开始预警和释放时都须在视野内。
1. **拾取 A：算力充能 → 自动电磁脉冲（EMP）**：
   - 配置：`RulesDef.emp: EmpRulesDef`、`RulesDef.pickupRadiusCap`（软上限 `280px`）、`ItemDef.empChargeEfficiencyPct`（`big_magnet` `+15%`，最多 4 层即 `+60%`）。满能阈值按整数下取整：`empMax = Math.max(minChargeThreshold, Math.floor(chargeThreshold / (1 + Math.min(magnetMaxStacks, big_magnet) * magnetEfficiencyPct / 100)))`（0~4 层依次为 `20 / 17 / 15 / 13 / 12`）。脉冲半径：`baseRadius + Math.min(maxRadiusBonus, Math.floor(Math.max(0, effectivePickupRadius - 100) * pickupRadiusScale))`（`180..250px`）。
   - 状态：`PlayerState.empCharge / empMax / empCooldownTicks / empCooldownTotal / empWaveTriggers / empWaveCap / empRadius`；开波重置全部清零（`empCharge = 0`、`empCooldownTicks = 0`、`empWaveTriggers = 0`）。
   - 规则：仅 `phase === "playing"` 拾取普通 `xp / gold` 豆时每枚 `+1` 充能（`wave_sweep` 不充能，限时道具不计入普通充能）；内置冷却 `4.5s`（`270 tick`）期间及达到单波上限 `6` 次后不累积充能。满能瞬间清零不结转溢出，自动以主角为中心释放脉冲：伤害 `Math.round(baseDamage * wave.mobHpMul) * (1 + damagePct / 100)`（不吃暴击、不计 `damageByWeapon`；对 Boss `0.55×`、对免责墙 `1.0×`、尊重 `invulnerable` 与 `damageTakenMul`；致死照常发 `enemy_killed` 与 `obstacle_broken(destroyed)`），杂兵向外击退 `55px` 并沿 `WALKABLE` 与墙体钳位，Boss 免疫击退，**不清除敌弹**。发 `emp_triggered`。
2. **拾取 D：3 种限时战斗掉落物与单层护盾**：
   - 独立实体数组 `GameState.combatDrops: CombatDropState[]`（`CombatDropKind = "drop_heal" | "drop_shield" | "drop_bomb"`），与 `pickups` 分离，不参与 200 枚合并上限，不改动 `pickup_collected` 的 `"xp" | "gold"` 契约；同时为第 5 批小地图直读预留 O(2) 结构。
   - 刷出与寿命：配置 `RulesDef.combatDrops: CombatDropRulesDef`，全局冷却存在 `WaveRuntime.combatDropCooldownTicks`（`3.5s = 210 tick`），血量低于一半时冷却液、护盾、电容概率为 55% / 22.5% / 22.5%，恰好半血及以上为 40% / 30% / 30%。仅普通杂兵死亡按 `combat` 流判定（Boss 不滚此表），场上最多 `2` 个，落地发 `combat_drop_spawned`。地面寿命 `7.0s`（`420 tick`，`<= 120 tick` 加速闪烁），超时移除发 `combat_drop_expired(reason: "timeout")`；进入 `wave_sweep` 不吸引，直接移除并发 `combat_drop_expired(reason: "wave_sweep")`。
   - 拾取效果：受当前有效 `pickupRadius`（封顶 `280px`）吸引并以 `pickupFlySpeed` 飞向主角；拾取发 `combat_drop_collected`：
     - `drop_heal`（冷却液）：回复 `min(maxHp - hp, max(12, floor(maxHp * 0.15)))`；满血拾取时 `heal = 0`，若 EMP 未在冷却且未达本波上限，转赠 `+5` 充能（`empChargeGained`），若因此满能则当 tick 释放 EMP。
     - `drop_shield`（防火墙）：`player.shieldTicks = player.shieldTotal = 360`（`6.0s`，最多 1 层，重拾刷新时长）。主角受击且非冲刺/非无敌时，消耗护盾抵消整次伤害、移除触发弹丸、不计 `damageTaken`、施加常规 `hitInvulnSec` 与 `hitKnockback`，发 **`shield_blocked`**（代替 `player_hit`）。开波与 `wave_sweep` 规则：护盾在开波重置清零。
     - `drop_bomb`（过载电容）：以主角为中心半径 `220px` 非武器 AoE 爆破（伤害 `Math.round(70 * wave.mobHpMul) * (1 + damagePct / 100)`，Boss `0.5×`、免责墙 `1.0×`、杂兵击退 `70px`），并清除半径 `160px` 内全部敌方普通弹丸（`faction === "enemy"`），电容事件必填 `bombRadius`、`bombDamage`、`clearedBullets` 与 `hitCount`，零命中也显式传 0。消弹按弹心距离 ≤160px，星弹标记 `sourceEnemy: "gemini_twin"`。
3. **三大 Boss 新技能升级**：
   - **W4 暴走女王 Grok**（`GrokSkillsDef`）：`hp / maxHp <= 0.55` 置 `grokEnraged = true` 并发 `grok_enraged`（永久生效）。狂暴后每次冲锋落点不直接 `rest`，以 `0.65s` 红线发动第 2 段折返冲锋（`dashChainLeft`、`bossSkill: "grok_dash2"`），两冲后 `rest 0.9s`。隔次冲锋（狂暴后每轮二冲结尾）原地发动战斧重砸（`bossSkill: "grok_slam"`，`TelegraphState` 设 `kind: "grok_slam", shape: "circle", width: 270` 预警 `0.80s`），落地发 `boss_skill_triggered`，近身 `18` 伤并放射 `6`（狂暴 `8`）颗慢速 `enemy_orb`（`sourceEnemy: "grok_elite"`，速 `195`、伤 `12`）。狂暴追击满 `1.6s` 时发飞斧三连弧弹（`bossSkill: "grok_wave"`，`3` 颗 `r = 12`、张角 `50°`、速 `240`、伤 `15`）。
   - **W6 黑心双子 Gemini**（`GeminiSkillsDef`）：单只血量由 `2400` 回调至 **`3600`**（过渡期假引擎先行采用 `3600`，玩法合入后统一校验）。成神期分工：0 号（金）射 7 颗扇形，1 号（紫）每 `1.6s` 射 6 向旋转星环（每轮 `ringRotationStep` 偏转 `+30°`）；仅剩 1 只回退 5 星扇形。成神 `t = 2.5s` 强制星雷换位：预警 `0.95s`，换位沿线生成 `4` 颗 `GameState.starMines: StarMineState[]`（`0.5s` 后沿连线两侧法线各射 1 颗 `enemy_star`，速 `185`、伤 `14`，发 `star_mine_detonated`）。成神 `t = 4.0s` 触发陨星点名：`3` 个 `TelegraphState(kind: "twin_meteor", shape: "circle", width: 136)` 预警 `0.95s` 后落地 `16` 伤并发 `boss_skill_triggered`。
   - **W8 合规总裁 GPT**（`GptSkillsDef`）：
     - 条款脉冲引爆：场上已有 `>= 2` 段实体墙且进入筑墙前摇时，最老 `1` 段（P2 最老 `2` 段）墙设置 `ObstacleState.detonateTicks = detonateTotal = 54`（`0.90s`）并发 `obstacle_charge_started`；归零前未被打碎则沿两侧法线各射 `3` 颗 `enemy_orb`（速 `195`、伤 `14`）并以 `reason: "detonated"` 破墙（无金币与拆墙统计）；提前打碎则按 `destroyed` 消雷并正常掉 2 金。
     - 合规审查扫射：P1 每 `2` 轮 / P2 每轮触发，先放 `TelegraphState(kind: "gpt_audit_beam", sweepAngleRad: ±70°)` 预警 `0.95s`，随后在 `GameState.beams: BeamState[]` 写入扫射光束匀速扫过 `70°`（`1.1s`、长 `520px`、伤 `16`，冲刺无敌与护盾可挡，Boss 死亡或 `wave_sweep` 立即清空）。
     - 二阶段护卫召唤与 `v_clamp` 阵型：P2 切态瞬间及每 `14s` 刷 `2` 只带常规 `0.8s` 预警的护卫（1 `ad_turret` + 1 `fat_slime`，受 `maxAliveEnemies` 限制）并发 `boss_skill_triggered(skill: "gpt_summon")`; `WallFormation` 新增 `"v_clamp"`（V 字夹角墙），P2 按 `shield → intercept → v_clamp` 轮换。
4. **快照节流突破与第 5 批大地图预留**：
   - `app/driver.ts` 新增对 `emp_triggered`、`combat_drop_collected`、`shield_blocked`、`grok_enraged`、`boss_skill_warned`、`boss_skill_triggered`、`obstacle_charge_started` 的 15 Hz 突破刷新。护卫红叉全部消失当帧也刷新一次，让剩余墙充能提示立即接替。
   - **第 5 批（`3000 × 1900`）预留**：本批保持 `ARENA_WIDTH = 1800 / ARENA_HEIGHT = 1140` 不变；已在 `BossCatchUp` 预留可选 `speedPlayerMul`，且 `combatDrops` 与 `pickups` 独立分表，第 5 批接入小地图与动态追击时无需破坏本批接口。

### v7 大地图与轻量雷达（第 5 批）

按[扩图方案第 4 节](../design/2026-12-28-v02-pickup-boss-map-plan.md)和[第 5 批任务单](../tasks/v02-batch5.md)实施。v7 覆盖旧地图尺寸、选点、追击与远离处理。其余技能、结算和存档沿用 v6。新字段可选仅用于兼容旧内容和测试夹具，正式八波与第 5 批假场景须提供地图快照。

#### 坐标、区域与 POI

- 全部坐标以左上为原点，向右、向下为正，单位为逻辑像素。地图 3000×1900，开波中心 (1500,950)，WALKABLE 闭区间 [52,2948]×[68,1852]。镜头仍为 1200×760，中心 [600,2400]×[380,1520]。开波重置镜头，跟随沿用 24 / 60 / 0.1s，按真实玩家位置再夹一次偏差。黑边与震屏不参与 toArena。视野框 1080×640，触边整体平移。
- 正式画布工厂 createRenderer(arenaMap?: ArenaMapDef) 在挂载前接收本局只读地图配置。完整及单波入口传当前内容表的 arenaMap，假场景传 previewMap；旧表可省略参数。RenderFrame 不重复传静态地图。
- 游戏表提供 GameContent.arenaMap，含 hub、pois、nodeInset=180、poiMinDist=420、poiMaxDist=850、spawnLead=100、recycleDistance=1100、recycleTicks=180。hub 闭矩形优先，其余点按 x<1500 为西、y<950 为北分翼。中线等号归东、南。九点顺序及建议坐标见任务单，id 独立于展示名，未来事件按 id 绑定。
- 节点安全区由 WALKABLE 四边内缩 nodeInset，得 [232,2768]×[248,1672]。优先从安全区内、异区、距玩家 420..850（含端点）、离实体墙中心线 ≥160 的 POI 按表顺序筛选，非空用 spawn 流一次等概率选取，空集再走原有 12 点回退。所有候选被墙拒绝时下步重试，禁止强放。区域与 POI 无碰撞、无额外奖励。

#### 刷怪、追击与回收

- 首次及重选的红叉圆心必须在当前 sightBox ∩ WALKABLE。普通随机候选及 Boss 随机候选，静止用整个交集。普通移动用本步单位朝向 u；冲刺从起步至最后一个实际冲刺步（含 dashTicks 减至 0 的当步）用锁定 dashDir，松键或反向输入均不改变它。贴边仍按主动移动方向裁框，冲刺结束且停步或只有被动击退时不前移。对主动移动的步，每轴裁掉后沿 2×100×abs(u轴) 的宽度，正向提高下界，负向降低上界，使采样框中心沿 u 前移 100。只用于新红叉及压点重选的随机候选；普通豆、限时掉落、压力场景补充物仍使用完整交集。无新增随机抽样，不改开火视野、相机、节点和 GPT 两翼护卫的确定性选点。退路也不能小于 180 距离。
- spawn_warned 后锁定世界点，不追随视野，移出屏幕也保留。预警 48 tick，创建帧不扣。到期距玩家 <180 才允许重选，保留 id、enemyId 与 summonerId，发 spawn_relocated，重新预警完整 48 tick。恰好 180 可生成。不得静默改点，enemy_spawned 按最后一次预警坐标。沿用波末清理。广告炮台按本步玩家和炮台最终圆心判定，含相互挤开、墙修正和击退。最终出框当步不得发射或报 enemy_fired，每次离框均将不足 18 的余量恢复到 18，更长冷却正常递减至 18，回框从至少 18 开始，前 17 步不可开火，第 18 步最早可开火。
- 玩家位移和墙修正后、当步刷怪前，仅对已落地非 Boss（含 GPT 两种护卫）按中心距离累计 EnemyState.farTicks，缺省为 0。严格 >1100 加一，≤1100 当步归零。连续第 180 步直接移除，释放共享 maxAliveEnemies=60 的槽位，正常刷怪拍和护卫计时不变。沿用 v6 容量检查（存活实体与红叉共同计数）。不计击杀、不掉落、不发死亡或奖励事件、不补召，不回收 Boss、红叉、既有弹丸。不把回收当作击杀或清波。暂停不累计，压力夹具维持原密度。
- 三类 Boss 仅在正常追击移动且距玩家 >480 时使用 max(240, 玩家当前常规步速×1.15)，对应 catchUp.distance / speed / speedPlayerMul。基础步速计入局内外移速加成，不取整，不乘冲刺、击退或 Grok 狂暴倍率。≤480 走原行动表，换位、突进、前摇、休息和双子歇菜均保留原规则。

#### 小地图

- HudView.minimap 只含 width、height、hub、zone、player、bosses、node、drops。每次按值复制，世界点不做镜头偏移或插值。仅存活 Boss（id、enemyId、bossIndex），节点含 warning/active、无节点为 null，限时战斗掉落带 id 和 kind，消失即从下次快照移除。禁止复制完整实体、红叉、普通敌人、金币经验豆或全表。
- UI 沿用现有快照节流。沿用 156×100 逻辑坐标系，等比适配右侧留白；窄屏缩小并降低底色不透明度。按 x/width、y/height 投影，边缘点按半径内收，分区画 hub 外框及四条止于 hub 的中线。无字段隐藏。仅作指示，不转发点击或改变输入。正式画布继续独立绘制屏外 Boss 和节点方向，地图不取代箭头。

## 6. 变更办法

- 只有主程能改，改动单独提交，前缀 `feat`，并在下表加一行。
- 需要改接口的人写明场景、建议的类型、不改会怎样，交主程。等待期间先做不受影响的部分，不要自己加字段或用 `as any` 绕过。
- **只新增**（新事件、新字段）：小版本，如 v1.1，由主程通知受影响的会话。新增必填字段时，主程说明引擎、假引擎和表现层各要补什么。
- **改名、删除、改含义或改 tick 顺序**：大版本，如 v2，先向受影响的会话确认没有进行中的冲突改动。
- 规则或数值变化先改 Spec；如果只动数据表的值，不算契约变更。

| 版本 | 日期 | 内容 |
| --- | --- | --- |
| **v7** | 2026-12-28 | 扩图与五区 POI、minimap、刷怪前移、锁点和远离回收、动态追击。 |
| **v6** | 2026-12-28 | 第 4 批拾取 A+D（算力充能 EMP + 3 种限时战斗掉落 + 单层护盾）与三大 Boss 技能升级（Grok 二连冲/重砸/飞斧、Gemini 3600 血量回调/金紫分工/星雷换位/陨星、GPT 墙爆/审查扫射/护卫召唤/V 字墙）；预留第 5 批 `BossCatchUp.speedPlayerMul` 与独立 `combatDrops`。 |
| **v5** | 2026-12-28 | 八波、GPT 两阶段、胶囊墙、事件及结算。 |
| **v4.1** | 2026-12-28 | 改造操作异步返回，新增冲突态、代次保护和本局结算状态，成功音由 app 发送。 |
| **v4** | 2026-12-28 | 新增局外改造表、产出系数、开局加成、结晶明细、存档视图、操作和提示音。主程提供存档与假引擎，玩法、UI、音效按上节接入。 |
| v1 | 2026-12-27 | 首次冻结 |
| v1.1 | 2026-12-27 | 新增 `StatLineView` 与必填字段 `CardView.statLines`；开波重置补上回到场地中心与朝向；写明弹丸寿命、同伤害时取哪一次；第 7 节的规则由 Spec 定稿 |
| v1.2 | 2026-12-27 | 完整 5 波。新增必填字段：`EnemyState.bossIndex`、`WaveRuntime.clearReason`、`RunStats.killedBy`、`HudView.bosses[].index / name`、`UpgradeView.options[].valueText`、`ResultView.killedBy / clearReason`；新增类型 `WaveClearReason`。写明回旋鱼折返、Boss 冲锋判定、吸豆后的去向、射线结算时机。没有新增事件，没有改名或删除 |
| v1.1 补充 | 2026-12-27 | 只加说明，类型不变：掉落的 `radius` 恒为 0，不能用来决定画多大；`secondsPlayed` 向下取整 |
| v1.3 | 2026-12-27 | 新增必填字段 `enemy_hit.tier`，供画面按品阶区分命中特效。没有新增事件，没有改名或删除，不影响规则和数值 |
| **v2** | 2026-12-27 | 大地图。**改值**：`ARENA_WIDTH / HEIGHT` 改为 `1800 × 1140`，`WALKABLE` 同步，开波位置改为 `(900, 570)`。**改含义**：`ARENA_*` 不再等于屏幕大小；`toArena` 要算上镜头，画面外返回 `null`。新增常量 `VIEW_*`、`CAMERA`、`SIGHT_*`；新增 `BossCatchUp` 和可选字段 `grok_elite.catchUp`、`gemini_twin.catchUp`、`rules.enemyHoldFireSec`、`rules.enemyShotMaxDist`。事件、状态和快照没有变 |
| v2 补充 | 2026-12-27 | 上面四个可选字段的数据已填好，改为必填；写明框外开火倒计时已低于 18 时退回 18 |
| **v3** | 2026-12-28 | v0.2.0 第 1 批（数据节点占点 KOTH + Gemini 黑心双子成神/歇菜三态）。新增类型 `DataNodeRulesDef`、`WaveDataNodeDef`、`DataNodePhase`、`DataNodeState`、`HudDataNodeView`、`GeminiPhaseCycleDef`、`BossPhase`；在 `RulesDef / WaveDef / EnemyDef(gemini_twin) / GameState / PlayerState / EnemyState / RunStats / HudView` 新增对应可选字段（待 `data/` 与 `engine/` 补齐后再收敛为必填，确保现有 v2 单测零破坏）；`GameEvent` 新增 `node_warned / node_spawned / node_progress / node_left / node_captured / node_expired / boss_phase_changed / enemy_immune`，`enemy_hit` 新增可选 `vulnerable?: boolean`；假引擎与线框画面新增 `koth` 与 `gemini-cycle` 预览场景 |

v3 各方要补的：
- 主程（`contract/`、`app/`、`game/dev.html`）：已补齐契约 v3、假引擎 KOTH 与双子三态模拟、线框对照画面及 `scene=koth` / `scene=gemini-cycle` 预览。
- 玩法程序（`data/`、`engine/`、`sim/`）：按设计案第 3.1 / 3.2 节在 `data/` 补齐 `rules.dataNode`、`waves[].dataNode` 与 `enemies.gemini_twin.phaseCycle`（过渡血量每只 `2400`）；在 `engine/` 实现 KOTH 与双子三态并填齐所有 v3 状态/快照/事件字段，补齐对应单测并跑 1000 局模拟。
- 动作（`render/`）：消费 `state.dataNode`、`player.overclockTicks`、`EnemyState.bossPhase/invulnerable/phaseCharging` 及全部 v3 事件实现地面占点圈、进度弧、爆发光环、屏外青色箭头、双子无敌盾环/限频「免疫」飘字、歇菜抱袖冒烟眩晕与 `vulnerable` 破甲命中反馈；注意兼容 v2 可选字段未提供时的安全回退。
- UI（`ui/`）：消费 `hud.dataNode`、`hud.nodesCaptured`、`hud.overclockSecondsLeft / overclockDurationSec` 与 `hud.bosses[].bossPhase / bossPhaseSecondsLeft / invulnerable / damageTakenMul`，在 Boss 血条加形态徽章与倒计时、顶部安全区加 1.2s 切态/节点轻量横幅、HUD 加 6s 超频条；界面不拿事件，只读快照，注意兼容可选字段。
- 音效（`audio/`）：监听 `node_warned / node_spawned / node_progress / node_left / node_captured / node_expired / boss_phase_changed / enemy_immune` 与 `enemy_hit.vulnerable` 实现雷达提示、递升脉冲、占满和弦、成神蓄力/过载泄气、限频金属格挡与破甲命中层。

v1.2 各方要补的：假引擎、引擎和 UI 已补齐，`src/app/realEngine.test.ts` 检查引擎给出的真实值；美术用 `bossIndex` 区分双子配色。

v1.3 各方要补的：假引擎和引擎已补齐，`engine/weapons.test.ts` 检查四种武器报的都是发射时的品阶；美术 2.0 第 2 步用它区分命中特效。

v2 各方要补的：
- 假引擎、线框画面已补齐。线框镜头在 `src/app/dev/camera.ts`，可以对照，但 `render` 不能导入它。
- 玩法程序：已补齐，`engine/sight.test.ts` 检查视野框、停火、追赶和敌弹移除。
- 动作：已补齐，镜头在 `src/render/camera.ts`，Boss 灯光、边光和箭头在 `src/render/bossScene.ts`。
- UI、音效：不用改。

已接受的取舍：`getState()` 用活引用换性能，只靠类型约束只读；不提供直接设置状态的入口，边界用例用自定义 `GameContent` 或引擎内部测试工具构造。

## 7. 已由 Spec 定稿的规则

v1 时的 6 条临时口径已由主策写进 [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md)，一律以 Spec 为准，本节只作索引。目前没有待定的规则。

| # | 问题 | Spec 位置 | 对应字段或章节 | 灰盒是否用到（完整版全部用到） |
| --- | --- | --- | --- | --- |
| 1 | 水炮和炮台的弹丸能飞多远 | 5.2 弹丸飞行距离 | `maxTravel`：水炮 `420`，炮台弹 `320` | 水炮用到；炮台只录数据 |
| 2 | 杂兵掉落枚数 | 5.5 敌人细则 | `goldPieces: 1`；经验豆固定 1 枚，不设字段 | 是 |
| 3 | 每波起始位置与朝向 | 4.2 每波起始位置 | 第 2 节「开波重置」 | 只用到开局 |
| 4 | 玩家无敌时碰到敌方弹丸 | 4.3 | 第 4 节「玩家受伤取哪一次」 | 否 |
| 5 | 敌方弹丸能飞多远 | 5.5 敌人细则 | `maxTravel: null` | 否 |
| 6 | 红色射线爆破的小数 | 5.2 | `explosion.damageRatio` | 否 |

## v8 武器协同增量

[六槽分靶与四阶武器表](../design/2026-12-28-b6-weapons.md) 覆盖前文冲突处。v7 存量数据和旧事件可继续读取。新增可选字段用于分批接入，正式 v8 生产者按下列语义提供。武器 tier=4 显示橙，升级卡、价格与存档版本不变。

### 配置与快照

- `GameContent.weaponCoordination` 由应用注入，玩法层不得反向导入 data。塔半径 `turretRadius ?? 14` 仅选址用。角步为 360° / turretCandidates。成功才转一格，按槽独立累计，旧塔被替换前先虚拟移除；全堵保留原塔且不播部署。放置序号、组起点和轮换记录每局私有、逐波清除。草案固定间隔、固定轮换时长和槽角字段停用。
- 武器每阶 `pattern.lanes` 是同轮有序弹道数组。世界 +x 向右、+y 向下，角度顺时针为正，offset 沿主方向法线 (-sin, cos)，单位 px。蓝塔仅一发，按塔记录左右交替。分叉参数在 `pattern.branch`，橙束使用既有 explosion。damage 是单发或主束基础伤害。
- `SlotView` 和武器 `CardView` 共用 `form` 与 `nextForm`，由引擎产生独立快照。label 是形态名，description 给出单发伤害×数量、间隔和命中规则，回旋分程、射线分主副伤或爆破、塔分部署与射击。射线 projectileCount=0 仅说明无弹体，禁止显示“0 发”。满阶不提供 nextForm，道具两字段均缺省。UI 避免与 statLines 重复，旧版缺字段沿用旧布局。合并成功后以新槽快照为准，商店和 HUD 不推算收益或实伤。
- `GameState.weaponMounts` 按占用槽号升序，给出实际世界挂点、槽号、品阶及可选后坐量。整圈随逻辑 tick 转动，暂停冻结；挂点与玩家逻辑中心间可画短闪，无判定。蓝水炮偏移之外以玩家中心为原点，塔弹从塔心或实际偏移出发。不得延长射程、穿墙移位或用装饰弹模拟弹数。

### 轮次与事件

- 局内正整数 volleyId 逐轮递增，四类槽、部署和所有塔射击共用，不按槽或波重置。事件无 runId，消费者按最后一个 run_started.runId 划分命名空间。一次成功触发仅一个 weapon_fired，落塔也算；每座塔每轮仅一个 turret_fired。二者均携带 `volley`，部署与塔射击均写 turretId。放置的顶层 x/y 和 targetX/Y 同为实际塔位，targetId=null，shots 仅一条 deploy。塔射击与部署即便同 tick 也有各自轮号。
- `volley.tick` 取发射逻辑步，slot 为实际 0..5 槽号，targetId 为主靶。shots 按实际生成顺序从 shotIndex=0 连续编号，记录发射时世界坐标、初速度、实际锁定目标与瞄准点。projectileId 对应真实弹体，nominalDeg 用于回旋翼符号。射线 shots[0] 为主束，蓝紫分叉同为 ray，x/y 为主束命中点，targetId 和 targetX/Y 为每支真实终点，无目标不发空支。射线与部署速度为零。橙爆破保留 explosion 事件，不额外生成分叉。
- `ProjectileState.shot` 与 enemy_hit、enemy_immune、obstacle_hit、explosion 的 shot 按 slot / volleyId / shotIndex 关联，塔弹另带 turretId。主束先命中、再分叉或爆破。橙爆破沿用主束编号，分叉各自编号。回旋去回与穿透保留该弹身份，不能据此吞掉多次合法命中。暴击逐粒独立锁定，回旋整趟复用，副伤按主束暴击后取整值乘比例再取整，各目标独立应用免疫与易伤。EMP、电容不带武器身份。
- 瞬时事件不可持有活动实体引用。driver 按步拼接，空帧不重送，补帧不按槽折叠，成功重开清空上一局待交付队列和时间余量。暂停、波末和重开停止排队音效；同武器 50 ms 内主音最多两层，不按弹数触发。依 runId 与 volleyId 去重，不按回调次数计时。渲染使用状态绘制在途实体，仅按事件做发射闪光与射线，不补造已经消失的弹；不提高 HUD 刷新率。

### 选靶与时序

每组按最小实际槽号给首发基准延迟，组内有靶才以最短当前周期 Tmin 按 floor(j×Tmin/n) 起步。全组无靶且都就绪才取消相位，再见靶不重付组首延迟。以后按槽独立冷却，塔部署免攻速，无需敌人。部署先后按槽号，塔开火按塔 ID。仅在就绪且有靶时发射，不积攒。

先按槽选主靶，再按塔 ID 选主靶，最后分侧弹。距离或射线高血量排序，出场号破平；优先可伤、未饱和、未被同组或当步占用的目标，不足允许重复，全部饱和仍按原排序，只有一个可伤目标时全部射向它。侧翼角窗和单靶收束见设计 §2。每种武器轮换至组员都出手或最短周期届满，删除死亡和离开射程的记录。轮换与混装预估独立。预估按首碰非暴击取整值，蓝水炮预扣两粒，弹体携带 estimate 至首碰敌或墙、靶死亡、弹体销毁或到达 expiresTick。瞬时射线改读实际 HP，副伤、回程和后续穿透不预扣。选靶不抽随机数，不改变 HP。回旋出程横移不改变轴向行程，折返清空逐段命中集合，回程直追当前玩家。严禁以弹数直接扣血。
