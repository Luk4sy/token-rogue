# AGENTS.md：《大肥鱼战斗爽》协作说明

所有会话（Claude / Codex / Gemini）开工前先读本文件。全程中文。

## 现行文档

| 文档 | 作用 | 负责人 |
| --- | --- | --- |
| [玩法规则与数值 Spec](docs/superpowers/specs/2026-12-26-mvp-tech-design.md) | 规则和数值的**唯一基准** | 主策 |
| [策划案](大肥鱼战斗爽-策划案.md) | 一页看懂范围与方向；与 Spec 冲突时以 Spec 为准 | 主策 |
| [引擎接口契约](docs/contract/engine-contract.md) | 模块边界、`types.ts`、步长、随机数、事件。**当前为草案，未冻结** | 主程 |
| [灰盒任务单 · Codex](docs/tasks/greybox-codex.md) / [灰盒任务单 · Gemini](docs/tasks/greybox-gemini.md) | 当前阶段要做的事 | 主程 |

只供参考、不得当作基准：两份 `大肥鱼战斗爽-*.html`（手感原型与蓝图快照）。`archive/` 是停用的旧方案，不要取用其中内容。

## 岗位与目录归属

主策和主程是**两个独立的 Claude 会话**，不得由同一会话兼任。

| 岗位 | 负责 | 不做 |
| --- | --- | --- |
| **主策**（Claude 会话 A） | Spec、策划案：规则、数值目标、文案 | 不写代码，不定接口 |
| **主程**（Claude 会话 B） | `docs/contract/`、`docs/tasks/`、`game/src/contract/`、`game/` 根目录工程配置与 `game/scripts/`、本文件；审 Codex 的引擎；合并把关 | 不擅自改玩法规则 |
| **Codex** | `game/src/engine/`、`game/src/data/`、`game/sim/`、对应单元测试 | 不改契约、不碰表现层 |
| **Codex 盲审**（另开新会话） | 只看 Spec、契约和代码找问题，不看实现者的说明 | 不直接改代码 |
| **Gemini** | `game/src/render/`、`game/src/ui/`、`game/src/audio/`、`game/src/app/`、`game/public/`、画面验收 | 不改契约，不在界面里算规则 |

`game/` 脚手架由 Codex 一次性搭好；那次提交之后，工程配置归主程，`src/app/` 归 Gemini。

## 协作规矩

1. **一个目录只有一个负责人**。需要别人目录里的改动时，提出来，不要顺手改。
2. **改接口必须经过主程**。需要新字段时写明场景和建议的类型，由主程提交。
3. **规则有歧义或做不了，退回主策**。主程、Codex、Gemini 都不自行决定玩法。急需推进时可按最接近 Spec 的理解先做，并在交接里标出。
4. **写代码的会话不审自己的代码**。
5. **数值只写在 `game/src/data/`**，来自 Spec。模拟得出的调整建议交主策，Spec 改了再改数据表。
6. **结论要有依据**。没跑过的写「未验证」；纸面估算不能写成结论。

## Git

- 仅本地仓库，**不建远程、不 push**。
- 几个会话共用一个工作区：先 `git status`，只暂存并提交自己的文件，`git commit -m "…" -- <路径>`。禁止 `git add -A`、`git add .`、`git stash`、`git reset --hard`、`git checkout .`、改写历史。
- 小步提交，每次提交都能通过类型检查和测试。
- 提交说明用中文，前缀 `feat / fix / docs / test / chore / data`。
- 不删除素材和文档；要停用的移入 `archive/`。密钥不入库。

## 环境

- 命令行联网必须走代理：`HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890 <命令>`。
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
