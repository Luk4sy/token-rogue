# 灰盒任务单 · 美术（角色、怪物、场景、战斗特效）

**先读**：[AGENTS.md](../../AGENTS.md) → [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md) 第 2、4、6 节 → [引擎接口契约](../contract/engine-contract.md) 第 1、2、4 节与 `StageRenderer`。

**开工条件**：主程的 app 外壳与假引擎已提交，且主人通知开工。不必等 UI、音效和真引擎。总顺序见 [Codex 任务单](greybox-codex.md#总顺序)。

**范围**（只改 `concepts/`、`game/src/render/`、`game/public/assets/`）
1. `createRenderer`：实现契约的 `StageRenderer`。1200×760 等比适配，场地尺寸和边框取契约常量，提供 `toArena` 坐标换算。
2. 场景与角色：网格地面、主角 Q 弹动画、环绕武器、弹窗虫矢量图、水炮弹丸、敌方弹丸、掉落、红叉预警，按 Spec 第 6 节分层。
3. 战斗特效：判定点、飘字、受击闪白、粒子、冲刺残影、波末清场淡出、轻微震屏。特效随机可以用 `Math.random`。
4. `public/assets/deepseek.png`：由 `concepts/deepseek/whale-maid-v1.png` 导出 512×512 透明图，原图不动。

**不做**
- Grok、双子、其他杂兵、其他武器的弹道表现。
- 血条、倒计时、按钮、弹窗等画布外的内容（归 UI），任何声音（归音效）。
- 改动位置、碰撞等影响判定的东西；画面一律以 `state` 为准。
- 改别人的目录或 `package.json`。

**验收**
- `npm run typecheck`、`npm test`、`npm run check:boundaries`、`npm run build` 全过；`battle`、`stress`、`sweep`、`gameover` 场景控制台零报错。
- **坐标单测**：宽屏、窄屏两种适配下，`toArena` 对场地四角和中心误差不超过 0.5，黑边处返回 `null`。
- **判定点**：截图显示白点与 12px 细环，圆心等于插值后的玩家位置，且不被主角遮住；敌方弹丸画在它上面。
- **重开**：收到 `run_started` 后没有残留的粒子、飘字或震屏。
- **性能**：`stress` 场景在主人的电脑上连续 30 秒，用 `requestAnimationFrame` 间隔统计平均帧率和 P95，60Hz 屏目标 P95 ≤ 17.5ms。做不到主人电脑上实测时写「未验证」。
- 截图：战斗、压力、吸豆、阵亡，存 `concepts/greybox-shots/`。

交接按 AGENTS.md 格式。规则或文案问题找主策，接口和 `app/` 的问题找主程。
