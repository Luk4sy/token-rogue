// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  AppSettings,
  ResultView,
  ShopView,
  StatsView,
  UiActions,
  UiSnapshot,
  UpgradeView,
} from "../contract/types";
import { GameUi } from "./GameUi";
import { LevelUpScreen } from "./LevelUpScreen";
import {
  BATTLE_PRELOAD_PAGES,
  PAGE_DYNAMIC_LAYERS,
  PageBackdrop,
  pageBackdropUrl,
  PRELOAD_PAGES,
  resetPageBackdropCache,
  TITLE_DYNAMIC_LAYERS,
} from "./PageBackdrop";
import { ResultScreen } from "./ResultScreen";
import { ShopScreen } from "./ShopScreen";
import { TitleScreen } from "./TitleScreen";

afterEach(() => {
  cleanup();
  resetPageBackdropCache();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function makeActions() {
  const startRun = vi.fn();
  const dispatch = vi.fn(() => ({ ok: true as const, events: [] }));
  const setMuted = vi.fn();
  const setFollowPointer = vi.fn();
  const cue = vi.fn();
  const actions: UiActions = { startRun, dispatch, setMuted, setFollowPointer, cue };
  return { actions, startRun, dispatch, setMuted, setFollowPointer, cue };
}

const defaultSettings: AppSettings = { muted: false, followPointer: false };

const baseStats: StatsView = {
  maxHp: 80,
  damagePct: 0,
  attackSpeedPct: 0,
  critChance: 10,
  moveSpeed: 220,
  pickupRadius: 100,
};

const baseHud: UiSnapshot["hud"] = {
  wave: 2,
  lastWave: 5,
  secondsLeft: 30,
  hp: 80,
  maxHp: 80,
  xp: 10,
  xpNeed: 20,
  level: 3,
  gold: 100,
  dashCooldownRatio: 0,
  bosses: [],
};

const sampleUpgrade: UpgradeView = {
  remaining: 1,
  options: [
    { index: 0, stat: "maxHp", tier: 1, value: 12, name: "最大血量", icon: "❤️", valueText: "+12" },
    {
      index: 1,
      stat: "attackSpeedPct",
      tier: 2,
      value: 15,
      name: "攻速",
      icon: "⚡",
      valueText: "+15%",
    },
    {
      index: 2,
      stat: "pickupRadius",
      tier: 3,
      value: 66,
      name: "吸豆范围",
      icon: "🧲",
      valueText: "+66",
    },
  ],
};

const sampleShop: ShopView = {
  rerollPrice: 8,
  rerollBlock: null,
  canMergeAll: false,
  isFinalShop: false,
  cards: [
    {
      index: 0,
      kind: "item",
      id: "token_hp",
      name: "Token 扩容",
      icon: "❤️",
      description: "上下文更长",
      tier: null,
      price: 18,
      sold: false,
      statLines: [{ label: "最大血量", value: "+20" }],
      buyBlock: null,
      mergeIntoSlot: null,
    },
    {
      index: 1,
      kind: "item",
      id: "compute_dmg",
      name: "算力超频",
      icon: "⚡",
      description: "伤害更高",
      tier: null,
      price: 20,
      sold: false,
      statLines: [{ label: "伤害", value: "+10%" }],
      buyBlock: null,
      mergeIntoSlot: null,
    },
    {
      index: 2,
      kind: "item",
      id: "big_magnet",
      name: "强力磁铁",
      icon: "🧲",
      description: "吸豆更远",
      tier: null,
      price: 15,
      sold: false,
      statLines: [{ label: "吸豆范围", value: "+40" }],
      buyBlock: null,
      mergeIntoSlot: null,
    },
  ],
};

function makeResult(outcome: "victory" | "gameover"): ResultView {
  return {
    outcome,
    waveReached: outcome === "victory" ? 5 : 3,
    clearReason: outcome === "victory" ? "bosses_dead" : null,
    killedBy: outcome === "gameover" ? { enemyId: "popup_bug", name: "弹窗虫" } : null,
    secondsPlayed: 90,
    kills: 78,
    goldCollected: 280,
    level: 5,
    dashCount: 12,
    topWeapon: { weaponId: "whale_gun", name: "小鲸鱼水炮", damage: 1944 },
  };
}

function makeSnapshot(overrides: Partial<UiSnapshot>): UiSnapshot {
  return {
    runId: 1,
    phase: "title",
    hud: baseHud,
    stats: baseStats,
    slots: [null, null, null, null, null, null],
    shop: null,
    upgrade: null,
    result: null,
    ...overrides,
  };
}

function mockViewportWidth(width: number) {
  const mqlListeners = new Set<() => void>();
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => {
      const m = query.match(/min-width:\s*(\d+)px/);
      const minW = m ? Number(m[1]) : 0;
      return {
        matches: width >= minW,
        media: query,
        addEventListener: (_type: string, fn: () => void) => mqlListeners.add(fn),
        removeEventListener: (_type: string, fn: () => void) => mqlListeners.delete(fn),
      };
    }),
  );
}

