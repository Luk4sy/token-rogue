# 第 4 批：拾取 A+D 与三大 Boss 技能升级并行任务单

接口与字段定义以 **[引擎接口契约 v6](../contract/engine-contract.md)** 和 [`game/src/contract/types.ts`](../../game/src/contract/types.ts) 为准；规则与数值目标以 [策划方案](../design/2026-12-28-v02-pickup-boss-map-plan.md) 为准。

本批坚持**首版 0 新美术贴图**（全部复用现有图集、粒子、激光与预警管线），四岗可基于本分支 `feat/v02-batch4-pickup-boss` 并行开工；第 5 批 `3000×1900` 大地图扩容暂不改 `ARENA_WIDTH/HEIGHT`，但已预留 `BossCatchUp.speedPlayerMul` 与独立 `combatDrops`。

## 各岗位并行接线清单

| 岗位 | 目录归属 | 本批核心接线项 | 过渡期兼容与注意 |
| --- | --- | --- | --- |
| **玩法** | `game/src/data/`、`game/src/engine/`、`game/sim/` | 1. `data/index.ts`：补 `rules.pickupRadiusCap: 280`、`rules.emp`、`rules.combatDrops`；`items.big_magnet` 调价 `24` 并填 `empChargeEfficiencyPct: 15`；`gemini_twin.hp` 由 `2400` 回调至 `3600`；补 `grok_elite.skills` / `gemini_twin.skills` / `gpt_boss.skills`。<br>2. `engine/`：实现 EMP 充能/ICD `4.5s`/单波上限 `6`/半径 `180..250`/磁铁阈值 `20..12`/杂兵击退；实现 3 种限时战斗掉落（`combatDrops`、全局冷却 `3.5s`、上限 `2`、寿命 `7s`、`wave_sweep` 淡出不回收、满血冷却液 `+5` 充能、6s 单层护盾 `shield_blocked`、电容爆破与半径 `160px` 消弹）；实现三大 Boss 全部新技能（Grok 半血二连冲+重砸+飞斧；Gemini 紫星环+成神星雷换位+陨星；GPT 墙脉冲引爆+审查扫射+P2 召唤与 `v_clamp`）。<br>3. `snapshot.ts`：填齐 `hud.emp`、`hud.shieldSecondsLeft/DurationSec`、`hud.combatDropCount`、`hud.bosses[].grokEnraged/activeSkill` 及 `big_magnet` 的「充能效率 +15%」数值行。<br>4. 补单测并跑双口径 `npm run sim` 校验 0 养成首局 20%～35% 通关率。 | 1. 严守 `pickup_collected` 仅用于 `xp / gold`，限时道具走 `combat_drop_*` 事件与 `state.combatDrops`。<br>2. EMP 与 `drop_bomb` 属非武器 AoE，不计 `damageByWeapon`、不吃暴击；摧毁免责墙仍按 `destroyed` 掉 2 金并计 `wallsDestroyed`。<br>3. 所有新增技能须遵守 `inSight` 视野框外不触发与 `0.80~0.95s` 危险预警。 |
| **动作** | `game/src/render/` | 1. **拾取 A+D**：监听 `emp_triggered` 画蓝白电弧扩散波（避开危险红）；读取 `state.combatDrops` 绘制 3 种限时道具（翠绿 `#34d399` 十字液滴 / 冰蓝 `#38bdf8` 六角盾 / 金琥珀 `#f59e0b` 闪电核，剩余 `<=120 tick` 加速闪烁）；读取 `player.shieldTicks > 0` 绘制主角冰蓝六角护盾环并响应 `shield_blocked` 破盾闪烁；响应 `combat_drop_collected(drop_bomb)` 绘制琥珀爆破与消弹波。<br>2. **三大 Boss**：支持 `TelegraphState.shape === "circle"`（`grok_slam`、`twin_meteor` 红边预警圆）与 `kind === "gpt_audit_beam"`（预警射线与扫射扇区）；渲染 `state.starMines`（星雷倒计时脉冲）与 `state.beams`（复用 `think_ray` 管线改危险橙红扫射光束）；读取 `ObstacleState.detonateTicks > 0` 给将自爆的老墙加红边充能预警，响应 `obstacle_broken(detonated)`；读取 `EnemyState.grokEnraged / bossSkill` 衔接女王狂暴红光与举斧重砸姿态。 | 1. 全部状态驱动（漏事件不得残留）。<br>2. 兼容 v5 缺省可选字段（`combatDrops ?? []`、`starMines ?? []`、`beams ?? []`）。<br>3. 首版 0 新贴图，全部复用现有图集与几何绘制。 |
| **UI** | `game/src/ui/` | 1. 读取 `hud.emp`：新增算力充能细条（充能进度 / ICD 冷却倒计时 / 达到 `capped` 显示「本波已满载」）。<br>2. 读取 `hud.shieldSecondsLeft / shieldDurationSec`：主角血条旁显示冰蓝护盾剩余秒数徽章。<br>3. Boss 血条与顶部轻量横幅适配 `bosses[].grokEnraged`（暴走女王狂暴标记）与 `bosses[].activeSkill`（重砸 / 星雷 / 陨星 / 条款引爆 / 审查扫射 / 护卫召唤短提示）。<br>4. 商店与属性页原样展示 `big_magnet` 新的 `statLines`（含充能效率），不自行算规则。 | 1. 只读 `UiSnapshot`，不拿事件、不写规则。<br>2. `hud.emp` / `shieldSecondsLeft` 缺省时安全隐藏，兼容旧快照。 |
| **音效** | `game/src/audio/` | 1. 拾取 A+D：监听 `emp_triggered`（电磁脉冲清场音）、`combat_drop_spawned`（轻提示）、`combat_drop_collected`（按 `drop_heal / drop_shield / drop_bomb` 区分回血、护盾生成、过载爆破消弹）、`shield_blocked`（清脆护盾格挡碎裂音）。<br>2. 三大 Boss：监听 `grok_enraged`（狂暴短吼）、`boss_skill_warned / boss_skill_triggered`（按 `grok_slam / grok_wave / twin_meteor / gpt_audit_beam / gpt_summon` 区分）、`star_mine_detonated`、`obstacle_charge_started` 与 `obstacle_broken(reason === "detonated")`（老墙充能脉冲自爆，不播放拆墙奖励金币音）。 | 1. 现有 `pickup_collected` 仅接收 `"xp" | "gold"`，无需破坏五声音阶连击逻辑。<br>2. 自动化单测一律静默 Mock `AudioContext`。 |
| **主程** | `game/src/contract/`、`game/src/app/` | 已冻结契约 v6、驱动 15 Hz 突破、开发面板/线框渲染与假引擎全部第 4 批预览场景及回归测试。 | 磁铁基价 24，角色商店系数 0.8，实付 19。真假快照用 `stats.empChargeEfficiencyPct` 传当前总效率。双子每只 3600。 |

