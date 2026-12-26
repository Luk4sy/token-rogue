// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  AppSettings,
  CardView,
  CommandResult,
  GameCommand,
  SlotView,
  UiActions,
  UiSnapshot,
} from "../contract/types";
import { GameUi } from "./index";

afterEach(cleanup);

function makeActions(
  dispatchImpl?: (cmd: Exclude<GameCommand, { type: "start_run" }>) => CommandResult,
) {
  const startRun = vi.fn();
  const dispatch = vi.fn(dispatchImpl ?? (() => ({ ok: true as const, events: [] })));
  const setMuted = vi.fn();
  const setFollowPointer = vi.fn();
  const cue = vi.fn();
  const actions: UiActions = { startRun, dispatch, setMuted, setFollowPointer, cue };
  return { actions, startRun, dispatch, setMuted, setFollowPointer, cue };
}

function makeSnapshot(overrides: Partial<UiSnapshot> = {}): UiSnapshot {
  return {
    runId: 1,
    phase: "playing",
    hud: {
      hp: 64,
      maxHp: 80,
      level: 2,
      xp: 12,
      xpNeed: 28,
      gold: 94,
      wave: 1,
      lastWave: 1,
      secondsLeft: 18,
      dashCooldownRatio: 0,
      bosses: [],
    },
    stats: {
      maxHp: 80,
      damagePct: 18,
      attackSpeedPct: 16,
      critChance: 22,
      moveSpeed: 251,
      pickupRadius: 145,
    },
    slots: [null, null, null, null, null, null],
    upgrade: null,
    shop: null,
    result: null,
    ...overrides,
  };
}

const defaultSettings: AppSettings = { muted: false, followPointer: false };

function makeShopCards(): [CardView, CardView, CardView] {
  return [
    {
      index: 0,
      kind: "weapon",
      id: "mini_turret",
      name: "迷你分身炮台",
      icon: "🛰️",
      description: "原地放一只会开火的分身",
      tier: 2,
      statLines: [
        { label: "伤害", value: "20" },
        { label: "射击间隔", value: "0.55s" },
        { label: "放置间隔", value: "3.8s" },
        { label: "存在", value: "9s" },
      ],
      price: 60,
      sold: false,
      buyBlock: null,
      mergeIntoSlot: 4,
    },
    {
      index: 1,
      kind: "weapon",
      id: "think_ray",
      name: "深度思考射线",
      icon: "⚡",
      description: "想清楚了，专打血最多的",
      tier: 4,
      statLines: [
        { label: "伤害", value: "120" },
        { label: "冷却", value: "0.68s" },
        { label: "额外暴击", value: "+40%" },
        { label: "爆破", value: "50%，半径 70" },
      ],
      price: 164,
      sold: false,
      buyBlock: "slots_full",
      mergeIntoSlot: null,
    },
    {
      index: 2,
      kind: "item",
      id: "token_hp",
      name: "Token 扩容",
      icon: "❤️",
      description: "上下文更长，肚子更大",
      tier: null,
      statLines: [{ label: "最大血量", value: "+20" }],
      price: 30,
      sold: false,
      buyBlock: "not_enough_gold",
      mergeIntoSlot: null,
    },
  ];
}

function makeSlots(): (SlotView | null)[] {
  return [
    {
      slot: 0,
      weaponId: "whale_gun",
      name: "小鲸鱼水炮",
      icon: "🐋",
      tier: 1,
      sellPrice: 14,
      sellBlock: null,
      mergeWith: [1],
    },
    {
      slot: 1,
      weaponId: "whale_gun",
      name: "小鲸鱼水炮",
      icon: "🐋",
      tier: 1,
      sellPrice: 14,
      sellBlock: null,
      mergeWith: [0],
    },
    null,
    null,
    {
      slot: 4,
      weaponId: "mini_turret",
      name: "迷你分身炮台",
      icon: "🛰️",
      tier: 2,
      sellPrice: 30,
      sellBlock: "last_weapon",
      mergeWith: [],
    },
    null,
  ];
}

