# 灰盒任务单 · 主程（app 外壳与总装）

**先读**：[AGENTS.md](../../AGENTS.md) → [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md) 第 2、4、6 节 → [引擎接口契约](../contract/engine-contract.md)。

**开工条件**：Codex 的脚手架（任务 A）已提交，且主人通知开工（主人已批准）。总顺序见 [Codex 任务单](greybox-codex.md#总顺序)。只改 `game/src/app/`。

## 阶段 1：外壳与假引擎

美术、UI、音效在等这一步，先交能跑的最小版。此阶段不得导入 `engine` 和 `data`，不带参数时也用假引擎。

1. `fake/FakeEngine.ts`：实现契约的 `GameEngine`，按脚本产生假数据。它只服务画面，不必遵守全部规则，但要能展示：移动与冲刺、弹窗虫和红叉预警、水炮弹丸、命中与暴击、受伤、掉落吸附、波末吸豆、商店各种状态、胜利与阵亡。`battle` 场景里放一颗敌方弹丸供检查层级。事件要和状态一起产生，音效才有东西可响。商店卡要带契约 v1.1 的 `statLines`，文字按 Spec 5.4 手写；三种商店场景合起来要出现全部 4 种武器和至少 2 种道具，其中 `shop-full` 必须有数值行最多的卡（红阶射线、分身炮台，各 4 行）和两行的磁铁，供 UI 检查一屏放得下。
2. 网址参数：`?engine=fake` 用假引擎；再加 `&scene=battle|stress|sweep|shop|shop-full|shop-poor|victory|gameover` 直达对应画面。`stress` 为 60 只怪、150 颗弹丸、100 个掉落。
3. `driver.ts`：固定步长驱动、补步上限、插值、15Hz 界面节流、隐藏时暂停、分发事件。
4. `input.ts`：键盘、鼠标、冲刺边沿信号与屏蔽，`Esc` / `P` 暂停，战斗中拦截 `Space` 的按钮触发和页面滚动。
5. `App.tsx`：按契约连接 `createRenderer`、`GameUi`、`createSoundPlayer`，保存静音与跟随设置，首次点击时调用 `unlock`。

**验收 1**
- `npm run typecheck`、`npm test`、`npm run check:boundaries`、`npm run build` 全过；各 `scene` 打开后控制台零报错。
- **输入单测**（文件头写 `// @vitest-environment jsdom`）：指针在 HUD 上、弹窗上、画布外、窗口失焦时 `pointer` 均为 `null`；按下 `Space` 一次，不论该帧补 0、1 或 3 步，总共只有一个 step 的 `dash` 为 `true`；失焦后按键清空。
- **驱动单测**：模拟 60Hz、144Hz 各 10 秒，总步数都在 `600 ± 1`；一次卡顿 1 秒最多补 3 步；每个事件恰好分发一次。
- 交 Codex 盲审会话审查。

## 阶段 2：接入真引擎

**开工条件**：Codex 任务 B 已通过审查，美术、UI、音效的验收已完成。

1. 默认使用 `createEngine(gameContent)`，保留 `?engine=fake`。支持 `?seed=数字` 复现同一局。
2. 开局配置：`{ seed, lastWave: 1, shopAfterLastWave: true, levelUpEnabled: false }`。
3. 发现别人目录的问题，写明种子和复现步骤交给负责人，不顺手改。

**验收 2**：真浏览器里走通「开场 → 第 1 波 → 吸豆 → 商店购买、合并、刷新、卖出 → 完成 → 重开」和「阵亡 → 重开」，控制台零报错；重开后没有残留的怪、弹丸、飘字或震屏；开启自动跟随后把鼠标移到静音按钮上，小肥鱼停下，移回画布后继续；焦点停在按钮上时按 `Space` 只冲刺；[UI 任务单](greybox-ui.md)的一屏检查在真实商店里再过一次。

**交接**：附 `npm run dev` 的试玩地址和操作说明，供主人试玩并决定 `Space` 去留。