## 预览场景清单（供动作 / UI / 音效并行联调）

从 `dev.html` 或 `index.html` 进入（下列场景均默认线框，包括 `grok`、`gemini-cycle`，加 `&view=art` 或 `&view=pixi` 切换正式画面）：

- **拾取 A+D**：`?scene=pickup-emp&panel=1&seed=3` — 集中刷普通豆快速触发 EMP、展示 ICD 与单波上限，循环刷 3 种限时战斗道具（冷却液 / 防火墙 / 过载电容）与敌弹，方便验收满血 `+5` 充能、6s 护盾格挡、爆破消弹与超时闪烁过期。
- **W4 Grok 常规 / 狂暴**：`?scene=grok&panel=1&seed=3`（单冲 + 隔次战斧重砸） / `?scene=grok-rage&panel=1&seed=3`（55% 狂暴、二段折返连冲、8 碎裂重砸与飞斧三连弧弹）。
- **W6 Gemini 双子（3600 HP + 新技能）**：`?scene=gemini-cycle&panel=1&seed=3` — 0 号金扇形 + 1 号紫旋转星环、成神 `2.5s` 星雷连线换位（4 颗星雷 `0.5s` 后正交喷弹）、成神 `4.0s` 三连陨星锁定点名。
- **W8 GPT 常规 / 二阶段**：`?scene=gpt&panel=1&seed=3`（条款脉冲引爆最老 1 段墙 + 每 2 轮合规审查扫射） / `?scene=gpt-rage&panel=1&seed=3`（引爆最老 2 段墙 + 每轮扫射 + 护卫召唤 + `v_clamp` V 字夹角墙）。
