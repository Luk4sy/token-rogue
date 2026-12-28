# AGENTS.md：《Token Rogue：国模战斗爽》协作说明

所有会话（主策、主程、Codex、美术、动作、UI、音效）开工前先读本文件。全程中文。

## 现行文档

| 文档 | 作用 | 负责人 |
| --- | --- | --- |
| [玩法规则与数值 Spec](docs/superpowers/specs/2026-12-26-mvp-tech-design.md) | 规则和数值的**唯一基准** | 主策 |
| [策划案](大肥鱼战斗爽-策划案.md) | 一页看懂范围与方向；与 Spec 冲突时以 Spec 为准 | 主策 |
| [引擎接口契约](docs/contract/engine-contract.md) | 模块边界、`types.ts`、步长、随机数、事件。**v2 已冻结**，变更办法见其第 6 节 | 主程 |
| 完整 5 波任务单：[总览](docs/tasks/mvp-overview.md) / [玩法程序](docs/tasks/mvp-gameplay.md) / [美术](docs/tasks/mvp-art.md) / [UI](docs/tasks/mvp-ui.md) / [音效](docs/tasks/mvp-audio.md) | 功能已完成；预览场景和性能口径仍以总览为准 | 主程 |
| [美术总清单](docs/design/2026-12-27-art-checklist.md) | 机房水族馆风格的 41 项美术：做成什么样、何时触发、怎么验收 | 主策 |
| [美术 2.0 任务单](docs/tasks/art-v2.md) | **当前阶段**：分 10 批的顺序、技术做法、素材规格、页面背景接法 | 主程 |
| [版本控制与 CI/CD 规范](docs/workflow/version-control-and-cicd.md) | `main` 保护、PR 合并、分支/提交规范、版本标签与 GitHub Actions 流水线 | 主程 |
| `docs/tasks/greybox-*.md` | 灰盒阶段的任务单，已完成，只作记录 | 主程 |

只供参考、不得当作基准：两份 `大肥鱼战斗爽-*.html`（手感原型与蓝图快照）。`archive/` 是停用的旧方案，不要取用其中内容。

## 岗位与目录归属

当前按主人定案的**方案 A** 分工执行。主策和主程是**两个独立会话**，不得由同一会话兼任；写代码的会话不得自审。

| 岗位 | 模型 / 会话 | 负责 | 不做 |
| --- | --- | --- | --- |
| **主策** | Antigravity / Gemini（独立会话） | Spec、策划案：规则、数值目标、文案 | 不写代码，不定接口 |
| **主程** | Antigravity / Gemini（独立会话） | `docs/contract/`、`docs/tasks/`、`docs/workflow/`、`.github/`、`game/src/contract/`、`game/src/app/`（驱动、输入、假引擎、总装）、`game/` 根目录工程配置与 `game/scripts/`、根目录 `开始试玩.command` / `.gitignore` / 本文件；审玩法程序与合并把关 | 不擅自改玩法规则；不审自己写的代码，交 Codex 盲审 |
| **UI** | Antigravity / Gemini | `game/src/ui/`：HUD、商店、弹窗、布局与交互反馈 | 不改契约，不在界面里算规则 |
| **音效** | Antigravity / Gemini | `game/src/audio/`、`game/public/audio/`（需要音频文件时）：音效、音乐、混音 | 不改契约 |
| **玩法程序** | Codex | `game/src/engine/`、`game/src/data/`、`game/sim/`、对应单元测试 | 不改契约、不碰表现层 |
| **美术** | Codex（分支 `role/art` 或任务分支，只出图） | `concepts/`、`game/public/assets/`：只出图，包括角色、怪物、场景、战斗特效、页面背景图，附锚点和导出脚本 | 不写画面代码 |
| **动作** | Codex（分支 `role/motion` 或任务分支） | `game/src/render/`：画面代码，包括人物和怪物的动作、战斗特效、场景接入 | 不改契约，不影响判定，不改图，不审自己的代码 |
| **Codex 盲审** | Codex（另开独立新会话） | 只看 Spec、契约、PR 变更和代码找问题（重点盲审动作、主程代码及关键改动），不看实现者说明 | 不直接改代码 |

