# 灰盒任务单 · Codex（脚手架与引擎）

**先读**：[AGENTS.md](../../AGENTS.md) → [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md) 第 4、5 节 → [引擎接口契约](../contract/engine-contract.md)。

**开工条件**：已满足（契约 v1.1 已冻结，主人已批准开工）。规则一律以 Spec 为准，契约第 7 节的临时口径已作废；再遇到没写清的地方，按 AGENTS.md 退回主策。

**契约已升到 v1.1**：主程已把 `game/src/contract/types.ts` 同步好。做任务 B 前先把 `main` 合进自己的分支，不用重新提取。

## 总顺序

| 步 | 谁 | 做什么 | 等谁 |
| --- | --- | --- | --- |
| 0 | 主程 | 审查并冻结契约 | — |
| 1 | **Codex** | 任务 A：搭 `game/` 脚手架并提交 | 步 0，主人通知 |
| 2 | **Codex** | 任务 B：引擎 | 步 1 |
| 2 | 主程 | [app 外壳与假引擎](greybox-lead.md) | 步 1 |
| 3 | [美术](greybox-art.md)、[UI](greybox-ui.md)、[音效](greybox-audio.md) 并行 | 用假引擎各做各的，互不等待，也不等真引擎 | 步 2 的主程部分 |
| 4 | 主程、Codex 盲审新会话 | 主程审引擎；盲审看引擎和 `app/` | 步 2 |
| 5 | 主程 | 接入真引擎，整体验收 | 步 3、4 |
| 6 | 主人 | 试玩，决定 `Space` 冲刺去留与是否继续 | 步 5 |

## 任务 A：脚手架

> **已完成并合入 `main`**（`85537a5`，主程已审）。以下留作记录；第 2 步的提取命令不再适用，类型以 `types.ts` 为准。