describe("PageBackdrop 与多页面背景接入", () => {
  test("各页动态层配置与预加载名单符合规格", () => {
    expect(PRELOAD_PAGES).toEqual([]);
    expect(BATTLE_PRELOAD_PAGES).toEqual(["shop", "gameover", "victory"]);
    expect(TITLE_DYNAMIC_LAYERS).toEqual([
      {
        kind: "hair",
        file: "title_hair.webp",
        transformOrigin: "35% 33%",
        minWidth: 1024,
        required: true,
      },
      { kind: "fx", file: "title_fx.webp", minWidth: 1024 },
    ]);
    expect(PAGE_DYNAMIC_LAYERS.shop).toEqual([]);
    expect(PAGE_DYNAMIC_LAYERS.victory).toEqual([
      { kind: "water", file: "victory_water.webp", transformOrigin: "96% 31%" },
      { kind: "confetti", file: "victory_confetti.webp" },
    ]);
    expect(PAGE_DYNAMIC_LAYERS.gameover).toEqual([
      { kind: "whale", file: "gameover_whale.webp", transformOrigin: "23% 27%" },
    ]);
    expect(pageBackdropUrl("title_bg.webp")).toMatch(/\/assets\/pages\/title_bg\.webp$/);
  });

  test("宽屏开始页需底图和必需发尾层都就绪才一起展示，二次打开直接命中缓存", () => {
    mockViewportWidth(1280);
    const { actions } = makeActions();
    const { unmount } = render(<TitleScreen settings={defaultSettings} actions={actions} />);

    const heading = screen.getByRole("heading", { name: "Token Rogue：国模战斗爽" });
    expect(heading.querySelector(".ui-title-main")?.textContent).toBe("Token Rogue");
    expect(heading.querySelector(".ui-title-tagline")?.textContent).toBe("国模战斗爽");
    const img = screen.getByTestId("page-backdrop-img-title");
    const hair = screen.getByTestId("page-backdrop-layer-hair");
    const backdrop = screen.getByTestId("page-backdrop-title");

    // 加载前：文字标题可见，发尾层已随底图并发挂载，水光层尚未挂载
    expect(heading.classList.contains("ui-sr-only-wide")).toBe(false);
    expect(backdrop.getAttribute("data-status")).toBe("loading");
    expect(hair.style.transformOrigin).toBe("35% 33%");
    expect(screen.queryByTestId("page-backdrop-layer-fx")).toBeNull();

    // 仅底图先加载完、发尾层尚未就绪：保持 loading，不先露出缺头发的底图
    fireEvent.load(img);
    expect(backdrop.getAttribute("data-status")).toBe("loading");
    expect(img.classList.contains("is-loaded")).toBe(false);
    expect(heading.classList.contains("ui-sr-only-wide")).toBe(false);

    // 发尾层就绪后：底图与发尾同步显示，文字标题转为仅视觉隐藏
    fireEvent.load(hair);
    expect(backdrop.getAttribute("data-status")).toBe("loaded");
    expect(img.classList.contains("is-loaded")).toBe(true);
    expect(hair.classList.contains("is-loaded")).toBe(true);
    expect(heading.classList.contains("ui-sr-only-wide")).toBe(true);

    const fx = screen.getByTestId("page-backdrop-layer-fx");
    fireEvent.load(fx);
    expect(fx.classList.contains("is-loaded")).toBe(true);

    // 再次打开开始页：底图、发尾、水光均命中缓存，不再淡入
    unmount();
    render(<TitleScreen settings={defaultSettings} actions={actions} />);
    expect(screen.getByTestId("page-backdrop-title").getAttribute("data-status")).toBe("cached");
    expect(screen.getByTestId("page-backdrop-img-title").classList.contains("is-cached")).toBe(
      true,
    );
    expect(screen.getByTestId("page-backdrop-layer-hair").classList.contains("is-cached")).toBe(
      true,
    );
    expect(screen.getByTestId("page-backdrop-layer-fx").classList.contains("is-cached")).toBe(true);
  });

  test("开始页发尾层加载失败时整页回退到不缺头发的主角立绘兜底，不露出残缺底图", () => {
    mockViewportWidth(1280);
    const { actions, startRun, cue } = makeActions();
    render(<TitleScreen settings={defaultSettings} actions={actions} />);

    const startBtn = screen.getByTestId("title-start");
    const bgImg = screen.getByTestId("page-backdrop-img-title");
    const hair = screen.getByTestId("page-backdrop-layer-hair");

    // 即使底图加载成功，只要发尾层加载失败，也必须整体回退到完整立绘，绝不显示缺发底图
    fireEvent.load(bgImg);
    fireEvent.error(hair);

    expect(screen.getByTestId("page-backdrop-title").getAttribute("data-status")).toBe("failed");
    expect(screen.queryByTestId("page-backdrop-img-title")).toBeNull();
    expect(screen.queryByTestId("page-backdrop-layer-hair")).toBeNull();
    expect(screen.queryByTestId("page-backdrop-layer-fx")).toBeNull();

    const hero = screen.getByTestId("title-fallback-hero");
    expect(hero.getAttribute("src")).toMatch(/\/assets\/deepseek\.png$/);
    expect(
      screen.getByRole("heading", { name: "Token Rogue：国模战斗爽" }).classList.contains("ui-sr-only-wide"),
    ).toBe(false);
    expect(document.activeElement).toBe(startBtn);

    fireEvent.click(startBtn);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("click");
  });

  test("开始页水光层加载失败不影响底图与发尾层显示", () => {
    mockViewportWidth(1280);
    const { actions } = makeActions();
    render(<TitleScreen settings={defaultSettings} actions={actions} />);

    fireEvent.load(screen.getByTestId("page-backdrop-img-title"));
    fireEvent.load(screen.getByTestId("page-backdrop-layer-hair"));
    const fx = screen.getByTestId("page-backdrop-layer-fx");
    fireEvent.error(fx);

    expect(screen.queryByTestId("page-backdrop-layer-fx")).toBeNull();
    expect(screen.getByTestId("page-backdrop-title").getAttribute("data-status")).toBe("loaded");
    expect(screen.getByTestId("page-backdrop-layer-hair").classList.contains("is-loaded")).toBe(
      true,
    );
  });

  test("底图加载失败后移除破图并显示主角立绘；立绘也失败时只剩标题，按钮与焦点正常", () => {
    mockViewportWidth(1280);
    const { actions, startRun, cue } = makeActions();
    render(<TitleScreen settings={defaultSettings} actions={actions} />);

    const startBtn = screen.getByTestId("title-start");
    expect(document.activeElement).toBe(startBtn);
    expect(screen.queryByTestId("title-fallback-hero")).toBeNull();

    fireEvent.error(screen.getByTestId("page-backdrop-img-title"));

    expect(screen.queryByTestId("page-backdrop-img-title")).toBeNull();
    expect(screen.getByTestId("page-backdrop-title").getAttribute("data-status")).toBe("failed");

    const hero = screen.getByTestId("title-fallback-hero");
    expect(hero.getAttribute("src")).toMatch(/\/assets\/deepseek\.png$/);
    expect(hero.getAttribute("aria-hidden")).toBe("true");
    expect(hero.getAttribute("alt")).toBe("");

    fireEvent.error(hero);
    expect(screen.queryByTestId("title-fallback-hero")).toBeNull();
    expect(screen.getByRole("heading", { name: "Token Rogue：国模战斗爽" })).toBeTruthy();

    fireEvent.click(startBtn);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("click");
  });

  test("窄屏 (<1024px) 不挂载也不下载发尾和水光动态层，底图就绪即可显示", () => {
    mockViewportWidth(800);
    const { actions } = makeActions();
    render(<TitleScreen settings={defaultSettings} actions={actions} />);

    expect(screen.queryByTestId("page-backdrop-layer-hair")).toBeNull();
    expect(screen.queryByTestId("page-backdrop-layer-fx")).toBeNull();

    fireEvent.load(screen.getByTestId("page-backdrop-img-title"));
    expect(screen.getByTestId("page-backdrop-title").getAttribute("data-status")).toBe("loaded");
    expect(screen.queryByTestId("page-backdrop-layer-hair")).toBeNull();
    expect(screen.queryByTestId("page-backdrop-layer-fx")).toBeNull();
  });

  test("底图尚未加载完成时直接点「开始战斗」正常进入游戏", () => {
    mockViewportWidth(1280);
    const { actions, startRun, cue } = makeActions();
    render(<TitleScreen settings={defaultSettings} actions={actions} />);

    expect(screen.getByTestId("page-backdrop-title").getAttribute("data-status")).toBe("loading");
    fireEvent.click(screen.getByTestId("title-start"));
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("click");
  });

  test("商店与升级共用 shop_bg，底图加载失败时退回纯色且按钮照常可用", () => {
    const { actions, dispatch } = makeActions();

    const { unmount } = render(
      <ShopScreen
        runId={1}
        hud={baseHud}
        stats={baseStats}
        slots={[null, null, null, null, null, null]}
        shop={sampleShop}
        actions={actions}
      />,
    );
    const shopImg = screen.getByTestId("page-backdrop-img-shop");
    expect(shopImg.getAttribute("src")).toMatch(/\/assets\/pages\/shop_bg\.webp$/);
    fireEvent.error(shopImg);
    expect(screen.getByTestId("page-backdrop-shop").getAttribute("data-status")).toBe("failed");
    fireEvent.click(screen.getByTestId("shop-leave"));
    expect(dispatch).toHaveBeenCalledWith({ type: "leave_shop" });

    unmount();
    vi.useFakeTimers();
    render(
      <LevelUpScreen hud={baseHud} stats={baseStats} upgrade={sampleUpgrade} actions={actions} />,
    );
    const levelupImg = screen.getByTestId("page-backdrop-img-shop");
    expect(levelupImg.getAttribute("src")).toMatch(/\/assets\/pages\/shop_bg\.webp$/);
    fireEvent.error(levelupImg);
    expect(screen.getByTestId("page-backdrop-shop").getAttribute("data-status")).toBe("failed");
    vi.advanceTimersByTime(300);
    fireEvent.click(screen.getByTestId("levelup-option-0"));
    expect(dispatch).toHaveBeenCalledWith({ type: "choose_upgrade", index: 0 });
  });

  test("通关接入 victory_bg + 水 + 彩带（水在下、彩带在上），阵亡接入 gameover_bg + 小鲸鱼，失败不影响按钮", () => {
    const { actions, startRun } = makeActions();

    // 通关
    const { unmount } = render(<ResultScreen result={makeResult("victory")} actions={actions} />);
    const victoryBg = screen.getByTestId("page-backdrop-img-victory");
    expect(victoryBg.getAttribute("src")).toMatch(/\/assets\/pages\/victory_bg\.webp$/);
    fireEvent.load(victoryBg);

    const water = screen.getByTestId("page-backdrop-layer-water");
    const confetti = screen.getByTestId("page-backdrop-layer-confetti");
    expect(water.getAttribute("src")).toMatch(/\/assets\/pages\/victory_water\.webp$/);
    expect(water.style.transformOrigin).toBe("96% 31%");
    expect(confetti.getAttribute("src")).toMatch(/\/assets\/pages\/victory_confetti\.webp$/);
    // 确认水层在彩带层下方（DOM 顺序在前）
    expect(water.compareDocumentPosition(confetti) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.error(water);
    expect(screen.queryByTestId("page-backdrop-layer-water")).toBeNull();
    expect(screen.getByTestId("page-backdrop-layer-confetti")).toBeTruthy();

    fireEvent.click(screen.getByTestId("result-restart"));
    expect(startRun).toHaveBeenCalledTimes(1);

    // 阵亡
    unmount();
    render(<ResultScreen result={makeResult("gameover")} actions={actions} />);
    const gameoverBg = screen.getByTestId("page-backdrop-img-gameover");
    expect(gameoverBg.getAttribute("src")).toMatch(/\/assets\/pages\/gameover_bg\.webp$/);
    fireEvent.load(gameoverBg);

    const whale = screen.getByTestId("page-backdrop-layer-whale");
    expect(whale.getAttribute("src")).toMatch(/\/assets\/pages\/gameover_whale\.webp$/);
    fireEvent.error(whale);
    expect(screen.queryByTestId("page-backdrop-layer-whale")).toBeNull();

    fireEvent.click(screen.getByTestId("result-restart"));
    expect(startRun).toHaveBeenCalledTimes(2);
  });

  test("阵亡背景与小鲸鱼在 0.6 秒后随结算页一起出现，离开页面后完全卸载不再占用动画", () => {
    vi.useFakeTimers();
    const { actions } = makeActions();

    const { rerender } = render(
      <GameUi
        snapshot={makeSnapshot({ phase: "gameover", result: makeResult("gameover") })}
        settings={defaultSettings}
        actions={actions}
      />,
    );

    // 0.6 秒内保留 HUD，不出现阵亡结算与阵亡背景
    expect(screen.queryByTestId("result-root")).toBeNull();
    expect(screen.queryByTestId("page-backdrop-gameover")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(600);
    });

    expect(screen.getByTestId("result-root")).toBeTruthy();
    const bg = screen.getByTestId("page-backdrop-img-gameover");
    fireEvent.load(bg);
    expect(screen.getByTestId("page-backdrop-layer-whale")).toBeTruthy();

    // 离开结算页进入战斗：背景与动画层全部卸载
    rerender(
      <GameUi
        snapshot={makeSnapshot({ runId: 2, phase: "playing" })}
        settings={defaultSettings}
        actions={actions}
      />,
    );
    expect(screen.queryByTestId("page-backdrop-gameover")).toBeNull();
    expect(screen.queryByTestId("page-backdrop-layer-whale")).toBeNull();
  });

  test("开始页不预加载其余三页；进入战斗后延迟串行后台预加载其余三页与透明层", async () => {
    mockViewportWidth(1280);
    vi.useFakeTimers();
    const requested: string[] = [];
    const OriginalImage = globalThis.Image;
    class StubImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(value: string) {
        requested.push(value);
        queueMicrotask(() => {
          this.onload?.();
        });
      }
    }
    vi.stubGlobal("Image", StubImage);

    try {
      const { actions } = makeActions();
      const { rerender } = render(
        <GameUi
          snapshot={makeSnapshot({ phase: "title" })}
          settings={defaultSettings}
          actions={actions}
        />,
      );

      // 开始页底图与发尾加载完成，但绝不触发商店/通关/阵亡预加载
      fireEvent.load(screen.getByTestId("page-backdrop-img-title"));
      fireEvent.load(screen.getByTestId("page-backdrop-layer-hair"));
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(requested).toEqual([]);

      // 进入战斗后：先离开开始页（背景卸载），延后串行后台预加载其余三页
      rerender(
        <GameUi
          snapshot={makeSnapshot({ phase: "playing" })}
          settings={defaultSettings}
          actions={actions}
        />,
      );
      expect(screen.queryByTestId("page-backdrop-title")).toBeNull();

      // 刚进战斗 1 秒内还不抢资源
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(requested).toEqual([]);

      // 逐张推进空闲队列，全部 6 张图依次预加载完
      for (let i = 0; i < 12; i++) {
        await act(async () => {
          vi.advanceTimersByTime(300);
          await Promise.resolve();
        });
      }
      expect(requested).toEqual([
        pageBackdropUrl("shop_bg.webp"),
        pageBackdropUrl("gameover_bg.webp"),
        pageBackdropUrl("gameover_whale.webp"),
        pageBackdropUrl("victory_bg.webp"),
        pageBackdropUrl("victory_water.webp"),
        pageBackdropUrl("victory_confetti.webp"),
      ]);
    } finally {
      vi.stubGlobal("Image", OriginalImage);
    }
  });

  test("PageBackdrop 支持自定义预加载名单", () => {
    const requested: string[] = [];
    const OriginalImage = globalThis.Image;
    class StubImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(value: string) {
        requested.push(value);
      }
    }
    vi.stubGlobal("Image", StubImage);

    try {
      render(<PageBackdrop page="title" dynamicLayers={[]} preloadList={["shop", "victory"]} />);
      expect(requested).toEqual([]);
      fireEvent.load(screen.getByTestId("page-backdrop-img-title"));
      expect(requested).toEqual([
        pageBackdropUrl("shop_bg.webp"),
        pageBackdropUrl("victory_bg.webp"),
        pageBackdropUrl("victory_water.webp"),
        pageBackdropUrl("victory_confetti.webp"),
      ]);
    } finally {
      vi.stubGlobal("Image", OriginalImage);
    }
  });
});
