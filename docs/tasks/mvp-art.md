# 完整 5 波 · 美术（画布内）

**先读**：[总览](mvp-overview.md) → [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md) 5.2、5.5、6、6.1 → [契约 v1.2](../contract/engine-contract.md) 第 4 节「表现层怎么知道发生了什么」。

只改 `concepts/`、`game/src/render/`、`game/public/assets/`。全部用假引擎预览，不等别人。

## 要做

| 内容 | 看哪个场景 | 要点 |
| --- | --- | --- |
| 广告炮台、胖史莱姆 | `mobs` | 剪影就能分清，不能只换颜色或大小（现在都画成弹窗虫） |
| 开火前亮炮口、身体变亮 | `mobs`、`gemini` | `action` 为 `move` 且 `0 < shotCooldownTicks ≤ 18` |
| 射线光束、红阶爆破圈 | `weapons`、`weapons-red` | 光束从玩家到命中点；爆破圈半径用事件里的 `radius` |
| 回旋鱼去程与回程 | `weapons` | 看 `returning`，回程要看得出在飞回来 |
| 分身炮台 | `weapons` | 一眼是自己人；最后 1.5 秒闪烁；炮口朝 `aimX / aimY` |
| 四种武器、四阶外观 | `weapons`、`weapons-red`、`battle` | 环绕的武器也要分得出种类，不只是颜色 |
| Boss 出场预警 | `grok`、`gemini` | 比杂兵红叉大一倍 |
| Grok 四个状态、红线 | `grok` | 追击、瞄准、冲锋、硬直各有样子；硬直时要看得出可以靠近 |
| 双子两种配色、星弹、换位线 | `gemini` | 0 号金 `#fbbf24`，1 号紫粉 `#e879f9`，按 `bossIndex` 取，死一只后不变色。UI 血条用同样的颜色 |
| Boss 被击杀 | `grok`、`gemini` | 明显比杂兵隆重，但不能挡住弹幕 |
| 波末撤走 | `sweep` | 剩余敌人淡出，和被打死的样子不同 |

**预警线**：用 `telegraphs` 的两端和 `width`，两端画成半圆，合起来就是真实会撞到的范围，不要自己延长或缩短。

**清晰度优先**：敌方弹丸和预警线永远最清楚。分层照 Spec 第 6 节。

## 不做

血条、横幅、弹窗（归 UI）；声音；影响判定的位移；逐帧动画；第 3 波「包围」尸潮。

## 验收

- `npm run typecheck`、`npm test`、`npm run check:boundaries`、`npm run build` 全过。
- 上表每个场景真实浏览器打开 20 秒，控制台零报错。
- 单测：
  - 预警线图形的两端、宽度与 `telegraph` 一致，含靠墙截断。
  - 双子死掉 0 号后，1 号颜色不变。
  - 只给状态、不给事件时，敌人、炮台、弹丸、预警线都正确显示：漏事件不能让画面长期出错。
  - 收到 `run_started` 后，光束、爆破圈、Boss 击杀特效全部清空。
- **看得清**：`bullets` 场景截图，转成灰度后仍能分清敌弹、友方弹丸和掉落。
- **性能**：`stress` 场景连续 30 秒，帧间隔 P95 ≤ 17.5ms，数量见[总览](mvp-overview.md#性能口径)。写明浏览器、分辨率、刷新率；没测就写「未验证」。
- 反复进出页面 20 次，没有 WebGL 上下文泄漏警告。
- 截图存 `concepts/mvp-shots/`：每个场景一张，Grok 四个状态各一张，换位预警一张。

测试夹具 `fxState.test.ts` 里的 `bossIndex`、`clearReason`、`killedBy` 是主程补的占位。测双子时把 `bossIndex` 换成真实值，其余保持即可。
