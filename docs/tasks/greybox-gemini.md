# 灰盒任务单 · Gemini（画面、界面、音效）

**先读**：[AGENTS.md](../../AGENTS.md) → [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md) 第 2、4、6 节 → [引擎接口契约](../contract/engine-contract.md)。

**开工条件**：契约已冻结，且 Codex 的脚手架（任务 A）已提交。**不必等引擎**，先用自己写的假引擎。总顺序见 [Codex 任务单](greybox-codex.md#总顺序)。

## 阶段 1：用假引擎完成

**范围**
1. `src/app/fake/FakeEngine.ts`：实现契约的 `GameEngine`，按脚本产生假数据。它只服务画面，不必遵守全部规则，但要能展示：移动与冲刺、弹窗虫和红叉预警、水炮弹丸、命中与暴击、受伤、掉落吸附、波末吸豆、商店各种状态、胜利与阵亡。
2. 网址参数：`?engine=fake` 用假引擎；再加 `&scene=battle|stress|sweep|shop|shop-full|shop-poor|victory|gameover` 直达对应画面。`stress` 为 60 只怪、150 颗弹丸、100 个掉落。
3. `src/app/`：`driver.ts` 固定步长驱动、补步上限、插值、15Hz 界面节流、隐藏时暂停；`input.ts` 键盘、鼠标、冲刺边沿信号与屏蔽。
4. `src/render/`：1200×760 等比适配、网格地面、主角 Q 弹动画、环绕武器、弹窗虫矢量图、弹丸、掉落、红叉预警、判定点、飘字、闪白、粒子、轻微震屏，按 Spec 第 6 节分层。
5. `src/ui/`：极简开场（一次点击进入）、HUD、暂停、商店、结算。商店离开按钮在 `isFinalShop` 时写「完成灰盒」，否则写「进入下一波」。
6. `src/audio/`：开火、命中、吃豆升调、受伤、合并音效与静音开关。算法可参考 `大肥鱼战斗爽-MVP技术设计.html` 里的试听代码。
7. `public/assets/deepseek.png`：由 `concepts/deepseek/whale-maid-v1.png` 导出 512×512 透明图，原图不动。

**不做**
- 升级三选一弹窗、Grok、双子、其他杂兵、其他武器的弹道表现。商店里 4 种武器和 6 种道具的卡片要能正常显示。
- 完整的拍墙演出、手机摇杆、小屏排版。
- 在界面里计算价格、能否购买、能否合并。一律读 `UiSnapshot`。
- 改 `contract / engine / data`、`package.json` 等工程配置。缺依赖或字段时找主程。

**验收 1**
- `npm run typecheck`、`npm test`、`npm run check:boundaries`、`npm run build` 全过；各 `scene` 打开后控制台零报错。
- **输入单测**：指针在 HUD 上、弹窗上、画布外、窗口失焦时 `pointer` 均为 `null`；按下 `Space` 一次，不论该帧补 0、1 或 3 步，总共只有一个 step 的 `dash` 为 `true`；失焦后按键清空。
- **驱动单测**：模拟 60Hz、144Hz 各 10 秒，总步数都在 `600 ± 1`；一次卡顿 1 秒最多补 3 步。
- **商店一屏**：浏览器视口 1280×720、缩放 100%，打开 `shop`、`shop-full`、`shop-poor`，在控制台运行下面的代码，结果必须是空数组。需要的元素都要标上 `data-testid`：
  ```js
  (() => {
    const ids = [...Array(6)].map((_, i) => `shop-slot-${i}`)
      .concat([...Array(6)].map((_, i) => `shop-stat-${i}`), [0, 1, 2].map(i => `shop-card-${i}`),
        ["shop-gold", "shop-reroll", "shop-merge-all", "shop-leave", "shop-root"]);
    const bad = ids.filter(id => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (!el) return true;
      const r = el.getBoundingClientRect();
      return !r.width || !r.height || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight
        || el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).display !== "inline";
    });
    if (document.documentElement.scrollHeight > innerHeight) bad.push("页面可滚动");
    return bad;
  })()
  ```
- **判定点**：截图显示白点与 12px 细环，圆心等于 `state.player.x / y`，且不被主角遮住；敌方弹丸画在它上面（可在假数据里放一颗）。
- **屏蔽跟随**：开启自动跟随后把鼠标移到静音按钮上，小肥鱼停下；移回画布后继续。焦点停在按钮上时按 `Space` 只冲刺，不触发按钮。
- **性能**：`stress` 场景在主人的电脑上连续 30 秒，报告平均帧率和 P95 帧耗时，目标 P95 ≤ 16.7ms（60Hz 屏允许少量计时误差）。
- 交付截图：战斗、压力、三种商店、胜利、阵亡，存 `docs/tasks/greybox-shots/`。

## 阶段 2：接入真引擎

**开工条件**：Codex 任务 B 已通过主程审查。

1. 默认使用 `createEngine(content)`，保留 `?engine=fake`。支持 `?seed=数字` 复现同一局。
2. 开局配置：`{ lastWave: 1, shopAfterLastWave: true, levelUpEnabled: false }`。
3. 不改引擎。发现问题写明种子和复现步骤，交主程。

**验收 2**：真浏览器里走通「开场 → 第 1 波 → 吸豆 → 商店购买、合并、刷新、卖出 → 完成 → 重开」和「阵亡 → 重开」，控制台零报错；重开后没有残留的怪、弹丸、飘字或震屏；阶段 1 的商店一屏检查在真实商店里再过一次。本次提交交主程审查。

**交接**：按 AGENTS.md 格式，附截图、帧率数据，以及 `npm run dev` 的试玩地址和操作说明，供主人试玩并决定 `Space` 去留。
