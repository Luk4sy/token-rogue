// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  AppSettings,
  ResultView,
  ShopView,
  SlotView,
  StatsView,
  UiActions,
  UiSnapshot,
  UpgradeView,
} from "../contract/types";
import { BattleHud } from "./BattleHud";
import { GameUi } from "./GameUi";
import { LevelUpScreen } from "./LevelUpScreen";
import { resetPageBackdropCache } from "./PageBackdrop";
import { PauseModal } from "./PauseModal";
import { ResultScreen } from "./ResultScreen";
import { ShopScreen } from "./ShopScreen";
import { TitleScreen } from "./TitleScreen";
import {
  getIconAtlasStatus,
  getIconSpriteStyle,
  ICON_PARTS,
  iconAtlasUrl,
  resetIconAtlasForTest,
  UPGRADE_STAT_ICON,
} from "./UiIcon";

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

afterEach(() => {
  cleanup();
  resetIconAtlasForTest();
  resetPageBackdropCache();
  vi.restoreAllMocks();
});

function stubIconAtlas(outcome: "load" | "error") {
  const requested: string[] = [];
  class StubImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(value: string) {
      requested.push(value);
      queueMicrotask(() => {
        if (outcome === "load") this.onload?.();
        else this.onerror?.();
      });
    }
  }
  vi.stubGlobal("Image", StubImage);
  return { requested };
}

function makeActions(): UiActions {
  return {
    startRun: vi.fn(),
    dispatch: vi.fn(() => ({ ok: true as const, events: [] })),
    setMuted: vi.fn(),
    setFollowPointer: vi.fn(),
    cue: vi.fn(),
  };
}

const stats: StatsView = {
  maxHp: 80,
  damagePct: 10,
  attackSpeedPct: 15,
  critChance: 20,
  moveSpeed: 240,
  pickupRadius: 120,
};

const hud: UiSnapshot["hud"] = {
  wave: 2,
  lastWave: 5,
  secondsLeft: 25,
  hp: 60,
  maxHp: 80,
  xp: 8,
  xpNeed: 20,
  level: 3,
  gold: 94,
  dashCooldownRatio: 0,
  bosses: [],
};

const shop: ShopView = {
  rerollPrice: 8,
  rerollBlock: null,
  canMergeAll: false,
  isFinalShop: false,
  cards: [
    {
      index: 0,
      kind: "weapon",
      id: "think_ray",
      name: "深度思考射线",
      icon: "⚡",
      description: "穿透射线",
      tier: 2,
      price: 50,
      sold: false,
      statLines: [{ label: "伤害", value: "26" }],
      buyBlock: null,
      mergeIntoSlot: null,
    },
    {
      index: 1,
      kind: "item",
      id: "infer_spd",
      name: "推理提速",
      icon: "⚡",
      description: "攻速加快",
      tier: null,
      price: 22,
      sold: false,
      statLines: [{ label: "攻速", value: "+15%" }],
      buyBlock: null,
      mergeIntoSlot: null,
    },
    {
      index: 2,
      kind: "weapon",
      id: "boom_whale",
      name: "回旋大肥鱼",
      icon: "🌀",
      description: "飞去飞回",
      tier: 1,
      price: 28,
      sold: false,
      statLines: [{ label: "伤害", value: "20" }],
      buyBlock: null,
      mergeIntoSlot: null,
    },
  ],
};

const slots: (SlotView | null)[] = [
  {
    slot: 0,
    weaponId: "whale_gun",
    name: "小鲸鱼水炮",
    icon: "🐋",
    tier: 1,
    sellPrice: 14,
    sellBlock: null,
    mergeWith: [],
  },
  {
    slot: 1,
    weaponId: "mini_turret",
    name: "迷你分身炮台",
    icon: "🛰️",
    tier: 2,
    sellPrice: 27,
    sellBlock: null,
    mergeWith: [],
  },
  null,
  null,
  null,
  null,
];

