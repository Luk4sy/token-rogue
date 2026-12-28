// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { gameContent } from "../data";
import { createSoundPlayer } from "../audio";
import { createEngine } from "../engine";
import { createRenderer } from "../render";
import { createFakeEngine } from "./fake/FakeEngine";
import { parseParams } from "./params";

// 保留真实实现，只记录被谁调用
vi.mock("../engine", { spy: true });
vi.mock("../audio", { spy: true });
vi.mock("../render", { spy: true });
vi.mock("./fake/FakeEngine", { spy: true });

let frames: FrameRequestCallback[] = [];
let now = 0;
const nextFrame = () => act(() => {
  const due = frames;
  frames = [];
  now += 1000 / 60;
  for (const callback of due) callback(now);
});

beforeEach(() => {
  vi.clearAllMocks();
  frames = [];
  now = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => { frames = []; });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("静止阶段里的操作，下一帧就出现在开发面板的事件里", async () => {
  await act(async () => {
    render(<App params={parseParams("?engine=fake&scene=shop&panel=1")} />);
  });
  nextFrame();
  const log = () => screen.getByTestId("dev-events").textContent;
  expect(log()).toContain("wave_cleared");
  fireEvent.click(screen.getByRole("button", { name: /^买 🐋/ }));
  nextFrame();
  expect(log()).toContain("card_bought");
});

test("默认入口是真引擎：从标题开始，点开始后按 Spec 的数值进入第 1 波", async () => {
  await act(async () => {
    render(<App params={parseParams("?panel=1&seed=1")} />);
  });
  nextFrame();
  expect(createFakeEngine).not.toHaveBeenCalled();
  expect(vi.mocked(createEngine).mock.calls).toEqual([[gameContent]]);
  const engine = vi.mocked(createEngine).mock.results[0]!.value as ReturnType<typeof createEngine>;
  const status = () => screen.getByTestId("dev-status").textContent;
  expect(status()).toContain("title");
  fireEvent.click(screen.getByRole("button", { name: "开始 / 重开" }));
  expect(engine.getState().config).toEqual({
    seed: 1, lastWave: gameContent.waves.length, shopAfterLastWave: false, levelUpEnabled: true,
    ...(gameContent.metaUpgrades && gameContent.shardRules
      ? { metaBonuses: {}, metaStartGold: 0, metaShardBonusPct: 0 } : {}),
  });
  for (let i = 0; i < 90; i++) nextFrame();
  // 界面显示的确实是这个引擎在推进
  expect(engine.getState().tick).toBeGreaterThan(80);
  expect(status()).toContain("playing｜血 80/80｜金币 0｜等级 1");
  expect(screen.getByTestId("dev-events").textContent).toContain("enemy_spawned");
});

test("?waves=5 保留五波截短兼容，真引擎按 5 波终局启动", async () => {
  await act(async () => {
    render(<App params={parseParams("?waves=5&panel=1&seed=1")} />);
  });
  nextFrame();
  expect(createFakeEngine).not.toHaveBeenCalled();
  const engine = vi.mocked(createEngine).mock.results[0]!.value as ReturnType<typeof createEngine>;
  fireEvent.click(screen.getByRole("button", { name: "开始 / 重开" }));
  expect(engine.getState().config).toEqual({
    seed: 1, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true,
    ...(gameContent.metaUpgrades && gameContent.shardRules
      ? { metaBonuses: {}, metaStartGold: 0, metaShardBonusPct: 0 } : {}),
  });
});

test.each(["?engine=fake", "?scene=battle"])("%s 使用假引擎", async (search) => {
  await act(async () => {
    render(<App params={parseParams(search)} />);
  });
  expect(createFakeEngine).toHaveBeenCalledTimes(1);
  expect(createEngine).not.toHaveBeenCalled();
});

test("切换静音立刻生效，早于界面随后发出的点击声", async () => {
  const calls: string[] = [];
  vi.mocked(createSoundPlayer).mockReturnValueOnce({
    unlock() {}, handle() {}, destroy() {},
    setMuted: (muted) => { calls.push(`muted=${muted}`); },
    playCue: (cue) => { calls.push(cue); },
  });
  await act(async () => {
    render(<App params={parseParams("?scene=battle")} />);
  });
  for (const muted of [true, false]) {
    calls.length = 0;
    fireEvent.click(screen.getByTestId("hud-mute"));
    expect(calls.slice(0, 2)).toEqual([`muted=${muted}`, "click"]);
  }
});

/** 由测试决定何时挂载成功或失败的画面 */
function stubRenderer() {
  let settle!: { resolve(): void; reject(error: Error): void };
  const renderer = {
    mount: () => new Promise<void>((resolve, reject) => { settle = { resolve, reject }; }),
    render: vi.fn(), toArena: () => null, destroy: vi.fn(),
  };
  vi.mocked(createRenderer).mockReturnValueOnce(renderer);
  return { renderer, resolve: () => settle.resolve(), reject: () => settle.reject(new Error("无画布")) };
}

test("画面挂载完成前不开放界面，完成后才能开始", async () => {
  const stage = stubRenderer();
  await act(async () => { render(<App params={parseParams("")} />); });
  expect(screen.queryByTestId("title-start")).toBeNull();
  await act(async () => stage.resolve());
  expect(screen.getByTestId("title-start")).toBeTruthy();
});

test("画面初始化失败时只留错误和刷新按钮，不能开局，并释放资源", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const stage = stubRenderer();
  const view = render(<App params={parseParams("?scene=battle")} />);
  await act(async () => stage.reject());
  log.mockRestore();
  expect(screen.getByRole("alert").textContent).toContain("画面初始化失败");
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["刷新页面"]);
  expect(frames).toHaveLength(0);
  expect(stage.renderer.render).not.toHaveBeenCalled();
  await act(async () => view.unmount());
  expect(stage.renderer.destroy).toHaveBeenCalledTimes(1);
});
