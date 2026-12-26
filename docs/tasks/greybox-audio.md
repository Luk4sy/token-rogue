# 灰盒任务单 · 音效

**先读**：[AGENTS.md](../../AGENTS.md) → [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md) 第 6 节 → [引擎接口契约](../contract/engine-contract.md) 第 4 节与 `GameEvent`、`SoundPlayer`。

**开工条件**：主程的 app 外壳与假引擎已提交，且主人通知开工。不必等美术、UI 和真引擎。总顺序见 [Codex 任务单](greybox-codex.md#总顺序)。

**范围**（只改 `game/src/audio/`）
1. `createSoundPlayer`：实现契约的 `SoundPlayer`，用 Web Audio 实时合成，首次点击后解锁。
2. 按事件发声：开火、命中、吃豆连续升调（200ms 内连吃逐级升高，最多 12 阶）、升级、合并、购买、刷新、卖出、受伤、冲刺。
3. 界面声：`playCue` 的 `click` 与 `denied`。
4. 混音：总线加限幅，同一 tick 的大量同类事件要合并或限制同时发声数，波末吸豆不能爆音。
5. 静音：立即生效，且重开后保持。

算法可参考 `大肥鱼战斗爽-MVP技术设计.html` 里的试听代码。

**不做**
- 背景音乐：Spec 已定 MVP 和灰盒都不做，归入 V1.1。不要预留音乐开关或音频文件。
- Grok 警报、激光等灰盒里不会出现的声音。
- 静音按钮的样子（归 UI）、决定何时发界面声（归 UI）。
- 改别人的目录或 `package.json`。

**验收**
- `npm run typecheck`、`npm test`、`npm run check:boundaries`、`npm run build` 全过；`battle`、`sweep`、`shop` 场景控制台零报错。
- **单测**（用假的 `AudioContext`）：未解锁时 `handle` 不报错也不发声；静音后不发声；连续吃豆音高逐级升高、第 12 阶封顶、间隔超过 200ms 后回到第一阶；一次传入 200 个 `pickup_collected` 时同时发声数不超过自定上限。
- 真浏览器里听一遍 `battle`、`sweep`、`shop`，说明有没有爆音或延迟；会话听不到声音时写「未验证」，请主人听。

交接按 AGENTS.md 格式。规则或文案问题找主策，接口和 `app/` 的问题找主程。
