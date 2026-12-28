# 版本控制与 CI/CD 规范

本文档适用于《Token Rogue：国模战斗爽》（`Luk4sy/token-rogue`）的所有协作会话与开发者，配合根目录 [AGENTS.md](../../AGENTS.md) 执行。

## 1. `main` 分支保护与 PR 合并要求

- **`main` 为受保护主干**：禁止任何角色直接向 `main` 推送提交（含强制推送与删除分支）。
- **所有变更必须走 Pull Request**：从最新 `origin/main` 拉出工作分支开发，提交 PR 合并进 `main`。
- **合并前必须满足**：
  1. 云端 CI 全部检查通过（`verify` 与 `repo-hygiene` 全绿）。
  2. 遵守「写代码的会话不审自己的代码」原则，完成独立审查（例如由 Codex 盲审动作、主程代码及关键改动）。
  3. 仅改动本岗位归属目录；跨目录或契约变更须经主程把关。
  4. 由主程确认后执行合并。

## 2. 分支命名规范

所有开发分支均从 `origin/main` 切出：

| 前缀 | 用途 | 示例 |
| --- | --- | --- |
| `role/<岗位>` | 长期岗位工作树分支（按需同步 `main`） | `role/lead`、`role/art`、`role/motion`、`role/ui`、`role/audio`、`role/gameplay`、`role/design` |
| `feat/<名>` | 新功能、新流程、阶段性特性 | `feat/vcs-and-cicd`、`feat/wave-preview` |
| `fix/<名>` | 缺陷修复、构建或测试修复 | `fix/boss-telegraph-offset`、`fix/linux-path` |

## 3. 提交信息规范

提交说明使用简明中文，统一采用以下前缀：

| 前缀 | 适用场景 |
| --- | --- |
| `feat` | 新功能、新玩法、新流程或新流水线 |
| `fix` | 修复 Bug、测试失败、跨平台或构建问题 |
| `docs` | 文档、策划案、规范、README 与注释更新 |
| `art` | 美术素材、概念图、贴图、锚点与导出产物 |
| `chore` | 工程配置、依赖更新、ignore 规则、杂项维护 |
| `refactor` | 不改变外部行为的代码重构与结构整理 |

补充要求：
- 小步提交，每次提交尽量保持 `typecheck` / `check:boundaries` / `test` 可通过。
- 共用工作区时仅精确暂存自己的文件（`git commit -m "…" -- <路径>`），禁止 `git add -A`、`git add .`、`git reset --hard`、`git checkout .` 与改写已推送历史。
- 每个 worktree 共用同一个 `git stash`，如需暂存半成品优先用 WIP 提交，禁止运行裸 `git stash pop / drop / clear`。

## 4. 语义化版本标签与发布流程

版本号遵循语义化版本（SemVer）：`v<主版本>.<次版本>.<修订号>[-后缀]`。

- **当前基线**：`v0.1.0-mvp`（5 波完整闭环 + 机房水族馆美术 2.0 首个可玩里程碑）。
- **后续演进示例**：
  - `v0.2.0`：新增玩法内容、系统或阶段性功能（次版本递增）。
  - `v0.2.1`：线上缺陷修复、手感微调或构建修复（修订号递增）。
- **正常发版步骤**（确认 `main` 上 CI 全绿后执行）：
  ```bash
  git checkout main
  HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890 git pull --ff-only origin main
  git tag -a v0.2.0 -m "发布 v0.2.0：<版本摘要>"
  HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890 git push origin v0.2.0
  ```
- **补发 / 重发已有标签（如 `v0.1.0-mvp`）**：
  在 GitHub Actions 页面手动触发 `Release` 工作流（`workflow_dispatch`），填入已存在的标签名（例如 `v0.1.0-mvp`），流水线将检出该标签重新校验、打包并创建或更新对应的 GitHub Release。

## 5. 大文件与录屏提交禁令

本仓库历史 `.git` 已达约 668 MB，为避免仓库体积继续膨胀：

1. **禁止提交超过 20 MB 的单文件**（新增或修改均会被 CI 拦截）。
2. **禁止新增 `.mp4` / `.mov` 验收录屏**：`.gitignore` 已忽略 `*.mp4` 与 `*.mov`；验收录屏请直接拖入 PR 评论附件或通过外部链接交付，不再入库。
3. **不删历史资产**：历史已跟踪文件不做历史改写；需要停用的旧素材仍按 [AGENTS.md](../../AGENTS.md) 移入 `archive/`（CI 允许将历史已跟踪文件原样移入 `archive/`）。

## 6. CI/CD 流水线机制

### CI（`.github/workflows/ci.yml`）

- **触发条件**：向 `main` 发起 `pull_request`，或代码合入 `main`（`push`）。
- **并发策略**：同一 PR 推入新提交时，自动取消该 PR 正在运行的旧 CI，节省 runner 资源。
- **浅克隆**：所有 Job 均使用 `fetch-depth: 1`，避免每次拉取数百 MB 历史对象。
- **Job 1 · `verify`**（`ubuntu-latest` + Node 24 + `game/package-lock.json` 缓存）：
  1. `npm ci --no-audit --no-fund`
  2. `npm run typecheck`
  3. `npm run check:boundaries`
  4. `npm test`
  5. `npm run build`
- **Job 2 · `repo-hygiene`**（仅 `pull_request` 触发）：
  通过 GitHub API 分页获取本次 PR 变更文件列表，结合浅克隆工作区检查是否有超过 20 MB 的新增/修改文件或新增的 `.mp4` / `.mov` 录屏，违规时直接标红并输出中文整改提示。

### CD（`.github/workflows/release.yml`）

- **触发条件**：推送 `v*` 标签，或手动 `workflow_dispatch` 指定已有标签。
- **最小权限**：仅声明 `contents: write`，优先使用 runner 自带的 `gh` CLI。
- **执行流程**：
  1. 校验标签格式并浅克隆对应标签（`fetch-depth: 1`）。
  2. 完整执行 `npm ci` + `typecheck` + `check:boundaries` + `test` + `build`，任一失败即中止发布。
  3. 将 `game/dist` 与 `README-试玩说明.txt`（说明如何本地起静态服务打开，避免 `file://` CORS 报错）打包为 `token-rogue-<tag>-web.zip`。
  4. 自动创建或更新对应 tag 的 GitHub Release，并自动生成更新日志。

## 7. 本地代理与后台静音约定

- 命令行联网操作（`git`、`gh`、`npm` 等）须走本机代理：`HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890`。
- 后台自动化与 CI 严禁发声，默认不运行真机发声测试（`npm test` 中的音频测试均基于 Mock `AudioContext`，完全静默）。
