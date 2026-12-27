// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { AppSettings, UiActions } from "../contract/types";
import {
  PageBackdrop,
  pageBackdropUrl,
  PRELOAD_PAGES,
  resetPageBackdropCache,
  TITLE_DYNAMIC_LAYERS,
} from "./PageBackdrop";
import { TitleScreen } from "./TitleScreen";

afterEach(() => {
  cleanup();
  resetPageBackdropCache();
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

describe("PageBackdrop 与开始页背景回退", () => {
  test("默认启用开始页发尾和水光动态层，预加载名单仍留空，地址拼接 BASE_URL", () => {
    expect(PRELOAD_PAGES).toEqual([]);
    expect(TITLE_DYNAMIC_LAYERS).toEqual([
      { kind: "hair", file: "title_hair.webp", transformOrigin: "35% 33%" },
      { kind: "fx", file: "title_fx.webp" },
    ]);
    expect(pageBackdropUrl("title_bg.webp")).toMatch(/\/assets\/pages\/title_bg\.webp$/);
  });

  test("底图加载成功后挂载默认发尾和水光动态层，单层失败互不影响，二次打开直接命中缓存", () => {
    const { actions } = makeActions();
    const { unmount } = render(<TitleScreen settings={defaultSettings} actions={actions} />);

    // 底图未就绪前不挂载动态层
    expect(screen.queryByTestId("page-backdrop-layer-hair")).toBeNull();
    expect(screen.queryByTestId("page-backdrop-layer-fx")).toBeNull();

    // 底图加载完成 -> 挂载两层动态图
    fireEvent.load(screen.getByTestId("page-backdrop-img-title"));
    const hair = screen.getByTestId("page-backdrop-layer-hair");
    const fx = screen.getByTestId("page-backdrop-layer-fx");
    expect(hair.getAttribute("src")).toMatch(/\/assets\/pages\/title_hair\.webp$/);
    expect(hair.style.transformOrigin).toBe("35% 33%");
    expect(fx.getAttribute("src")).toMatch(/\/assets\/pages\/title_fx\.webp$/);

    // 两层加载完成
    fireEvent.load(hair);
    fireEvent.load(fx);
    expect(hair.classList.contains("is-loaded")).toBe(true);
    expect(fx.classList.contains("is-loaded")).toBe(true);

    // 再次打开开始页：底图和两层动态层均命中缓存
    unmount();
    render(<TitleScreen settings={defaultSettings} actions={actions} />);
    expect(screen.getByTestId("page-backdrop-img-title").classList.contains("is-cached")).toBe(
      true,
    );
    expect(screen.getByTestId("page-backdrop-layer-hair").classList.contains("is-cached")).toBe(
      true,
    );
    expect(screen.getByTestId("page-backdrop-layer-fx").classList.contains("is-cached")).toBe(true);
  });

  test("默认水光层加载失败不影响底图与发尾层", () => {
    const { actions } = makeActions();
    render(<TitleScreen settings={defaultSettings} actions={actions} />);

    fireEvent.load(screen.getByTestId("page-backdrop-img-title"));
    const hair = screen.getByTestId("page-backdrop-layer-hair");
    const fx = screen.getByTestId("page-backdrop-layer-fx");

    fireEvent.load(hair);
    fireEvent.error(fx);

    expect(screen.queryByTestId("page-backdrop-layer-fx")).toBeNull();
    expect(screen.getByTestId("page-backdrop-layer-hair").classList.contains("is-loaded")).toBe(
      true,
    );
    expect(screen.getByTestId("page-backdrop-img-title").classList.contains("is-loaded")).toBe(
      true,
    );
  });

  test("底图加载成功后文字标题仅视觉隐藏（读屏仍可读），二次打开直接展示不再淡入", () => {
    const { actions } = makeActions();
    const { unmount } = render(<TitleScreen settings={defaultSettings} actions={actions} />);

    const heading = screen.getByRole("heading", { name: "大肥鱼战斗爽" });
    const img = screen.getByTestId("page-backdrop-img-title");
    const backdrop = screen.getByTestId("page-backdrop-title");

    // 加载前：文字标题可见，不带视觉隐藏类
    expect(heading.classList.contains("ui-sr-only-wide")).toBe(false);
    expect(backdrop.getAttribute("aria-hidden")).toBe("true");
    expect(backdrop.getAttribute("data-status")).toBe("loading");

    // 加载成功：淡入显示，文字标题转为仅视觉隐藏
    fireEvent.load(img);
    expect(backdrop.getAttribute("data-status")).toBe("loaded");
    expect(img.classList.contains("is-loaded")).toBe(true);
    expect(heading.classList.contains("ui-sr-only-wide")).toBe(true);
    expect(screen.getByRole("heading", { name: "大肥鱼战斗爽" })).toBe(heading);

    // 再次打开开始页：直接命中缓存，不再淡入
    unmount();
    render(<TitleScreen settings={defaultSettings} actions={actions} />);
    const cachedBackdrop = screen.getByTestId("page-backdrop-title");
    const cachedImg = screen.getByTestId("page-backdrop-img-title");
    const cachedHeading = screen.getByRole("heading", { name: "大肥鱼战斗爽" });
    expect(cachedBackdrop.getAttribute("data-status")).toBe("cached");
    expect(cachedImg.classList.contains("is-cached")).toBe(true);
    expect(cachedHeading.classList.contains("ui-sr-only-wide")).toBe(true);
  });

  test("底图加载失败后移除破图、左栏显示主角立绘且标题在下；立绘也失败时只剩标题，按钮与焦点不受影响", () => {
    const { actions, startRun, cue } = makeActions();
    render(<TitleScreen settings={defaultSettings} actions={actions} />);

    const startBtn = screen.getByTestId("title-start");
    expect(document.activeElement).toBe(startBtn);
    // 加载中不显示立绘
    expect(screen.queryByTestId("title-fallback-hero")).toBeNull();

    // 底图加载失败 -> 移除背景图、左栏出现主角立绘
    fireEvent.error(screen.getByTestId("page-backdrop-img-title"));

    expect(screen.queryByTestId("page-backdrop-img-title")).toBeNull();
    expect(screen.getByTestId("page-backdrop-title").getAttribute("data-status")).toBe("failed");

    const hero = screen.getByTestId("title-fallback-hero");
    expect(hero.getAttribute("src")).toMatch(/\/assets\/deepseek\.png$/);
    expect(hero.getAttribute("aria-hidden")).toBe("true");
    expect(hero.getAttribute("alt")).toBe("");

    const heading = screen.getByRole("heading", { name: "大肥鱼战斗爽" });
    expect(heading.classList.contains("ui-sr-only-wide")).toBe(false);
    expect(document.activeElement).toBe(startBtn);

    // 立绘也加载失败 -> 移除立绘，文字标题仍在
    fireEvent.error(hero);
    expect(screen.queryByTestId("title-fallback-hero")).toBeNull();
    expect(screen.getByRole("heading", { name: "大肥鱼战斗爽" })).toBe(heading);
    expect(heading.classList.contains("ui-sr-only-wide")).toBe(false);

    fireEvent.click(startBtn);
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("click");
  });

  test("底图加载成功与命中缓存时均不显示回退立绘", () => {
    const { actions } = makeActions();
    const { unmount } = render(<TitleScreen settings={defaultSettings} actions={actions} />);

    expect(screen.queryByTestId("title-fallback-hero")).toBeNull();
    fireEvent.load(screen.getByTestId("page-backdrop-img-title"));
    expect(screen.queryByTestId("title-fallback-hero")).toBeNull();

    unmount();
    render(<TitleScreen settings={defaultSettings} actions={actions} />);
    expect(screen.getByTestId("page-backdrop-title").getAttribute("data-status")).toBe("cached");
    expect(screen.queryByTestId("title-fallback-hero")).toBeNull();
  });

  test("底图尚未加载完成时直接点「开始战斗」正常进入游戏", () => {
    const { actions, startRun, cue } = makeActions();
    render(<TitleScreen settings={defaultSettings} actions={actions} />);

    expect(screen.getByTestId("page-backdrop-title").getAttribute("data-status")).toBe("loading");
    fireEvent.click(screen.getByTestId("title-start"));
    expect(startRun).toHaveBeenCalledTimes(1);
    expect(cue).toHaveBeenCalledWith("click");
  });

  test("动态层各自独立加载：一层失败仅隐藏该层，另一层照常显示；支持自定义预加载名单", () => {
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
      render(
        <PageBackdrop
          page="title"
          dynamicLayers={[
            { kind: "hair", file: "title_hair.webp", transformOrigin: "40% 35%" },
            { kind: "fx", file: "title_fx.webp" },
          ]}
          preloadList={["shop", "victory"]}
        />,
      );

      // 底图加载完成前不触发动态层与预加载
      expect(screen.queryByTestId("page-backdrop-layer-hair")).toBeNull();
      expect(requested).toEqual([]);

      // 底图加载完成 -> 挂载动态层并在后台预加载名单里的图
      fireEvent.load(screen.getByTestId("page-backdrop-img-title"));
      expect(requested).toEqual([
        pageBackdropUrl("shop_bg.webp"),
        pageBackdropUrl("victory_bg.webp"),
      ]);

      const hair = screen.getByTestId("page-backdrop-layer-hair");
      const fx = screen.getByTestId("page-backdrop-layer-fx");
      expect(hair.style.transformOrigin).toBe("40% 35%");

      // hair 加载失败只隐藏 hair，fx 加载成功仍显示
      fireEvent.error(hair);
      fireEvent.load(fx);
      expect(screen.queryByTestId("page-backdrop-layer-hair")).toBeNull();
      expect(screen.getByTestId("page-backdrop-layer-fx").classList.contains("is-loaded")).toBe(
        true,
      );
    } finally {
      vi.stubGlobal("Image", OriginalImage);
    }
  });
});