`game/` 脚手架由 Codex 一次性搭好，包括各目录的占位入口；那次提交之后，各目录归上表的负责人。

**美术、动作、UI、音效的交界**

| 内容 | 归谁 |
| --- | --- |
| 画布里的一切：伤害飘字、判定点、红叉与冲锋预警、闪白、粒子、震屏、鼠标坐标换算 | 动作写代码，美术出图 |
| 画布外的一切：血条、经验条、Boss 血条、金币、倒计时、按钮、弹窗、开场与结算页 | UI |
| 界面里要用的图片素材 | 美术出图放 `game/public/assets/`，UI 只引用；页面背景见[任务单](docs/tasks/art-v2.md#页面背景怎么接) |
| 武器和道具的图标、名称、描述 | 来自快照（数据表归玩法程序，文案归主策），UI 只显示 |
| 按钮点击声、操作被拒声 | UI 决定何时发，音效决定怎么响 |
| 战斗、购买、合并、升级的声音 | 音效按引擎事件触发，UI 和动作不插手 |
| 静音按钮 / 静音效果 | UI / 音效；设置由主程的 `app/` 保存 |
| 键盘、鼠标、冲刺输入，暂停快捷键，`Space` 防误触 | 主程（`app/input.ts`） |

## 协作规矩

1. **一个目录只有一个负责人**。需要别人目录里的改动时，提出来，不要顺手改。
2. **改接口必须经过主程**。需要新字段时写明场景和建议的类型，由主程提交。
3. **规则有歧义或做不了，退回主策**。其他会话都不自行决定玩法。急需推进时可按最接近 Spec 的理解先做，并在交接里标出。
4. **写代码的会话不审自己的代码**。
5. **数值只写在 `game/src/data/`**，来自 Spec。模拟得出的调整建议交主策，Spec 改了再改数据表。
6. **结论要有依据**。没跑过的写「未验证」；纸面估算不能写成结论。

## Git

完整规范见 [版本控制与 CI/CD 规范](docs/workflow/version-control-and-cicd.md)。要点如下：

- 远程仓库：`Luk4sy/token-rogue`。禁止直接向 `main` 推送，所有改动均从 `origin/main` 切出分支（`role/<岗位>` / `feat/<名>` / `fix/<名>`）并通过 PR 合并。
- 几个会话共用工作区或 worktree 时：先 `git status`，只暂存并提交自己的文件，`git commit -m "…" -- <路径>`。禁止 `git add -A`、`git add .`、`git reset --hard`、`git checkout .`、改写已推送历史。
- 所有 worktree 共享同一个 `git stash`：暂存半成品统一使用 WIP 提交，**禁止使用 `git stash`（尤其是裸 `git stash pop / drop / clear`）**；如历史已有自己的 stash 条目需恢复，仅允许用 `git stash apply <sha>` 精确恢复。
- 小步提交，每次提交都能通过类型检查和测试。提交说明用中文，前缀 `feat / fix / docs / art / chore / refactor`。
- 禁止提交超过 20 MB 的单文件，禁止新增 `.mp4` / `.mov` 验收录屏（改用 PR 附件或外链）。不删除历史素材和文档；要停用的移入 `archive/`。密钥不入库。
- 工作区里会有别人写到一半的文件，检查报错时只处理自己目录的。交接前的验收以自己的提交为准：`git worktree add --detach <系统临时目录> HEAD`，在那里 `npm ci` 后跑，跑完 `git worktree remove`。

## 环境

- 所有命令行联网操作（`git`、`gh`、`npm` 等）必须走代理：`HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890 <命令>`。
- 后台自动化与脚本检查**严禁发声**，默认不启动真机发声的音效测试（`npm test` 里的音效单测已使用静默 Mock `AudioContext`）。
- 路径含中文，命令里要加引号。

## 交接格式

```text
【做了什么】一两句话
【提交】哈希 + 说明
【文件】新增 / 修改
【验收】逐条列出命令和真实结果；失败的贴输出
【与 Spec 或契约的出入】没有就写「无」
【需要谁做什么】主策 / 主程 / 主人 / 其他会话
【未做或未验证】不能省略
```
