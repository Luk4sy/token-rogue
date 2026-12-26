# 完整 5 波 · 音效

**先读**：[总览](mvp-overview.md) → [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md) 6、6.1 → [契约 v1.2](../contract/engine-contract.md) 第 4 节「表现层怎么知道发生了什么」。

只改 `game/src/audio/`。全部用假引擎预览，不等别人。加 `&view=debug&panel=1`，面板会显示每条事件和是谁发出的；进页面先点一下解锁声音。

## 要做

| 声音 | 事件 | 要点 | 场景 |
| --- | --- | --- | --- |
| 射线、回旋鱼、放炮台 | `weapon_fired` 按 `weaponId` | 四种武器互相分得清 | `weapons` |
| 炮台开火 | `turret_fired` | 要轻，10 座一起打也不吵 | `weapons-red` |
| 红阶爆破 | `explosion` | 低而短，不盖过受伤声 | `weapons-red` |
| 广告炮台、双子发射 | `enemy_fired` 按 `enemyId` | 和自己的开火声明显不同；五颗星弹只响一次 | `mobs`、`gemini` |
| Boss 出场 | `spawn_warned`，`enemyId` 是 Boss | 双子同一 tick 两条，只响一次；改点（`spawn_relocated`）不再响 | `grok`、`gemini` |
| Grok 红线 / 冲锋 | `dash_warned` / `boss_dashed` | 双短警报，最高优先级，不能被吞 | `grok` |
| 双子换位预警 / 突进 | 同上，`enemyId` 是双子 | 和 Grok 分得清；两只同 tick 突进只响一次 | `gemini` |
| Boss 被击杀 | `enemy_killed`，`enemyId` 是 Boss | 比普通击杀隆重；双子每只各响一次 | `grok`、`gemini` |
| 选中升级 | `upgrade_chosen` | — | `levelup` |
| 通关 | `phase_changed` 到 `victory` | 一听就是好事 | `victory` |
| 阵亡 | `player_died` | 已有，听一遍是否还合适 | `gameover` |

**优先级**：警报 > 受伤、阵亡 > Boss 出场、击杀 > 其他。同时发声满额时，先丢开火、命中和吃豆。

## 不做

背景音乐和音频文件；决定界面何时发声；第 3 波「包围」尸潮的警报。

## 验收

- `npm run typecheck`、`npm test`、`npm run check:boundaries`、`npm run build` 全过；上表场景控制台零报错。
- 单测（假的 `AudioContext`）：
  - 上表每一行都能触发，且不同武器、不同 Boss 的声音参数不同。
  - 双子同批两条 `spawn_warned`、两条 `boss_dashed` 各只响一次。
  - 先塞满普通声音，再来 `dash_warned`，警报仍会响。
  - 重开后，上一局的警报、出场声、击杀声不残留；静音时全部不响。
- `weapons-red` 和 `stress` 各跑 30 秒：输出峰值 < 1、没有削波，同时发声数不超过上限。写明测法。
- 听感：会话听不到就写「未验证」，列出要主人重点听的几项。
