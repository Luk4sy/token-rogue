# 灰盒任务单 · UI（HUD、商店、弹窗）

**先读**：[AGENTS.md](../../AGENTS.md) → [Spec](../superpowers/specs/2026-12-26-mvp-tech-design.md) 第 4、5.3、5.4、6 节 → [引擎接口契约](../contract/engine-contract.md) 第 4 节与 `UiSnapshot`、`GameUiProps`。

**开工条件**：主程的 app 外壳与假引擎已提交，且主人通知开工。不必等美术、音效和真引擎。总顺序见 [Codex 任务单](greybox-codex.md#总顺序)。

**范围**（只改 `game/src/ui/`）
1. `GameUi`：按契约接收 `GameUiProps`，根据 `snapshot.phase` 显示对应界面。
2. 极简开场（一次点击进入）、HUD（血量、经验、金币、波次、倒计时、冲刺冷却、静音、跟随开关、暂停按钮）、暂停浮层（恢复、重开）、商店、结算（一键重开）。
3. 商店离开按钮在 `isFinalShop` 时写「完成灰盒」，否则写「进入下一波」。4 种武器和 6 种道具的卡片都要能正常显示：图标、名称、描述、实付价、`statLines` 数值行（1～4 行，按数组顺序原样显示），武器另显示品阶；`mergeIntoSlot` 非空时注明会与哪个槽合并升阶。不显示原价、射程、每秒伤害和升阶对比（Spec 5.4）。不能买、不能卖时按快照里的原因给出提示。
4. 根节点 `pointer-events: none`，只有控件和弹窗可点，否则会挡住画布的鼠标跟随。

**不做**
- 升级三选一弹窗、完整的拍墙演出、手机摇杆、小屏排版。
- 计算价格、能否购买、能否合并，或自己拼数值文字、叠加玩家加成。一律读快照。
- 伤害飘字、预警、震屏等画布内的内容（归美术）；声音怎么响（归音效，UI 只调 `actions.cue`）；键盘和鼠标输入（归主程）。
- 改别人的目录或 `package.json`。需要图片素材找美术。

**验收**
- `npm run typecheck`、`npm test`、`npm run check:boundaries`、`npm run build` 全过；`battle`、三种 `shop`、`victory`、`gameover` 场景控制台零报错。
- **界面单测**（文件头写 `// @vitest-environment jsdom`）：用手写快照渲染 `GameUi`，每个按钮发出的操作与契约一致；`buyBlock` 非空的卡不能购买；`statLines` 为 1 行和 4 行的卡都按顺序显示全部标签与数值；操作被拒时发一次 `denied`。
- **商店一屏**：浏览器视口 1280×720、缩放 100%，打开 `shop`、`shop-full`、`shop-poor`，在控制台运行下面的代码，结果必须是空数组。需要的元素都要标上 `data-testid`，空槽也要标。数值行不得省略、截断或靠悬停才显示：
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
        || (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) && getComputedStyle(el).display !== "inline";
    });
    if (document.documentElement.scrollHeight > innerHeight) bad.push("页面可滚动");
    return bad;
  })()
  ```
- 截图：开场、战斗 HUD、暂停、三种商店、胜利、阵亡，存 `game/src/ui/shots/`。

交接按 AGENTS.md 格式。规则或文案问题找主策，接口和 `app/` 的问题找主程。
