// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type {
  AppSettings,
  CardView,
  CommandResult,
  GameCommand,
  MetaView,
  SlotView,
  UiActions,
  UiSnapshot,
  UpgradeView,
} from "../contract/types";
import { META_UPGRADE_IDS } from "../contract/types";
import { GameUi } from "./index";
import { UPGRADE_INPUT_GUARD_MS } from "./LevelUpScreen";
import { resetPageBackdropCache } from "./PageBackdrop";
import { gameContent } from "../data";
import { createEngine } from "../engine";

afterEach(() => {
  cleanup();
  resetPageBackdropCache();
  vi.useRealTimers();
});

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
      lastWave: 5,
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

function makeUpgrade(remaining = 3): UpgradeView {
  return {
    remaining,
    options: [
      { index: 0, name: "最大血量", icon: "❤️", stat: "maxHp", tier: 1, value: 12, valueText: "+12" },
      { index: 1, name: "攻速", icon: "⚡", stat: "attackSpeedPct", tier: 2, value: 15, valueText: "+15%" },
      { index: 2, name: "吸豆范围", icon: "🧲", stat: "pickupRadius", tier: 3, value: 66, valueText: "+66" },
    ],
  };
}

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
      price: 18,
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

describe("GameUi 各阶段、HUD、Boss 血条与每波横幅", () => {
  test("开场界面不含灰盒标签，点击开始触发 startRun 与 click", () => {
    const { actions, startRun, cue } = makeActions();
    render(
      <GameUi
        snapshot={makeSnapshot({ phase: "title" })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    expect(screen.getByTestId("title-root").textContent).not.toContain("灰盒");
    fireEvent.click(screen.getByTestId("title-start"));
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("click");
  });

  test("战斗 HUD 展示核心信息、Grok 血条并响应静音、跟随与暂停", () => {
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
            wave: 4,
            lastWave: 5,
            secondsLeft: 12,
            dashCooldownRatio: 0.5,
            bosses: [{ id: 9, enemyId: "grok_elite", index: 0, name: "Grok 精英", hp: 1600, maxHp: 3200 }],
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
    expect(screen.getByTestId("hud-wave").textContent).toBe("第 4 / 5 波");
    expect(screen.getByTestId("hud-timer").textContent).toBe("12s");
    expect(screen.getByTestId("hud-dash").textContent).toContain("冷却中");
    expect(screen.getByTestId("hud-boss-0").textContent).toContain("Grok 精英");
    expect(screen.getByTestId("hud-boss-0").textContent).toContain("1600 / 3200");

    fireEvent.click(screen.getByTestId("hud-follow"));
    expect(setFollowPointer).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByTestId("hud-mute"));
    expect(setMuted).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByTestId("hud-pause"));
    expect(dispatch).toHaveBeenCalledWith({ type: "pause" });
    expect(cue).toHaveBeenCalledTimes(3);
  });

  test("双子血条按 index 配色（0 号金 #fbbf24，1 号紫粉 #e879f9），死一只后剩下一条不换色、不跳位置", () => {
    const { actions } = makeActions();
    const twin0 = { id: 10, enemyId: "gemini_twin" as const, index: 0, name: "Gemini 双子", hp: 3000, maxHp: 3800 };
    const twin1 = { id: 11, enemyId: "gemini_twin" as const, index: 1, name: "Gemini 双子", hp: 2500, maxHp: 3800 };

    const { rerender } = render(
      <GameUi
        snapshot={makeSnapshot({
          phase: "playing",
          hud: { ...makeSnapshot().hud, wave: 5, bosses: [twin0, twin1] },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    const bar0 = screen.getByTestId("hud-boss-0");
    const bar1 = screen.getByTestId("hud-boss-1");
    expect(bar0.getAttribute("data-boss-color")).toBe("#fbbf24");
    expect(bar1.getAttribute("data-boss-color")).toBe("#e879f9");
    expect(bar0.style.gridColumn).toBe("1");
    expect(bar1.style.gridColumn).toBe("2");

    // 0 号先死，只剩 1 号：仍为紫粉且停留在第 2 列
    rerender(
      <GameUi
        snapshot={makeSnapshot({
          phase: "playing",
          hud: { ...makeSnapshot().hud, wave: 5, bosses: [twin1] },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    expect(screen.queryByTestId("hud-boss-0")).toBeNull();
    const remaining1 = screen.getByTestId("hud-boss-1");
    expect(remaining1.getAttribute("data-boss-color")).toBe("#e879f9");
    expect(remaining1.style.gridColumn).toBe("2");

    // 若 1 号死、只剩 0 号：仍为金色且停留在第 1 列
    rerender(
      <GameUi
        snapshot={makeSnapshot({
          phase: "playing",
          hud: { ...makeSnapshot().hud, wave: 5, bosses: [twin0] },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    expect(screen.queryByTestId("hud-boss-1")).toBeNull();
    const remaining0 = screen.getByTestId("hud-boss-0");
    expect(remaining0.getAttribute("data-boss-color")).toBe("#fbbf24");
    expect(remaining0.style.gridColumn).toBe("1");
  });

  test("每波横幅：5 波文案各自正确、1.5 秒后消失、暂停恢复不重复、重开第 1 波再次出现", () => {
    vi.useFakeTimers();
    const { actions } = makeActions();
    const expected: Record<number, string> = {
      1: "弹窗虫来了，动起来",
      2: "广告炮台会吐红球",
      3: "胖史莱姆皮厚，别被堵住",
      4: "Grok 女王来砸场，看红线躲开",
      5: "黑心双子来了，打倒或撑住",
    };

    const { rerender } = render(
      <GameUi
        snapshot={makeSnapshot({ runId: 1, phase: "playing", hud: { ...makeSnapshot().hud, wave: 1 } })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    expect(screen.getByTestId("wave-banner").textContent).toContain(expected[1]);

    // 1.5 秒前仍在，1.5 秒后消失
    act(() => {
      vi.advanceTimersByTime(1400);
    });
    expect(screen.getByTestId("wave-banner")).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.queryByTestId("wave-banner")).toBeNull();

    // 暂停再恢复：同 runId 同 wave，不重复出现
    rerender(
      <GameUi
        snapshot={makeSnapshot({ runId: 1, phase: "paused", hud: { ...makeSnapshot().hud, wave: 1 } })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    rerender(
      <GameUi
        snapshot={makeSnapshot({ runId: 1, phase: "playing", hud: { ...makeSnapshot().hud, wave: 1 } })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    expect(screen.queryByTestId("wave-banner")).toBeNull();

    // 依次进入第 2～5 波，各自显示对应文案
    for (const w of [2, 3, 4, 5]) {
      rerender(
        <GameUi
          snapshot={makeSnapshot({ runId: 1, phase: "playing", hud: { ...makeSnapshot().hud, wave: w } })}
          settings={defaultSettings}
          actions={actions}
        />,
      );
      expect(screen.getByTestId("wave-banner").textContent).toContain(`第 ${w} 波`);
      expect(screen.getByTestId("wave-banner").textContent).toContain(expected[w]);
      act(() => {
        vi.advanceTimersByTime(1500);
      });
      expect(screen.queryByTestId("wave-banner")).toBeNull();
    }

    // 重开（runId 变为 2，wave 回到 1）：第 1 波横幅再次出现
    rerender(
      <GameUi
        snapshot={makeSnapshot({ runId: 2, phase: "playing", hud: { ...makeSnapshot().hud, wave: 1 } })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    expect(screen.getByTestId("wave-banner").textContent).toContain(expected[1]);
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

  test("暂停浮层响应恢复与重开，HUD 置为 inert 且 Tab 限定在弹层内", () => {
    const { actions, dispatch, startRun, cue } = makeActions();
    render(
      <GameUi
        snapshot={makeSnapshot({ phase: "paused" })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    const hudRoot = screen.getByTestId("hud-root");
    expect(hudRoot.hasAttribute("inert")).toBe(true);
    expect(screen.getByTestId("hud-follow").getAttribute("tabindex")).toBe("-1");
    expect(screen.getByTestId("hud-mute").getAttribute("tabindex")).toBe("-1");
    expect(screen.getByTestId("hud-pause").getAttribute("tabindex")).toBe("-1");

    const resumeBtn = screen.getByTestId("pause-resume");
    const muteBtn = screen.getByTestId("pause-mute");
    const pauseRoot = screen.getByTestId("pause-root");

    expect(document.activeElement).toBe(resumeBtn);

    fireEvent.keyDown(pauseRoot, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(muteBtn);

    fireEvent.keyDown(pauseRoot, { key: "Tab" });
    expect(document.activeElement).toBe(resumeBtn);

    fireEvent.click(resumeBtn);
    expect(dispatch).toHaveBeenCalledWith({ type: "resume" });
    expect(cue).toHaveBeenCalledWith("click");

    fireEvent.click(screen.getByTestId("pause-restart"));
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledTimes(2);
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

describe("升级三选一", () => {
  test("三个按钮分别发出 choose_upgrade 0/1/2，连选 3 次且成功不额外发 click，支持键盘焦点循环", () => {
    vi.useFakeTimers();
    const { actions, dispatch, cue } = makeActions();
    const { rerender } = render(
      <GameUi
        snapshot={makeSnapshot({ phase: "levelup", upgrade: makeUpgrade(3) })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    expect(screen.getByTestId("levelup-root").textContent).toContain("升级了，选一个");
    expect(screen.getByTestId("levelup-remaining").textContent).toContain("3");
    for (let i = 0; i < 6; i++) {
      expect(screen.getByTestId(`levelup-stat-${i}`)).toBeTruthy();
    }
    // valueText 原样显示
    expect(screen.getByTestId("levelup-option-0").textContent).toContain("+12");
    expect(screen.getByTestId("levelup-option-1").textContent).toContain("+15%");
    expect(screen.getByTestId("levelup-option-2").textContent).toContain("+66");

    // 键盘焦点自动落在选项 0，ArrowRight / Tab 限定在 3 个选项间循环（保护期内也可切换焦点）
    const opt0 = screen.getByTestId("levelup-option-0");
    const opt1 = screen.getByTestId("levelup-option-1");
    const opt2 = screen.getByTestId("levelup-option-2");
    expect(document.activeElement).toBe(opt0);

    fireEvent.keyDown(screen.getByTestId("levelup-root"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(opt1);
    fireEvent.keyDown(screen.getByTestId("levelup-root"), { key: "Tab" });
    expect(document.activeElement).toBe(opt2);
    fireEvent.keyDown(screen.getByTestId("levelup-root"), { key: "Tab" });
    expect(document.activeElement).toBe(opt0);

    // 保护期结束后，剩余 3 次逐次连选 0、1、2
    vi.advanceTimersByTime(UPGRADE_INPUT_GUARD_MS);
    fireEvent.click(opt0);
    expect(dispatch).toHaveBeenNthCalledWith(1, { type: "choose_upgrade", index: 0 });
    expect(cue).not.toHaveBeenCalled();

    rerender(
      <GameUi
        snapshot={makeSnapshot({ phase: "levelup", upgrade: makeUpgrade(2) })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    expect(screen.getByTestId("levelup-remaining").textContent).toContain("2");
    vi.advanceTimersByTime(UPGRADE_INPUT_GUARD_MS);
    fireEvent.click(screen.getByTestId("levelup-option-1"));
    expect(dispatch).toHaveBeenNthCalledWith(2, { type: "choose_upgrade", index: 1 });

    rerender(
      <GameUi
        snapshot={makeSnapshot({ phase: "levelup", upgrade: makeUpgrade(1) })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    expect(screen.getByTestId("levelup-remaining").textContent).toContain("1");
    vi.advanceTimersByTime(UPGRADE_INPUT_GUARD_MS);
    fireEvent.click(screen.getByTestId("levelup-option-2"));
    expect(dispatch).toHaveBeenNthCalledWith(3, { type: "choose_upgrade", index: 2 });
    expect(cue).not.toHaveBeenCalled();
  });

  test("升级双击防连点、长按重复键不生效，以及最后一次升级切到商店时的输入保护", () => {
    vi.useFakeTimers();
    const { actions, dispatch, cue } = makeActions();
    const { rerender } = render(
      <GameUi
        snapshot={makeSnapshot({ phase: "levelup", upgrade: makeUpgrade(2) })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    const opt0 = screen.getByTestId("levelup-option-0");
    // 刚出现时在保护窗内点击不生效
    fireEvent.click(opt0);
    expect(dispatch).not.toHaveBeenCalled();

    // 保护窗结束后双击：只触发一次 choose_upgrade
    vi.advanceTimersByTime(UPGRADE_INPUT_GUARD_MS);
    fireEvent.click(opt0);
    rerender(
      <GameUi
        snapshot={makeSnapshot({ phase: "levelup", upgrade: makeUpgrade(1) })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    // 120ms 后的双击第二下落在第二批选项的保护窗内，被吸收
    vi.advanceTimersByTime(120);
    fireEvent.click(screen.getByTestId("levelup-option-0"));
    expect(dispatch).toHaveBeenCalledTimes(1);

    // 保护期满后，按住回车（repeat: true）仍被拦住，不能连选
    vi.advanceTimersByTime(UPGRADE_INPUT_GUARD_MS);
    const repeatEnter = new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true });
    screen.getByTestId("levelup-option-0").dispatchEvent(repeatEnter);
    expect(repeatEnter.defaultPrevented).toBe(true);

    // 正常选完最后一次升级切入商店
    fireEvent.click(screen.getByTestId("levelup-option-0"));
    expect(dispatch).toHaveBeenCalledTimes(2);

    rerender(
      <GameUi
        snapshot={makeSnapshot({
          phase: "shop",
          slots: makeSlots(),
          shop: {
            cards: makeShopCards(),
            rerollPrice: 8,
            rerollBlock: null,
            canMergeAll: true,
            isFinalShop: false,
          },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    // 刚切入商店 100ms 内的误点（模拟最后一次升级双击第二下）不会买卡
    vi.advanceTimersByTime(100);
    fireEvent.click(screen.getByTestId("shop-buy-0"));
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(cue).not.toHaveBeenCalled();

    // 切入保护窗结束后，正常购买生效
    vi.advanceTimersByTime(UPGRADE_INPUT_GUARD_MS);
    fireEvent.click(screen.getByTestId("shop-buy-0"));
    expect(dispatch).toHaveBeenCalledTimes(3);
    expect(dispatch).toHaveBeenLastCalledWith({ type: "buy_card", index: 0 });
  });

  test("真引擎 seed=0 第 1 波不动：先选第一项，再双击最后一次升级第一项，切入商店后金币与武器不变", () => {
    vi.useFakeTimers();
    const engine = createEngine(gameContent);
    engine.dispatch({
      type: "start_run",
      config: { seed: 0, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true },
    });
    const idle = { moveX: 0, moveY: 0, pointer: null, dash: false };
    while (engine.getState().phase === "playing" || engine.getState().phase === "wave_sweep") {
      engine.step(idle);
    }
    expect(engine.getState().phase).toBe("levelup");
    const totalUpgrades = engine.getUiSnapshot().upgrade!.remaining;
    expect(totalUpgrades).toBeGreaterThanOrEqual(2);

    const actions: UiActions = {
      startRun: vi.fn(),
      dispatch: (cmd) => {
        const res = engine.dispatch(cmd);
        rerender(
          <GameUi
            snapshot={engine.getUiSnapshot()}
            settings={defaultSettings}
            actions={actions}
          />,
        );
        return res;
      },
      setMuted: vi.fn(),
      setFollowPointer: vi.fn(),
      cue: vi.fn(),
    };

    const { rerender } = render(
      <GameUi snapshot={engine.getUiSnapshot()} settings={defaultSettings} actions={actions} />,
    );

    // 逐次选到最后一次升级
    for (let left = totalUpgrades; left > 1; left--) {
      vi.advanceTimersByTime(UPGRADE_INPUT_GUARD_MS);
      fireEvent.click(screen.getByTestId("levelup-option-0"));
    }
    expect(engine.getState().phase).toBe("levelup");
    expect(engine.getUiSnapshot().upgrade!.remaining).toBe(1);

    // 最后一次升级：选第一项进入商店，紧接着 80ms 后模拟双击第二下落在商店首卡购买按钮
    vi.advanceTimersByTime(UPGRADE_INPUT_GUARD_MS);
    fireEvent.click(screen.getByTestId("levelup-option-0"));
    expect(engine.getState().phase).toBe("shop");

    const goldBefore = engine.getState().gold;
    const weaponsBefore = engine.getState().weapons.map((w) => (w ? `${w.weaponId}:${w.tier}` : null));

    vi.advanceTimersByTime(80);
    fireEvent.click(screen.getByTestId("shop-buy-0"));

    expect(engine.getState().gold).toBe(goldBefore);
    expect(engine.getState().weapons.map((w) => (w ? `${w.weaponId}:${w.tier}` : null))).toEqual(
      weaponsBefore,
    );
  });

  test("升级选择被引擎拒绝时发一次 denied", () => {
    vi.useFakeTimers();
    const { actions, cue } = makeActions(() => ({ ok: false, reason: "invalid_target" }));
    render(
      <GameUi
        snapshot={makeSnapshot({ phase: "levelup", upgrade: makeUpgrade(1) })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    vi.advanceTimersByTime(UPGRADE_INPUT_GUARD_MS);
    fireEvent.click(screen.getByTestId("levelup-option-0"));
    expect(cue).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("denied");
  });
});

describe("通关与阵亡结算", () => {
  test("通关两种副标题（双子全灭 / 撑满时间）立即弹出，不含灰盒文字，且只有一个重开按钮", () => {
    const { actions, startRun, cue } = makeActions();
    const baseResult = {
      outcome: "victory" as const,
      waveReached: 5,
      secondsPlayed: 168,
      kills: 180,
      goldCollected: 520,
      level: 8,
      dashCount: 14,
      topWeapon: { weaponId: "think_ray" as const, name: "深度思考射线", damage: 8420 },
      killedBy: null,
      clearReason: "bosses_dead" as const,
    };

    const { rerender } = render(
      <GameUi
        snapshot={makeSnapshot({ phase: "victory", result: baseResult })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    const root = screen.getByTestId("result-root");
    expect(screen.getByTestId("result-title").textContent).toBe("高墙拍碎了！");
    expect(screen.getByTestId("result-subtitle").textContent).toBe("双子已被击倒");
    expect(root.textContent).not.toContain("灰盒");
    expect(root.textContent).toContain("第 5 波");
    expect(root.textContent).toContain("2 分 48 秒");
    expect(root.textContent).toContain("180");
    expect(root.textContent).toContain("520");
    expect(root.textContent).toContain("Lv.8");
    expect(root.textContent).toContain("14");
    expect(root.textContent).toContain("深度思考射线（8420 伤害）");
    expect(within(root).getAllByRole("button")).toHaveLength(1);

    rerender(
      <GameUi
        snapshot={makeSnapshot({
          phase: "victory",
          result: { ...baseResult, clearReason: "timeout" },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    expect(screen.getByTestId("result-subtitle").textContent).toBe("你撑到了最后");

    fireEvent.click(screen.getByTestId("result-restart"));
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("click");
  });

  test("阵亡 0.6 秒内不弹结算页且屏蔽 Enter/Space，0.6 秒后显示死因与波次；0.6 秒内卸载不报错", () => {
    vi.useFakeTimers();
    const { actions, startRun } = makeActions();
    const bugDeathSnap = makeSnapshot({
      runId: 3,
      phase: "gameover",
      hud: { ...makeSnapshot().hud, hp: 0, wave: 3 },
      result: {
        outcome: "gameover",
        waveReached: 3,
        secondsPlayed: 72,
        kills: 78,
        goldCollected: 282,
        level: 5,
        dashCount: 12,
        topWeapon: { weaponId: "whale_gun", name: "小鲸鱼水炮", damage: 1944 },
        killedBy: { enemyId: "popup_bug", name: "弹窗虫" },
        clearReason: null,
      },
    });

    const { rerender } = render(
      <GameUi snapshot={bugDeathSnap} settings={defaultSettings} actions={actions} />,
    );

    // 0.6 秒内：没有结算页、保留 HUD（inert）、Enter 和 Space 不会触发重开
    expect(screen.queryByTestId("result-root")).toBeNull();
    expect(screen.getByTestId("hud-root").hasAttribute("inert")).toBe(true);
    expect(screen.getByTestId("gameover-hold")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: " " });
    expect(startRun).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(599);
    });
    expect(screen.queryByTestId("result-root")).toBeNull();

    // 满 0.6 秒后弹出结算页，展示死因名称和止步波次
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId("result-title").textContent).toBe("上下文用完了");
    expect(screen.getByTestId("result-subtitle").textContent).toBe("被「弹窗虫」击倒，止步第 3 波");
    expect(document.activeElement).toBe(screen.getByTestId("result-restart"));

    // 换双子击倒夹具
    rerender(
      <GameUi
        snapshot={makeSnapshot({
          runId: 4,
          phase: "gameover",
          hud: { ...makeSnapshot().hud, hp: 0, wave: 5 },
          result: {
            ...bugDeathSnap.result!,
            waveReached: 5,
            killedBy: { enemyId: "gemini_twin", name: "Gemini 双子" },
          },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    expect(screen.queryByTestId("result-root")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.getByTestId("result-subtitle").textContent).toBe("被「Gemini 双子」击倒，止步第 5 波");

    // 0.6 秒内卸载组件不报错
    const { unmount } = render(
      <GameUi
        snapshot={makeSnapshot({
          runId: 5,
          phase: "gameover",
          result: bugDeathSnap.result,
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    unmount();
    expect(() => {
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }).not.toThrow();
  });

  test("阵亡后一直按住回车或空格跨过 0.6 秒不会自动重开，松开再重新按下才算", () => {
    vi.useFakeTimers();
    const { actions, startRun } = makeActions();
    render(
      <GameUi
        snapshot={makeSnapshot({
          runId: 6,
          phase: "gameover",
          result: {
            outcome: "gameover",
            waveReached: 3,
            secondsPlayed: 70,
            kills: 50,
            goldCollected: 200,
            level: 4,
            dashCount: 5,
            topWeapon: null,
            killedBy: { enemyId: "popup_bug", name: "弹窗虫" },
            clearReason: null,
          },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    // 0.6 秒期间一直按住 Enter 和 Space
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: " " });
    act(() => {
      vi.advanceTimersByTime(600);
    });

    const restartBtn = screen.getByTestId("result-restart");
    expect(document.activeElement).toBe(restartBtn);

    // 跨过 0.6 秒后按住 Enter 的自动重复事件必须被拦住
    const repeatEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    restartBtn.dispatchEvent(repeatEnter);
    expect(repeatEnter.defaultPrevented).toBe(true);
    expect(startRun).not.toHaveBeenCalled();

    // 跨过 0.6 秒后松开此前一直按住的 Space（无挂载后新的 keydown）不能触发重开
    const heldSpaceUp = new KeyboardEvent("keyup", {
      key: " ",
      bubbles: true,
      cancelable: true,
    });
    restartBtn.dispatchEvent(heldSpaceUp);
    expect(heldSpaceUp.defaultPrevented).toBe(true);
    // 即使浏览器同步派发了合成 click，也会被忽略
    fireEvent.click(restartBtn);
    expect(startRun).not.toHaveBeenCalled();

    // 松开后在结算页上重新按下 Space 并松开 -> 正常触发重开
    const freshSpaceDown = new KeyboardEvent("keydown", {
      key: " ",
      repeat: false,
      bubbles: true,
      cancelable: true,
    });
    restartBtn.dispatchEvent(freshSpaceDown);
    expect(freshSpaceDown.defaultPrevented).toBe(false);
    const freshSpaceUp = new KeyboardEvent("keyup", {
      key: " ",
      bubbles: true,
      cancelable: true,
    });
    restartBtn.dispatchEvent(freshSpaceUp);
    expect(freshSpaceUp.defaultPrevented).toBe(false);
    fireEvent.click(restartBtn);
    expect(startRun).toHaveBeenCalledTimes(1);
  });
});

describe("商店展示、statLines 顺序、操作拒判与键盘合并", () => {
  test("显示全部必需 testid、1 行与 4 行 statLines、满槽直购提示及 5 波离开按钮文案", () => {
    const { actions } = makeActions();
    const snap = makeSnapshot({
      phase: "shop",
      hud: { ...makeSnapshot().hud, wave: 2, lastWave: 5 },
      slots: makeSlots(),
      shop: {
        cards: makeShopCards(),
        rerollPrice: 8,
        rerollBlock: null,
        canMergeAll: true,
        isFinalShop: false,
      },
    });
    const { rerender } = render(
      <GameUi snapshot={snap} settings={defaultSettings} actions={actions} />,
    );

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
    expect(screen.getByTestId("shop-leave").textContent).toBe("进入第 3 波");

    const card0Lines = within(screen.getByTestId("shop-card-0"))
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(card0Lines).toEqual(["伤害20", "射击间隔0.55s", "放置间隔3.8s", "存在9s"]);

    expect(screen.getByTestId("shop-card-merge-0").textContent).toContain("槽 5");

    const card2Lines = within(screen.getByTestId("shop-card-2"))
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(card2Lines).toEqual(["最大血量+20"]);

    // isFinalShop 仅测试配置出现：显示「离开商店」，不含灰盒字样
    rerender(
      <GameUi
        snapshot={makeSnapshot({
          ...snap,
          shop: { ...snap.shop!, isFinalShop: true },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    expect(screen.getByTestId("shop-leave").textContent).toBe("离开商店");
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
            isFinalShop: false,
          },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    fireEvent.click(screen.getByTestId("shop-buy-1"));
    expect(dispatch).not.toHaveBeenCalled();
    expect(cue).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("denied");

    fireEvent.click(screen.getByTestId("shop-buy-2"));
    expect(dispatch).not.toHaveBeenCalled();
    expect(cue).toHaveBeenCalledTimes(2);
    expect(cue).toHaveBeenLastCalledWith("denied");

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

    fireEvent.click(screen.getByTestId("shop-slot-merge-0"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "merge_weapons", slotA: 0, slotB: 1 });

    fireEvent.click(screen.getByTestId("shop-slot-sell-0"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "sell_weapon", slot: 0 });

    const dispatchCountBefore = dispatch.mock.calls.length;
    fireEvent.click(screen.getByTestId("shop-slot-sell-4"));
    expect(dispatch.mock.calls.length).toBe(dispatchCountBefore);
    expect(cue).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenLastCalledWith("denied");

    fireEvent.click(screen.getByTestId("shop-leave"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "leave_shop" });
    expect(cue).toHaveBeenLastCalledWith("click");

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

  test("点选两槽手动合并被引擎拒绝时发一次 denied，提示区分于一键合并且取消选择后清除", () => {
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
            canMergeAll: false,
            isFinalShop: false,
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
    expect(screen.getByRole("status").textContent).toBe("这两把武器不能合并");

    fireEvent.click(screen.getByTestId("shop-slot-0"));
    expect(screen.getByRole("status").textContent).toBe("");

    fireEvent.click(screen.getByTestId("shop-merge-all"));
    expect(screen.getByRole("status").textContent).toBe("无可合并武器");
  });

  test("三把相同武器时，选中槽 3 再点槽 2 合并按钮应合并槽 3 与槽 2", () => {
    const { actions, dispatch } = makeActions();
    const tripleSlots: (SlotView | null)[] = [
      {
        slot: 0,
        weaponId: "whale_gun",
        name: "小鲸鱼水炮",
        icon: "🐋",
        tier: 1,
        sellPrice: 14,
        sellBlock: null,
        mergeWith: [1, 2],
      },
      {
        slot: 1,
        weaponId: "whale_gun",
        name: "小鲸鱼水炮",
        icon: "🐋",
        tier: 1,
        sellPrice: 14,
        sellBlock: null,
        mergeWith: [0, 2],
      },
      {
        slot: 2,
        weaponId: "whale_gun",
        name: "小鲸鱼水炮",
        icon: "🐋",
        tier: 1,
        sellPrice: 14,
        sellBlock: null,
        mergeWith: [0, 1],
      },
      null,
      null,
      null,
    ];

    render(
      <GameUi
        snapshot={makeSnapshot({
          phase: "shop",
          slots: tripleSlots,
          shop: {
            cards: makeShopCards(),
            rerollPrice: 8,
            rerollBlock: null,
            canMergeAll: true,
            isFinalShop: false,
          },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    fireEvent.click(screen.getByTestId("shop-slot-select-2"));
    expect(screen.getByTestId("shop-slot-select-2").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByTestId("shop-slot-merge-2")).toBeNull();
    expect(screen.getByTestId("shop-slot-1").textContent).toContain("点此合并→槽 2");

    fireEvent.click(screen.getByTestId("shop-slot-merge-1"));
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: "merge_weapons", slotA: 2, slotB: 1 });
  });

  test("武器槽使用原生 button 选中合并且 Escape 取消选中（不依赖 keydown 拦截 Space 避免 Firefox 双触发）", () => {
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
            isFinalShop: false,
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

    // 模拟按钮激活（鼠标或浏览器原生 Enter/Space）选中，再按 Escape 取消
    slot0Btn.focus();
    expect(document.activeElement).toBe(slot0Btn);
    fireEvent.click(slot0Btn);
    expect(slot0Btn.getAttribute("aria-pressed")).toBe("true");
    expect(cue).toHaveBeenLastCalledWith("click");

    fireEvent.keyDown(slot0Btn, { key: "Escape" });
    expect(slot0Btn.getAttribute("aria-pressed")).toBe("false");
    expect(dispatch).not.toHaveBeenCalled();

    // 若浏览器在 Space keydown 后紧跟一次合成 click，不应在 keydown 阶段提前触发二次反转
    fireEvent.keyDown(slot0Btn, { key: " " });
    expect(slot0Btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(slot0Btn);
    expect(slot0Btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(slot1Btn);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: "merge_weapons", slotA: 0, slotB: 1 });
    expect(slot0Btn.getAttribute("aria-pressed")).toBe("false");
  });

  test("鼠标点选武器槽后焦点留在 document.body（WebKit 行为）时，按 Esc 仍能取消选中", () => {
    const { actions, cue } = makeActions();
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
            isFinalShop: false,
          },
        })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    const slot0Btn = screen.getByTestId("shop-slot-select-0");
    fireEvent.click(slot0Btn);
    expect(slot0Btn.getAttribute("aria-pressed")).toBe("true");

    // 模拟 WebKit 鼠标点按钮不获焦：activeElement 保持在 document.body
    slot0Btn.blur();
    expect(document.activeElement).toBe(document.body);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(slot0Btn.getAttribute("aria-pressed")).toBe("false");
    expect(cue).toHaveBeenLastCalledWith("click");
  });
});

describe("v3 战斗提示", () => {
  function mountHud() {
    vi.useFakeTimers();
    const { actions } = makeActions();
    const base = makeSnapshot();
    const view = (hud: Partial<UiSnapshot["hud"]>, phase: UiSnapshot["phase"] = "playing", runId = 1) => (
      <GameUi
        snapshot={{ ...base, phase, runId, hud: { ...base.hud, wave: 5, ...hud } }}
        settings={defaultSettings}
        actions={actions}
      />
    );
    const { rerender } = render(view({}));
    return (...args: Parameters<typeof view>) => rerender(view(...args));
  }

  const alert = () => screen.queryByTestId("hud-alert-banner");
  const twin = { id: 3, index: 0, enemyId: "gemini_twin", name: "Gemini", hp: 800, maxHp: 3200 } as const;
  const node = { id: 1, state: "active", secondsLeft: 22, playerInside: false, progress: 0, decaying: false } as const;

  test("双子共享切态只提示一次，倒计时刷新和一只阵亡不延长横幅", () => {
    const update = mountHud();
    update({ bosses: [twin] });
    expect(alert()).toBeNull();
    const god = { ...twin, bossPhase: "god", bossPhaseSecondsLeft: 4.2, invulnerable: true } as const;
    const other = { ...god, id: 4, index: 1 };
    update({ bosses: [god, other] });
    expect(alert()?.textContent).toBe("Gemini 成神暴走！注意躲避！");
    expect(screen.getByTestId("hud-boss-phase-0").textContent).toBe("⚡ 成神无敌 4.2s");
    act(() => vi.advanceTimersByTime(900));
    update({ bosses: [{ ...other, bossPhaseSecondsLeft: 3.3 }] });
    act(() => vi.advanceTimersByTime(299));
    expect(alert()).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(alert()).toBeNull();
    update({ bosses: [{ ...twin, bossPhase: "burnout", damageTakenMul: 1.5, bossPhaseSecondsLeft: 3.8 }] });
    expect(alert()?.textContent).toBe("Gemini 算力过载歇菜！全火力输出！");
    expect(screen.getByTestId("hud-boss-phase-0").textContent).toBe("💦 歇菜易伤 ×1.5 · 3.8s");
    update({ bosses: [{ ...twin, bossPhase: "normal" }] });
    expect(screen.queryByTestId("hud-boss-phase-0")).toBeNull();
  });

  test("节点预告、激活、进圈、衰减、占满与超频结束", () => {
    const update = mountHud();
    update({ dataNode: { ...node, state: "warning", secondsLeft: 2 } });
    expect(alert()?.textContent).toContain("定位");
    update({ dataNode: node });
    expect(alert()?.textContent).toContain("已激活");
    update({ dataNode: { ...node, playerInside: true, progress: 0.6 } });
    expect(screen.getByTestId("hud-data-node-status").textContent).toBe("60%");
    update({ dataNode: { ...node, decaying: true, progress: 0.5 } });
    expect(screen.getByTestId("hud-data-node-status").textContent).toBe("衰减 50%");
    update({ dataNode: null, nodesCaptured: 1, overclockSecondsLeft: 3, overclockDurationSec: 6 });
    expect(alert()?.textContent).toContain("占领成功");
    const bar = screen.getByTestId("hud-overclock");
    expect(bar.textContent).toContain("+25% 伤害/攻速");
    expect(bar.textContent).toContain("3.0s");
    expect(bar.querySelector<HTMLElement>(".ui-meter-fill")?.style.width).toBe("50%");
    update({ nodesCaptured: 1, overclockSecondsLeft: 0 });
    expect(screen.queryByTestId("hud-overclock")).toBeNull();
  });

  test("直接激活时提示，暂停恢复、超时消失和换局不误报", () => {
    const update = mountHud();
    update({ dataNode: node });
    expect(alert()?.textContent).toContain("已激活");
    update({ dataNode: node }, "paused");
    update({ dataNode: node });
    expect(alert()).toBeNull();
    update({ dataNode: null, nodesCaptured: 0 });
    expect(alert()).toBeNull();
    update({ nodesCaptured: 1 }, "playing", 2);
    expect(alert()).toBeNull();
  });

  const burnout = { ...twin, bossPhase: "burnout", damageTakenMul: 1.5 } as const;

  test.each([0, 55])("双子切态后 %ims 占满，立即显示超频，警示满 1.2s 后才显示奖励", (delay) => {
    const update = mountHud();
    if (delay) {
      update({ bosses: [burnout], dataNode: node });
      act(() => vi.advanceTimersByTime(delay));
    }
    update({ bosses: [burnout], nodesCaptured: 1, overclockSecondsLeft: 6, overclockDurationSec: 6 });
    expect(screen.getByTestId("hud-overclock-timer").textContent).toBe("6.0s");
    act(() => vi.advanceTimersByTime(1199 - delay));
    expect(alert()?.textContent).toContain("全火力输出");
    act(() => vi.advanceTimersByTime(1));
    expect(alert()?.textContent).toContain("占领成功");
    act(() => vi.advanceTimersByTime(1200));
    expect(alert()).toBeNull();
  });

  test.each(["暂停", "换局"])("%s清掉双子警示和待显示的占领奖励", (mode) => {
    const update = mountHud();
    const hud = { bosses: [burnout], nodesCaptured: 1 };
    update({ bosses: [burnout] });
    update(hud);
    if (mode === "暂停") {
      update(hud, "paused");
      update(hud);
    } else {
      update({}, "playing", 2);
    }
    expect(alert()).toBeNull();
    act(() => vi.advanceTimersByTime(1200));
    expect(alert()).toBeNull();
  });

  test.each([
    [87 / 300, 29],
    [0.2899999999999999, 28],
    [299 / 300, 99],
    [298.75 / 300, 99],
    [1 - Number.EPSILON, 99],
    [1, 100],
  ])("节点进度 %f 在进圈与衰减时均向下取整为 %i%%，保留倒计时", (progress, expected) => {
    const update = mountHud();
    for (const decaying of [false, true]) {
      update({ bosses: [burnout], dataNode: { ...node, progress, playerInside: !decaying, decaying } });
      const label = decaying ? "衰减 " : "";
      expect(screen.getByTestId("hud-data-node-status").textContent).toBe(`${label}${expected}%`);
      expect(screen.getByTestId("hud-data-node").querySelector<HTMLElement>(".ui-meter-node")?.style.width)
        .toBe(`${expected}%`);
      expect(screen.getByTestId("hud-node-timer").textContent).toBe("22s");
    }
  });
});

describe("v4 机房改造", () => {
  // jsdom 没有实现原生模态框方法，浏览器的焦点隔离另行用 Chrome 验证。
  beforeEach(() => {
    const proto = HTMLDialogElement.prototype;
    const original = { showModal: proto.showModal, close: proto.close };
    proto.showModal = function () { this.open = true; };
    proto.close = function () { this.open = false; };
    return () => { Object.assign(proto, original); };
  });

  function makeMeta(storage: MetaView["storage"] = "persistent"): MetaView {
    return {
      storage,
      save: {
        version: 1, shards: 71, totalShardsEarned: 96, runsPlayed: 2, victories: 1,
        ranks: { meta_hp: 1, meta_dmg: 0, meta_spd: 0, meta_move: 0, meta_gold: 0, meta_greed: 0 },
      },
      metaBonuses: { maxHp: 8 }, metaStartGold: 0, metaShardBonusPct: 0,
      upgrades: META_UPGRADE_IDS.map((id, i) => ({
        id, name: ["机柜装甲", "显卡超频", "推理加速", "低延迟走位", "初始算力预算", "蒸馏回流"][i]!,
        perRank: id === "meta_greed" ? { metaBonuses: { goldDropPct: 8 }, metaShardBonusPct: 15 }
          : { metaBonuses: { maxHp: 8 } },
        rank: i === 0 ? 1 : 0, prices: [25, 55], nextPrice: i === 0 ? 55 : 25, canBuy: true,
      })),
    };
  }

  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const open = () => fireEvent.click(screen.getByTestId("meta-open"));
  function mount(meta = makeMeta()) {
    const { actions, cue, startRun } = makeActions();
    const buy = vi.fn(async () => true);
    const refund = vi.fn(async () => true);
    const clear = vi.fn(async (_confirmed: boolean) => true);
    // 用延迟事务替身覆盖锁等待，兼容底座的同步操作。
    Object.assign(actions, { buyMetaUpgrade: buy, refundMeta: refund, clearMeta: clear });
    const view = (value: MetaView, runId = 1) => (
      <GameUi snapshot={makeSnapshot({ phase: "title", runId })} settings={defaultSettings}
        actions={actions} meta={value} />
    );
    const { rerender } = render(view(meta));
    return { cue, startRun, buy, refund, clear,
      update: (value: MetaView, runId = 1) => rerender(view(value, runId)) };
  }

  test.each([
    ["invalid", "原存档异常"], ["unavailable", "进度可能无法保存"], ["memory", "进度不会保存到本地"],
  ] as const)("存储状态 %s 在入口和面板中明示", (storage, text) => {
    mount(makeMeta(storage));
    expect(screen.getByRole("status").textContent).toContain(text);
    open();
    expect(screen.getByRole("dialog").textContent).toContain(text);
  });

  test("外部存档冲突时提示刷新，撤销确认并禁用写操作", () => {
    const { update, clear } = mount();
    open();
    click("清空全部存档");
    const conflict = makeMeta();
    Object.assign(conflict, { storage: "conflict" });
    update(conflict);
    const room = screen.getByRole("dialog");
    expect(room.textContent).toContain("请刷新后再操作");
    expect(screen.queryByText("确认清空")).toBeNull();
    expect(screen.getByTestId("meta_hp").hasAttribute("disabled")).toBe(true);
    expect(screen.queryByLabelText("可升级")).toBeNull();
    expect(clear).not.toHaveBeenCalled();
    click("返回");
  });

  test("六项改造按快照更新，等待购买时拦截连点，不发成功音", async () => {
    const { buy, cue, update } = mount();
    let finish!: (ok: boolean) => void;
    buy.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    open();
    const room = screen.getByRole("dialog");
    expect(room.querySelectorAll("section")).toHaveLength(6);
    expect(room.textContent).toContain("每级 金币 +8% · 结晶 +15%");
    expect(room.textContent).toContain("当前 生命 +8");
    expect(screen.getByLabelText("可升级")).toBeTruthy();
    cue.mockClear();
    const hp = screen.getByTestId("meta_hp");
    fireEvent.click(hp);
    fireEvent.click(hp);
    click("免费洗点");
    expect(buy).toHaveBeenCalledExactlyOnceWith("meta_hp");
    expect(room.textContent).toContain("处理中");
    expect(room.textContent).not.toContain("已升级");
    expect(screen.queryByText("确认洗点")).toBeNull();
    await act(async () => finish(true));
    expect(room.textContent).toContain("机柜装甲已升级");
    expect(cue).not.toHaveBeenCalled();
    const next = makeMeta();
    next.save.shards = 16;
    next.metaBonuses.maxHp = 16;
    next.upgrades = next.upgrades.map(row => ({ ...row, canBuy: false,
      ...(row.id === "meta_hp" ? { rank: 2, nextPrice: null } : {}) }));
    update(next);
    expect(room.textContent).toContain("当前 生命 +16");
    expect(hp.textContent).toBe("已满级");
    expect(screen.queryByLabelText("可升级")).toBeNull();
    fireEvent.click(hp);
    fireEvent.click(screen.getByTestId("meta_gold"));
    expect(buy).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenLastCalledWith("denied");
  });

  test.each(["免费洗点", "清空全部存档"])("%s 取消不提交，确认后等待单次事务完成", async (name) => {
    const { refund, clear, cue } = mount();
    const clearing = name === "清空全部存档";
    const action = clearing ? clear : refund;
    let finish!: (ok: boolean) => void;
    action.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; }));
    open();
    click(name);
    expect(document.activeElement?.textContent).toBe("取消");
    click("取消");
    expect(action).not.toHaveBeenCalled();
    click(name);
    cue.mockClear();
    const button = screen.getByText(clearing ? "确认清空" : "确认洗点");
    fireEvent.click(button);
    fireEvent.click(button);
    expect(action).toHaveBeenCalledTimes(1);
    if (clearing) expect(clear).toHaveBeenCalledWith(true);
    expect(screen.getByText("处理中…")).toBeTruthy();
    await act(async () => finish(true));
    expect(screen.getByText(clearing ? "成长存档已清空" : "洗点完成，结晶已全部返还")).toBeTruthy();
    expect(cue).not.toHaveBeenCalled();
  });

  test("事务返回 false 或拒绝时恢复控件，仅发拒绝提示", async () => {
    const { buy, refund, cue } = mount(makeMeta("unavailable"));
    buy.mockRejectedValueOnce(new Error("lock"));
    refund.mockResolvedValueOnce(false);
    open();
    for (const [name, confirm, error] of [
      ["", "", "升级失败，请重试"],
      ["免费洗点", "确认洗点", "洗点失败，未返还结晶"],
    ] as const) {
      if (name) click(name);
      cue.mockClear();
      await act(async () => {
        if (confirm) click(confirm);
        else fireEvent.click(screen.getByTestId("meta_hp"));
      });
      expect(screen.getByText(error)).toBeTruthy();
      expect(cue).toHaveBeenCalledExactlyOnceWith("denied");
      expect(screen.getByTestId("meta_hp").hasAttribute("disabled")).toBe(false);
    }
  });

  test.each(["返回 false", "异步拒绝"])("清档%s 时只提示结果未确认，保留存储提示", async (mode) => {
    const { clear, cue } = mount(makeMeta("unavailable"));
    if (mode === "返回 false") clear.mockResolvedValueOnce(false);
    else clear.mockRejectedValueOnce(new Error("storage"));
    open();
    click("清空全部存档");
    cue.mockClear();
    await act(async () => { click("确认清空"); });
    const room = within(screen.getByRole("dialog"));
    expect(room.getByText("清档未确认，请重新打开后核对")).toBeTruthy();
    expect(room.getByText(/进度可能无法保存/)).toBeTruthy();
    expect(room.queryByText("成长存档已清空")).toBeNull();
    expect(room.getByText("清空全部存档").hasAttribute("disabled")).toBe(false);
    expect(cue).toHaveBeenCalledExactlyOnceWith("denied");
  });

  test("清档等待中发生冲突，迟到的失败反馈不替换冲突提示", async () => {
    const { clear, update } = mount();
    let finish!: (ok: boolean) => void;
    clear.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    open();
    click("清空全部存档");
    click("确认清空");
    update(makeMeta("conflict"));
    await act(async () => finish(false));
    const room = within(screen.getByRole("dialog"));
    expect(room.getByText(/请刷新后再操作/)).toBeTruthy();
    expect(room.queryByText(/清档未确认/)).toBeNull();
    expect(room.getByText("清空全部存档").hasAttribute("disabled")).toBe(true);
  });

  test("换局后不显示旧事务的失败或发出拒绝音", async () => {
    const { buy, cue, update } = mount();
    let finish!: (ok: boolean) => void;
    buy.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    open();
    fireEvent.click(screen.getByTestId("meta_hp"));
    update(makeMeta(), 2);
    open();
    cue.mockClear();
    await act(async () => finish(false));
    expect(screen.queryByText(/升级失败/)).toBeNull();
    expect(cue).not.toHaveBeenCalled();
  });

  function resultSnapshot(phase: "victory" | "gameover", runId = 1) {
    return makeSnapshot({ phase, runId, result: {
      outcome: phase, waveReached: 5, secondsPlayed: 120, kills: 150, goldCollected: 20, level: 6,
      dashCount: 9, topWeapon: null, killedBy: null, clearReason: null, shardsEarned: 96,
      shardBreakdown: { waves: 50, kills: 10, nodes: 12, grok: 0, gemini: 0, gpt: 0, victory: 0, bonus: 24 },
    } });
  }

  test.each(["victory", "gameover"] as const)("%s 产出与入账分开显示，仅跟随本局五态，不发结算音", phase => {
    vi.useFakeTimers();
    const { actions, cue } = makeActions();
    const view = (settlement?: MetaView["settlement"], runId = 1) => (
      <GameUi snapshot={resultSnapshot(phase, runId)} settings={defaultSettings}
        actions={actions} meta={{ ...makeMeta(), settlement }} />
    );
    const { rerender } = render(view());
    act(() => vi.advanceTimersByTime(600));
    const status = () => screen.getByTestId("shard-settlement").textContent;
    expect(status()).toBe("入账状态未确认");
    for (const [state, label] of [
      ["pending", "入账处理中"],
      ["session", "仅本页有效，未保存"],
      ["credited", "已到账并保存"],
      ["cleared", "已清档"],
      ["failed", "入账失败"],
    ] as const) {
      rerender(view({ runId: 1, status: state }));
      expect(status()).toBe(label);
      expect(screen.getByText("本局产出 96 算力结晶")).toBeTruthy();
    }
    rerender(<GameUi snapshot={makeSnapshot({ runId: 2 })} settings={defaultSettings}
      actions={actions} meta={{ ...makeMeta(), settlement: { runId: 1, status: "credited" } }} />);
    expect(screen.queryByTestId("shard-settlement")).toBeNull();
    rerender(view({ runId: 1, status: "credited" }, 2));
    act(() => vi.advanceTimersByTime(600));
    expect(status()).toBe("入账状态未确认");
    rerender(view({ runId: 2, status: "pending" }, 2));
    expect(status()).toBe("入账处理中");
    rerender(view({ runId: 1, status: "credited" }, 2));
    expect(status()).toBe("入账处理中");
    rerender(view({ runId: 2, status: "credited" }, 2));
    expect(status()).toBe("已到账并保存");
    rerender(view({ runId: 1, status: "failed" }, 2));
    expect(status()).toBe("已到账并保存");
    rerender(view(undefined, 2));
    expect(status()).toBe("入账状态未确认");
    expect(cue).not.toHaveBeenCalled();
  });

  test.each(["victory", "gameover"] as const)("%s 展示八项明细和余额，键盘可进入机房，不重复发结算音", phase => {
    vi.useFakeTimers();
    const { actions, cue, startRun } = makeActions();
    const snapshot = resultSnapshot(phase);
    render(<GameUi snapshot={snapshot} settings={defaultSettings} actions={actions} meta={makeMeta()} />);
    act(() => vi.advanceTimersByTime(600));
    const details = screen.getByRole("region", { name: "本局结晶明细" });
    expect(details.textContent).toContain("本局产出 96 算力结晶");
    expect(details.textContent).toContain("回流加成 +24");
    expect(details.querySelectorAll("b")).toHaveLength(8);
    expect(cue).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByTestId("result-restart"), { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByTestId("meta-open"));
    expect(document.activeElement?.textContent).toContain("算力结晶 71");
    open();
    click("返回");
    expect(startRun).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByTestId("meta-open"));
  });
});

describe("v5 八波进度与合规总裁", () => {
  const gpt = {
    id: 8, enemyId: "gpt_boss", index: 0, name: "合规总裁 GPT", hp: 4399, maxHp: 8800,
  } as const;
  const hud = { ...makeSnapshot().hud, wave: 8, lastWave: 8, obstacleCount: 0 };

  function mount(initial: UiSnapshot) {
    const { actions, cue } = makeActions();
    const view = (snapshot: UiSnapshot) => (
      <GameUi snapshot={snapshot} settings={defaultSettings} actions={actions} />
    );
    const { rerender } = render(view(initial));
    return { cue, update: (snapshot: UiSnapshot) => rerender(view(snapshot)) };
  }

  test("标题、开波、暂停和第七波商店使用快照的八波进度", () => {
    const { update } = mount(makeSnapshot({ phase: "title", hud: { ...hud, wave: 0 } }));
    expect(screen.getByText("8 波生存挑战")).toBeTruthy();
    for (const [wave, text] of [[5, "占领节点"], [6, "黑心双子"], [7, "混战"], [8, "合规总裁 GPT"]] as const) {
      update(makeSnapshot({ hud: { ...hud, wave } }));
      expect(screen.getByTestId("hud-wave").textContent).toBe(`第 ${wave} / 8 波`);
      expect(screen.getByTestId("wave-banner").textContent).toContain(text);
    }
    update(makeSnapshot({ phase: "paused", hud }));
    expect(screen.getByTestId("pause-root").textContent).toContain("第 8 / 8 波");
    update(makeSnapshot({
      phase: "shop", hud: { ...hud, wave: 7 }, slots: makeSlots(),
      shop: { cards: makeShopCards(), rerollPrice: 8, rerollBlock: null, canMergeAll: true, isFinalShop: false },
    }));
    expect(screen.getByTestId("shop-leave").textContent).toBe("进入第 8 波");
    update(makeSnapshot({ hud: { ...hud, wave: 5, lastWave: 5 } }));
    expect(screen.getByTestId("wave-banner").textContent).not.toContain("双子");
    update(makeSnapshot({ hud: { ...hud, wave: 1, lastWave: 1 } }));
    expect(screen.getByTestId("wave-banner").textContent).toContain("单波挑战");
  });

  test("GPT 阶段以快照为准，实体墙数量变化时才显示穿墙提示，清场移除", () => {
    const { update } = mount(makeSnapshot({ hud: { ...hud, bosses: [{ ...gpt, gptPhase: 1 }] } }));
    expect(screen.getByTestId("hud-boss-0").getAttribute("data-boss-color")).toBe("#10b981");
    expect(screen.getByTestId("hud-gpt-phase").textContent).toContain("一阶段");
    expect(screen.queryByTestId("hud-wall-hint")).toBeNull();
    for (const obstacleCount of [2, 6, 1]) {
      update(makeSnapshot({ hud: { ...hud, obstacleCount, bosses: [{ ...gpt, gptPhase: 2 }] } }));
      expect(screen.getByTestId("hud-gpt-phase").textContent).toContain("二阶段 · 全面免责");
      expect(screen.getByTestId("hud-wall-hint").textContent).toContain(`免责墙 ×${obstacleCount} · Space 冲刺穿墙`);
    }
    update(makeSnapshot({ hud: { ...hud, bosses: [gpt] } }));
    expect(screen.queryByTestId("hud-gpt-phase")).toBeNull();
    expect(screen.queryByTestId("hud-wall-hint")).toBeNull();
    update(makeSnapshot({ phase: "wave_sweep", hud }));
    expect(screen.queryByTestId("hud-boss-0")).toBeNull();
  });

  test("二阶段与节点同帧时仅显示一条横幅，墙数刷新不延长警示", () => {
    vi.useFakeTimers();
    const bosses = [{ ...gpt, gptPhase: 2 as const }];
    const dataNode = { id: 3, state: "active" as const, secondsLeft: 22, progress: 0, playerInside: false, decaying: false };
    const { update, cue } = mount(makeSnapshot({ hud: { ...hud, bosses, dataNode, obstacleCount: 3 } }));
    expect(screen.queryByTestId("wave-banner")).toBeNull();
    expect(screen.getByTestId("hud-alert-banner").textContent).toContain("全面免责");
    act(() => vi.advanceTimersByTime(600));
    update(makeSnapshot({ hud: { ...hud, bosses, obstacleCount: 2, nodesCaptured: 1, overclockSecondsLeft: 6 } }));
    expect(screen.getByTestId("hud-overclock")).toBeTruthy();
    act(() => vi.advanceTimersByTime(600));
    expect(screen.getByTestId("hud-alert-banner").textContent).toContain("占领成功");
    act(() => vi.advanceTimersByTime(1200));
    expect(screen.queryByTestId("hud-alert-banner")).toBeNull();
    expect(cue).not.toHaveBeenCalled();
  });

  test.each(["bosses_dead", "timeout", "gameover"] as const)("八波结算 %s 保留实际击杀、拆墙与结晶明细", mode => {
    vi.useFakeTimers();
    const phase = mode === "gameover" ? "gameover" : "victory";
    const killed = mode === "bosses_dead";
    mount(makeSnapshot({ phase, hud, result: {
      outcome: phase, waveReached: 8, secondsPlayed: 300, kills: 410, goldCollected: 230,
      level: 15, dashCount: 11, topWeapon: null, gptKills: killed ? 1 : 0, wallsDestroyed: 7,
      killedBy: mode === "gameover" ? { enemyId: "gpt_boss", name: "合规总裁 GPT" } : null,
      clearReason: mode === "gameover" ? null : mode, shardsEarned: killed ? 140 : 80,
      shardBreakdown: { waves: 80, kills: 0, nodes: 0, grok: 0, gemini: 0, gpt: killed ? 60 : 0, victory: 0, bonus: 0 },
    } }));
    act(() => vi.advanceTimersByTime(600));
    expect(screen.getByTestId("result-subtitle").textContent).toBe(killed ? "已击败合规总裁 GPT"
      : mode === "timeout" ? "你撑到了最后" : "被「合规总裁 GPT」击倒，止步第 8 波");
    expect(screen.getByTestId("result-gpt-kills").textContent).toBe(killed ? "1" : "0");
    expect(screen.getByTestId("result-walls").textContent).toBe("7 段");
    expect(screen.getByRole("region", { name: "本局结晶明细" }).textContent).toContain(killed ? "GPT +60" : "GPT +0");
    if (mode === "timeout") expect(screen.getByTestId("result-title").textContent).toBe("生存通关！");
  });
});