describe("GameUi 各阶段与按钮契约", () => {
  test("开场界面点击开始触发 startRun 与 click", () => {
    const { actions, startRun, cue } = makeActions();
    render(
      <GameUi
        snapshot={makeSnapshot({ phase: "title" })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    fireEvent.click(screen.getByTestId("title-start"));
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("click");
  });

  test("战斗 HUD 展示核心信息并响应静音、跟随与暂停", () => {
    const { actions, dispatch, setMuted, setFollowPointer, cue } = makeActions();
    render(
      <GameUi
        snapshot={makeSnapshot({
          phase: "playing",
          hud: {
            hp: 55,
            maxHp: 80,
            level: 3,
            xp: 10,
            xpNeed: 45,
            gold: 42,
            wave: 1,
            lastWave: 5,
            secondsLeft: 12,
            dashCooldownRatio: 0.5,
            bosses: [{ id: 9, enemyId: "grok_elite", hp: 360, maxHp: 720 }],
          },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    expect(screen.getByTestId("hud-hp").textContent).toBe("55 / 80");
    expect(screen.getByTestId("hud-level").textContent).toBe("Lv.3");
    expect(screen.getByTestId("hud-xp").textContent).toBe("10 / 45");
    expect(screen.getByTestId("hud-gold").textContent).toContain("42");
    expect(screen.getByTestId("hud-wave").textContent).toBe("第 1 / 5 波");
    expect(screen.getByTestId("hud-timer").textContent).toBe("12s");
    expect(screen.getByTestId("hud-dash").textContent).toContain("冷却中");
    expect(screen.getByText("Grok 精英")).toBeTruthy();

    fireEvent.click(screen.getByTestId("hud-follow"));
    expect(setFollowPointer).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByTestId("hud-mute"));
    expect(setMuted).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByTestId("hud-pause"));
    expect(dispatch).toHaveBeenCalledWith({ type: "pause" });
    expect(cue).toHaveBeenCalledTimes(3);
  });

  test("波末吸豆期间点暂停被拒时发一次 denied", () => {
    const { actions, cue } = makeActions(() => ({ ok: false, reason: "wrong_phase" }));
    render(
      <GameUi
        snapshot={makeSnapshot({ phase: "wave_sweep" })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    expect(screen.getByTestId("hud-sweep")).toBeTruthy();
    fireEvent.click(screen.getByTestId("hud-pause"));
    expect(cue).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("denied");
  });

  test("暂停浮层响应恢复与重开", () => {
    const { actions, dispatch, startRun, cue } = makeActions();
    render(
      <GameUi
        snapshot={makeSnapshot({ phase: "paused" })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    fireEvent.click(screen.getByTestId("pause-resume"));
    expect(dispatch).toHaveBeenCalledWith({ type: "resume" });
    expect(cue).toHaveBeenCalledWith("click");

    fireEvent.click(screen.getByTestId("pause-restart"));
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledTimes(2);
  });

  test("结算页展示完整战绩并支持一键重开", () => {
    const { actions, startRun, cue } = makeActions();
    render(
      <GameUi
        snapshot={makeSnapshot({
          phase: "victory",
          result: {
            outcome: "victory",
            waveReached: 1,
            secondsPlayed: 26,
            kills: 28,
            goldCollected: 94,
            level: 3,
            dashCount: 4,
            topWeapon: { weaponId: "whale_gun", name: "小鲸鱼水炮", damage: 648 },
          },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    const root = screen.getByTestId("result-root");
    expect(root.textContent).toContain("通关完成");
    expect(root.textContent).toContain("28");
    expect(root.textContent).toContain("94");
    expect(root.textContent).toContain("4");
    expect(root.textContent).toContain("小鲸鱼水炮（648 伤害）");

    fireEvent.click(screen.getByTestId("result-restart"));
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("click");
  });
});

describe("商店展示、statLines 顺序与操作拒判", () => {
  test("显示全部必需 testid、1 行与 4 行 statLines、满槽直购提示及离开按钮文案", () => {
    const { actions } = makeActions();
    const snap = makeSnapshot({
      phase: "shop",
      slots: makeSlots(),
      shop: {
        cards: makeShopCards(),
        rerollPrice: 8,
        rerollBlock: null,
        canMergeAll: true,
        isFinalShop: true,
      },
    });
    const { rerender } = render(
      <GameUi snapshot={snap} settings={defaultSettings} actions={actions} />,
    );

    // 所有验收必需的 data-testid（含空槽）
    for (let i = 0; i < 6; i++) {
      expect(screen.getByTestId(`shop-slot-${i}`)).toBeTruthy();
      expect(screen.getByTestId(`shop-stat-${i}`)).toBeTruthy();
    }
    for (let i = 0; i < 3; i++) {
      expect(screen.getByTestId(`shop-card-${i}`)).toBeTruthy();
    }
    expect(screen.getByTestId("shop-root")).toBeTruthy();
    expect(screen.getByTestId("shop-gold").textContent).toContain("94");
    expect(screen.getByTestId("shop-reroll")).toBeTruthy();
    expect(screen.getByTestId("shop-merge-all")).toBeTruthy();
    expect(screen.getByTestId("shop-leave").textContent).toBe("完成灰盒");

    // 4 行 statLines 按顺序全部显示（迷你分身炮台）
    const card0Lines = within(screen.getByTestId("shop-card-0"))
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(card0Lines).toEqual(["伤害20", "射击间隔0.55s", "放置间隔3.8s", "存在9s"]);

    // 满槽直购提示注明目标槽
    expect(screen.getByTestId("shop-card-merge-0").textContent).toContain("槽 5");

    // 1 行 statLines 按顺序显示（Token 扩容）
    const card2Lines = within(screen.getByTestId("shop-card-2"))
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(card2Lines).toEqual(["最大血量+20"]);

    // 非最后一波商店显示「进入下一波」
    rerender(
      <GameUi
        snapshot={makeSnapshot({
          ...snap,
          shop: { ...snap.shop!, isFinalShop: false },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    expect(screen.getByTestId("shop-leave").textContent).toBe("进入下一波");
  });

  test("buyBlock 非空的卡不能购买，点击发一次 denied；可买卡发 buy_card 且不重复发 click", () => {
    const { actions, dispatch, cue } = makeActions();
    render(
      <GameUi
        snapshot={makeSnapshot({
          phase: "shop",
          slots: makeSlots(),
          shop: {
            cards: makeShopCards(),
            rerollPrice: 8,
            rerollBlock: null,
            canMergeAll: true,
            isFinalShop: true,
          },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    // buyBlock === "slots_full"：不发 dispatch，发一次 denied
    fireEvent.click(screen.getByTestId("shop-buy-1"));
    expect(dispatch).not.toHaveBeenCalled();
    expect(cue).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("denied");

    // buyBlock === "not_enough_gold"：不发 dispatch，再发一次 denied
    fireEvent.click(screen.getByTestId("shop-buy-2"));
    expect(dispatch).not.toHaveBeenCalled();
    expect(cue).toHaveBeenCalledTimes(2);
    expect(cue).toHaveBeenLastCalledWith("denied");

    // buyBlock === null：发出 buy_card，成功时不额外发 click
    fireEvent.click(screen.getByTestId("shop-buy-0"));
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: "buy_card", index: 0 });
    expect(cue).toHaveBeenCalledTimes(2);
  });

  test("刷新、一键合并、手动合并、卖出与离开商店均符合契约，被拒时发一次 denied", () => {
    const { actions, dispatch, cue } = makeActions();
    const snap = makeSnapshot({
      phase: "shop",
      slots: makeSlots(),
      shop: {
        cards: makeShopCards(),
        rerollPrice: 11,
        rerollBlock: null,
        canMergeAll: true,
        isFinalShop: false,
      },
    });
    const { rerender } = render(
      <GameUi snapshot={snap} settings={defaultSettings} actions={actions} />,
    );

    fireEvent.click(screen.getByTestId("shop-reroll"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "reroll_shop" });

    fireEvent.click(screen.getByTestId("shop-merge-all"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "merge_all" });

    // 快捷合并按钮
    fireEvent.click(screen.getByTestId("shop-slot-merge-0"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "merge_weapons", slotA: 0, slotB: 1 });

    // 卖出可卖槽
    fireEvent.click(screen.getByTestId("shop-slot-sell-0"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "sell_weapon", slot: 0 });

    // 卖出 sellBlock === "last_weapon" 的槽：不发 dispatch，发一次 denied
    const dispatchCountBefore = dispatch.mock.calls.length;
    fireEvent.click(screen.getByTestId("shop-slot-sell-4"));
    expect(dispatch.mock.calls.length).toBe(dispatchCountBefore);
    expect(cue).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenLastCalledWith("denied");

    // 离开商店
    fireEvent.click(screen.getByTestId("shop-leave"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "leave_shop" });
    expect(cue).toHaveBeenLastCalledWith("click");

    // 刷新被拒与一键合并不可用时均不发 dispatch，各发一次 denied
    rerender(
      <GameUi
        snapshot={makeSnapshot({
          ...snap,
          shop: { ...snap.shop!, rerollBlock: "not_enough_gold", canMergeAll: false },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    const callsAfterLeave = dispatch.mock.calls.length;
    const cuesAfterLeave = cue.mock.calls.length;

    fireEvent.click(screen.getByTestId("shop-reroll"));
    fireEvent.click(screen.getByTestId("shop-merge-all"));
    expect(dispatch.mock.calls.length).toBe(callsAfterLeave);
    expect(cue.mock.calls.length).toBe(cuesAfterLeave + 2);
    expect(cue).toHaveBeenNthCalledWith(cuesAfterLeave + 1, "denied");
    expect(cue).toHaveBeenNthCalledWith(cuesAfterLeave + 2, "denied");
  });

  test("点选两槽手动合并被引擎拒绝时发一次 denied", () => {
    const { actions, dispatch, cue } = makeActions(() => ({ ok: false, reason: "not_mergeable" }));
    render(
      <GameUi
        snapshot={makeSnapshot({
          phase: "shop",
          slots: makeSlots(),
          shop: {
            cards: makeShopCards(),
            rerollPrice: 8,
            rerollBlock: null,
            canMergeAll: true,
            isFinalShop: true,
          },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    fireEvent.click(screen.getByTestId("shop-slot-0"));
    expect(cue).toHaveBeenCalledWith("click");

    fireEvent.click(screen.getByTestId("shop-slot-4"));
    expect(dispatch).toHaveBeenCalledWith({ type: "merge_weapons", slotA: 0, slotB: 4 });
    expect(cue).toHaveBeenLastCalledWith("denied");
    expect(screen.getByRole("status").textContent).toBe("无可合并武器");
  });

  test("武器槽支持键盘 Enter / Space 选中合并以及 Escape 取消选中", () => {
    const { actions, dispatch, cue } = makeActions();
    render(
      <GameUi
        snapshot={makeSnapshot({
          phase: "shop",
          slots: makeSlots(),
          shop: {
            cards: makeShopCards(),
            rerollPrice: 8,
            rerollBlock: null,
            canMergeAll: true,
            isFinalShop: true,
          },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    const slot0Btn = screen.getByTestId("shop-slot-select-0");
    const slot1Btn = screen.getByTestId("shop-slot-select-1");
    expect(slot0Btn.tagName).toBe("BUTTON");
    expect(slot1Btn.tagName).toBe("BUTTON");
    expect(slot0Btn.getAttribute("aria-pressed")).toBe("false");

    // Enter 选中槽 0，Escape 取消选中
    fireEvent.keyDown(slot0Btn, { key: "Enter" });
    expect(slot0Btn.getAttribute("aria-pressed")).toBe("true");
    expect(cue).toHaveBeenLastCalledWith("click");

    fireEvent.keyDown(slot0Btn, { key: "Escape" });
    expect(slot0Btn.getAttribute("aria-pressed")).toBe("false");
    expect(dispatch).not.toHaveBeenCalled();

    // Space 选中槽 0，再 Enter 槽 1 完成合并
    fireEvent.keyDown(slot0Btn, { key: " " });
    expect(slot0Btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(slot1Btn, { key: "Enter" });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: "merge_weapons", slotA: 0, slotB: 1 });
    expect(slot0Btn.getAttribute("aria-pressed")).toBe("false");
  });

  test("HUD 纯信息面板不接收鼠标，操作按钮容器仍保留可点击按钮", () => {
    const { actions } = makeActions();
    render(
      <GameUi
        snapshot={makeSnapshot({ phase: "playing" })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    for (const id of ["hud-vitals", "hud-wave-panel", "hud-dash"]) {
      expect(screen.getByTestId(id).classList.contains("ui-hud-panel")).toBe(true);
    }
    const actionsBox = screen.getByTestId("hud-actions");
    expect(actionsBox.classList.contains("ui-hud-panel")).toBe(false);
    expect(within(actionsBox).getAllByRole("button")).toHaveLength(3);
  });
});