1. 建 `game/`：Vite、TypeScript（编译选项见契约第 1 节）、React、PixiJS v8、Vitest，另装 `jsdom` 与 `@testing-library/react` 供输入和界面测试使用（按文件开启，默认环境为 node）。装依赖走代理，提交 lockfile。`typecheck` 要覆盖 `src`、`sim` 和测试文件。
2. 从契约原样提取类型，不得手改（在仓库根目录运行）：
   ```sh
   awk '/<!-- types:start -->/{f=1;next} /<!-- types:end -->/{f=0} f && !/^```/' \
     docs/contract/engine-contract.md > game/src/contract/types.ts
   ```
3. 建好契约第 1 节的目录，空目录放 `.gitkeep`。`render`、`ui`、`audio` 各放一个符合契约导出名和类型的空实现入口，让 `app` 从第一天起就能通过类型检查。`src/app/main.tsx` 只渲染一行占位文字，`index.html` 指向它。
4. `package.json` 提供脚本：`dev`、`build`、`typecheck`、`test`、`check:boundaries`、`sim`。`sim` 此时可以只打印「未实现」。`test` 至少有一个真实用例（建议测边界检查脚本），因为 Vitest 没有用例时会以 1 退出。
5. `game/scripts/check-boundaries`：检查契约第 1 节的导入限制和 `engine / data / sim` 的禁用 API，违规时非零退出。用 TypeScript 语法树判断，注释和字符串里的字样不算；测试文件的例外见契约。
6. 单独提交并立即交接，主程在等这一步。

**验收 A**：在 `game/` 下 `npm ci`、`npm run typecheck`、`npm run build`、`npm test`、`npm run check:boundaries` 全部退出码 0；临时在 `src/engine/` 写一行 `Math.random()` 时 `check:boundaries` 必须失败，在 `src/render/` 导入 `engine` 时也必须失败（验证后删掉）；`git status` 无未忽略的产物。

## 任务 B：灰盒引擎

**范围**
- `src/data/index.ts` 导出 `gameContent`：录入 4 种武器、6 种道具、升级池、规则常量、第 1 波、弹窗虫。类型要求齐全的其他敌人也按 Spec 录入。`waves` 只录第 1 波。
- `src/engine/index.ts` 导出 `createEngine`，完整实现契约里的 `GameEngine`。
- 战斗：移动、鼠标目标、冲刺、受伤与无敌、刷怪预警与改点、弹窗虫、`whale_gun` 开火与命中、掉落吸附、波末吸豆。
- 商店：8 折、发牌、刷新、购买、满槽直购升阶、合并、一键合并、卖出、最后一把禁卖，4 种武器和 6 种道具都能买。每张卡按 Spec 5.4 和契约第 4 节给出描述与 `statLines`，4 种武器的四个品阶和 6 种道具都要有。
- 灰盒流程：`title → playing → wave_sweep → shop → victory`，以及 `gameover`、`paused`、重开。
- `sim/`：无头跑第 1 波的脚本。`package.json` 的 `sim` 脚本目前只打印「未实现」，由 Codex 改成真实入口；运行 TypeScript 如需加一个开发依赖也可以加，连同 lockfile 提交并在交接里写明。`package.json` 的其他内容仍归主程。

**不做**
- 第 2～5 波、其余敌人行为、Grok、双子。
- `think_ray`、`boom_whale`、`mini_turret` 的开火行为：能买能合并，灰盒里没有第二场战斗，用不上。
- 升级三选一（`levelUpEnabled: false`），但等级和经验要累计。发 `choose_upgrade` 返回 `wrong_phase`。
- 任何画面、音效、界面；不改契约和 Spec。

**验收 B**（`npm run typecheck && npm test && npm run check:boundaries && npm run build` 全过，且单测至少覆盖）

需要特殊条件时，用自定义 `GameContent` 构造（如接触伤害设为 0、主角自带 `goldDropPct: 15`、起始六把武器），做不到的再用引擎内部测试工具。用例 4 可先跑一遍得到致命伤发生的 tick，再把波次时长设成这个 tick。

| # | 用例 | 预期 |
| --- | --- | --- |
| 1 | 同种子、同输入序列跑两次完整灰盒 | 状态与事件逐字段相同 |
| 2 | 同种子，商店多刷新几次 | `rng.spawn`、`rng.combat` 不变 |
| 3 | 第 1 波不受伤撑满 | 恰好 1500 个 `playing` tick 后进入 `wave_sweep`，54 个 tick 后进入 `shop` |
| 4 | 同一 tick 倒计时归零且受到致命伤 | 进入 `wave_sweep`，血量为 1，不出现 `gameover` |
| 5 | 波末 | `wave_cleared` 只出现一次；场上掉落全部入账且总额精确相等 |
| 6 | 1000 个种子各跑完整第 1 波、边跑边走位 | 每个 `enemy_spawned` 事件的坐标与该 tick 玩家位置距离 ≥ 180 |
| 7 | 玩家走进预警点 | 触发 `spawn_relocated`，并重新预警 48 tick |
| 8 | 白色水炮打两只重叠的怪 | 只伤害第一只 |
| 9 | 经验 | Lv1→6 所需依次为 `14 / 28 / 45 / 64 / 84`；一次获得 42 经验连升 2 级 |
| 10 | 价格 | 武器实付与卖出价等于 Spec 5.2 表；连续刷新实付 `8 / 11 / 14 / 18` |
| 11 | 满槽购买 | 有同款同阶时原地升阶、不连锁；没有时返回 `slots_full`；红武返回 `slots_full`，不产生 5 阶 |
| 12 | 合并两把红武 | `max_tier`，状态不变 |
| 13 | 只剩一把武器时卖出 | `last_weapon` |
| 14 | 契约第 4 节表里每一种拒绝 | 原因与表一致，状态与随机流完全不变 |
| 15 | 移速 | 一双跑鞋 `250.8`，两双 `281.6`（误差 ≤ 1e-6） |
| 16 | 磁铁 | 1 个磁铁下连杀 20 只弹窗虫，金币总额为 `69` |
| 17 | 从 `paused`、`gameover`、`victory`（买过、合并过之后）重开；`playing`、`wave_sweep`、`shop` 中发 `start_run` 返回 `wrong_phase` | 除 `runId`、`config` 和由种子决定的部分外，与全新引擎开局一致 |
| 18 | 快照 | 无可见变化时两次 `getUiSnapshot()` 返回同一引用；旧快照不被后续操作改动；三种 `Block` 字段等于实际发操作得到的原因 |
| 19 | `getState()` | `JSON.parse(JSON.stringify(x))` 与原值深度相等（`-0` 视同 `0`，Vitest 的 `toEqual` 会区分两者，比较前先归一） |
| 20 | 掉落在场地最远角时波末吸豆 | 54 tick 内全部飞到玩家处，总额不变 |
| 21 | 商店卡 `statLines` | 4 种武器 × 4 阶和 6 种道具的标签、文字、顺序与 Spec 5.4 一致：蓝阶射线冷却为 `1s`，只有红阶射线有「爆破 `50%，半径 70`」，磁铁为两行；买过加成道具后数值行不变；改动注入的内容表后文字随之改变 |
| 22 | 白色水炮不命中任何目标 | 存在 59 tick 后消失（`420 / 430 × 60` 取整），之后不再造成伤害 |

**模拟**：`npm run sim -- --seeds 1000` 输出第 1 波的存活率、击杀率、金币和经验的中位数与 P10/P90，至少两种走位机器人。对照 Spec 5.6 的第 1 波目标（金币中位数 75～95，击杀率 75%～95%）**如实报告，不为达标改数值**；不达标不算任务失败，由主策处理。

**交接**：按 AGENTS.md 格式，附测试输出和模拟结果，交主程审查。