const upgrade: UpgradeView = {
  remaining: 2,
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

const result: ResultView = {
  outcome: "victory",
  waveReached: 5,
  clearReason: "bosses_dead",
  killedBy: null,
  secondsPlayed: 150,
  kills: 130,
  goldCollected: 470,
  level: 7,
  dashCount: 20,
  topWeapon: { weaponId: "whale_gun", name: "小鲸鱼水炮", damage: 3240 },
};

describe("UiIcon 图集组件与全界面表情替换", () => {
  test("ICON_PARTS 和 UPGRADE_STAT_ICON 与 public/assets/icons/icons.json 完全一致，射线与攻速分属不同格", () => {
    const jsonPath = path.resolve(process.cwd(), "public/assets/icons/icons.json");
    const raw = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as {
      parts: Record<string, { left: number; top: number; w: number; h: number }>;
      mapping: Record<string, string>;
    };

    expect(Object.keys(ICON_PARTS).sort()).toEqual(Object.keys(raw.parts).sort());
    for (const [key, rect] of Object.entries(ICON_PARTS)) {
      const jsonRect = raw.parts[key]!;
      expect(rect).toEqual({
        left: jsonRect.left,
        top: jsonRect.top,
        w: jsonRect.w,
        h: jsonRect.h,
      });
    }
    expect(UPGRADE_STAT_ICON).toEqual(raw.mapping);

    // 射线武器和攻速道具虽然旧表情都是 ⚡，但图集格位必须不同
    expect(ICON_PARTS.think_ray).not.toEqual(ICON_PARTS.infer_spd);

    // 按 README 换算公式核对 18 / 26 / 36px
    const s18 = getIconSpriteStyle("think_ray", 18);
    expect(s18.width).toBe("18px");
    expect(s18.height).toBe("18px");
    expect(s18.backgroundSize).toBe(`${(512 * 18) / 120}px ${(512 * 18) / 120}px`);
    expect(s18.backgroundPosition).toBe(`${(-132 * 18) / 120}px ${(-4 * 18) / 120}px`);

    const s36 = getIconSpriteStyle("big_magnet", 36);
    expect(s36.backgroundSize).toBe(`${(512 * 36) / 120}px ${(512 * 36) / 120}px`);
    expect(s36.backgroundPosition).toBe(`${(-132 * 36) / 120}px ${(-260 * 36) / 120}px`);
  });

  test("图集在开始页即触发加载，各界面全部使用编号图标、对读屏隐藏且界面内无任何系统表情", async () => {
    const { requested } = stubIconAtlas("load");
    const actions = makeActions();
    const settings: AppSettings = { muted: false, followPointer: false };

    // 1. 开始页（通过 GameUi 触发预加载）
    const { unmount } = render(
      <GameUi
        snapshot={{
          runId: 1,
          phase: "title",
          hud,
          stats,
          slots,
          shop: null,
          upgrade: null,
          result: null,
        }}
        settings={settings}
        actions={actions}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(requested).toEqual([iconAtlasUrl()]);
    expect(getIconAtlasStatus()).toBe("loaded");
    expect(screen.getByTestId("ui-icon-sound_on").getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("button", { name: "音效开" })).toBeTruthy();
    expect(EMOJI_RE.test(document.body.textContent ?? "")).toBe(false);
    unmount();

    // 2. 商店：射线 think_ray 和攻速 infer_spd 旧表情相同但图标 ID 不同；武器槽用 weaponId；余额/刷新/价格用 gold + refresh
    const shopView = render(
      <ShopScreen
        runId={1}
        hud={hud}
        stats={stats}
        slots={slots}
        shop={shop}
        actions={actions}
      />,
    );
    expect(screen.getByTestId("ui-icon-think_ray")).toBeTruthy();
    expect(screen.getByTestId("ui-icon-infer_spd")).toBeTruthy();
    expect(screen.getByTestId("ui-icon-boom_whale")).toBeTruthy();
    expect(screen.getByTestId("ui-icon-whale_gun")).toBeTruthy();
    expect(screen.getByTestId("ui-icon-mini_turret")).toBeTruthy();
    expect(screen.getByTestId("ui-icon-refresh")).toBeTruthy();
    expect(screen.getAllByTestId("ui-icon-gold").length).toBe(5);
    expect(EMOJI_RE.test(shopView.container.textContent ?? "")).toBe(false);
    shopView.unmount();

    // 3. 升级三选一：按 stat 对应道具图标
    const lvlView = render(
      <LevelUpScreen hud={hud} stats={stats} upgrade={upgrade} actions={actions} />,
    );
    expect(screen.getByTestId("ui-icon-token_hp")).toBeTruthy();
    expect(screen.getByTestId("ui-icon-infer_spd")).toBeTruthy();
    expect(screen.getByTestId("ui-icon-big_magnet")).toBeTruthy();
    expect(EMOJI_RE.test(lvlView.container.textContent ?? "")).toBe(false);
    lvlView.unmount();

    // 4. 战斗状态栏：xp、gold、sound_on/sound_off、pause
    const hudView = render(
      <BattleHud phase="playing" hud={hud} settings={settings} actions={actions} />,
    );
    expect(screen.getByTestId("hud-xp").textContent).toContain("经验");
    expect(screen.getByTestId("ui-icon-gold")).toBeTruthy();
    expect(screen.getByTestId("ui-icon-sound_on")).toBeTruthy();
    expect(screen.getByTestId("ui-icon-pause")).toBeTruthy();
    expect(screen.getByRole("button", { name: "声音" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "暂停" })).toBeTruthy();
    expect(EMOJI_RE.test(hudView.container.textContent ?? "")).toBe(false);

    hudView.rerender(
      <BattleHud
        phase="playing"
        hud={hud}
        settings={{ muted: true, followPointer: false }}
        actions={actions}
      />,
    );
    expect(screen.getByTestId("ui-icon-sound_off")).toBeTruthy();
    expect(screen.getByRole("button", { name: "静音" })).toBeTruthy();
    hudView.unmount();

    // 5. 暂停页与结算页
    const pauseView = render(
      <PauseModal
        hud={hud}
        settings={{ muted: true, followPointer: false }}
        actions={actions}
      />,
    );
    fireEvent.click(screen.getByTestId("pause-settings"));
    expect(screen.getByTestId("ui-icon-sound_off")).toBeTruthy();
    expect(screen.getByRole("button", { name: "已静音" })).toBeTruthy();
    expect(EMOJI_RE.test(pauseView.container.textContent ?? "")).toBe(false);
    pauseView.unmount();

    const resultView = render(<ResultScreen result={result} actions={actions} />);
    expect(screen.getByTestId("ui-icon-gold")).toBeTruthy();
    expect(EMOJI_RE.test(resultView.container.textContent ?? "")).toBe(false);
    resultView.unmount();
  });

  test("图集加载失败时只显示文字，不出现破图或空框，所有按钮与文案保留", async () => {
    stubIconAtlas("error");
    const actions = makeActions();
    const settings: AppSettings = { muted: false, followPointer: false };

    const { container } = render(
      <div>
        <TitleScreen settings={settings} actions={actions} />
        <BattleHud phase="playing" hud={hud} settings={settings} actions={actions} />
        <ShopScreen
          runId={1}
          hud={hud}
          stats={stats}
          slots={slots}
          shop={shop}
          actions={actions}
        />
        <LevelUpScreen hud={hud} stats={stats} upgrade={upgrade} actions={actions} />
        <PauseModal hud={hud} settings={settings} actions={actions} />
        <ResultScreen result={result} actions={actions} />
      </div>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(getIconAtlasStatus()).toBe("failed");
    // 零图标占位元素、零破图
    expect(container.querySelectorAll(".ui-icon").length).toBe(0);
    // 无系统表情残留
    expect(EMOJI_RE.test(container.textContent ?? "")).toBe(false);
    // 关键文字与按钮名称完整保留
    fireEvent.click(screen.getByTestId("pause-settings"));
    expect(screen.getAllByRole("button", { name: "音效开" }).length).toBe(2);
    expect(screen.getByRole("button", { name: "声音" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "暂停" })).toBeTruthy();
    expect(screen.getByTestId("shop-gold").textContent).toBe("94");
    expect(screen.getByTestId("hud-gold").textContent).toBe("94");
    expect(screen.getByText("深度思考射线")).toBeTruthy();
    expect(screen.getByText("推理提速")).toBeTruthy();
  });
});
