// @vitest-environment jsdom
import { Application } from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameEvent, RenderFrame } from "../contract/types";
import { createPixiStage } from "./stage";
import { hdStage } from "./hd/stage";

describe("HD 占位画布仅供 Vitest 使用", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([
    ["test", true, "true", undefined, true],
    ["test", true, "true", true, true],
    ["test", true, "true", false, false],
    ["test", true, "", true, false],
    ["test", false, "true", true, false],
    ["development", true, "", true, false],
    ["production", false, "", true, false],
  ] as const)("MODE=%s DEV=%s VITEST=%s 显式选项 %s", async (mode, dev, runner, option, fallback) => {
    vi.stubEnv("MODE", mode);
    vi.stubEnv("DEV", dev);
    vi.stubEnv("VITEST", runner);
    const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
      throw new Error("WebGL probe");
    });
    const host = document.createElement("div");
    const stage = hdStage({ headlessTestMode: option });
    try {
      if (fallback) {
        await stage.mount(host);
        expect(host.querySelectorAll("canvas")).toHaveLength(1);
        expect(context).not.toHaveBeenCalled();
      } else {
        vi.spyOn(console, "error").mockImplementation(() => {});
        await expect(stage.mount(host)).rejects.toThrow("WebGL probe");
        expect(context.mock.calls[0]?.[0]).toBe("webgl2");
      }
    } finally {
      stage.destroy();
    }
  });
});

describe("createPixiStage 初始化与错误传播", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("真实浏览器模式下初始化失败必须抛错，且不额外探测创建 WebGL 上下文", async () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
    const initSpy = vi
      .spyOn(Application.prototype, "init")
      .mockRejectedValueOnce(new Error("WebGL unavailable"));

    const host = document.createElement("div");
    document.body.append(host);

    const stage = createPixiStage({ headlessTestMode: false });
    await expect(stage.mount(host)).rejects.toThrow("WebGL unavailable");

    // 绝不自己新建探测画布调用 getContext，防止反复挂载泄漏 WebGL 上下文
    expect(getContextSpy).not.toHaveBeenCalled();
    expect(initSpy).toHaveBeenCalledTimes(1);
    // 初始化失败后不得静默塞入空画布
    expect(host.querySelector("canvas")).toBeNull();
    stage.destroy();
  });

  it("真实浏览器模式下无可用画布实现时直接拒绝而非静默降级", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);

    const host = document.createElement("div");
    document.body.append(host);

    const stage = createPixiStage({ headlessTestMode: false });
    await expect(stage.mount(host)).rejects.toThrow();
    expect(host.querySelector("canvas")).toBeNull();
    stage.destroy();
  });

  it("toArena 用最近一次画面的镜头位置，不含震屏，同一点每次都重新换算", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const stage = createPixiStage({ headlessTestMode: true });
    await stage.mount(host);
    vi.spyOn(host.querySelector("canvas")!, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 1200, height: 846 } as DOMRect);
    const show = (x: number, y: number, events: GameEvent[] = [], phase = "playing", deltaMs = 1000 / 60) =>
      stage.render({
        state: {
          runId: 1, phase, enemies: [], projectiles: [], turrets: [], pickups: [], spawnMarkers: [], telegraphs: [],
          player: { x, y, prevX: x, prevY: y },
        },
        events, alpha: 1, deltaMs,
      } as unknown as RenderFrame);
    const middle = () => stage.toArena(600, 44 + 380);

    show(900, 570);
    expect(middle()).toEqual({ x: 900, y: 570 });
    expect(stage.toArena(600, 20)).toBeNull();
    show(950, 570, [{ type: "player_hit", damage: 1, hp: 9, x: 950, y: 570 }]);
    const moved = middle()!;
    expect(moved.x).toBeGreaterThan(900);
    expect(moved.x).toBeLessThan(926);
    expect(moved.y).toBe(570);
    show(950, 570, [], "paused", 500);
    expect(middle()).toEqual(moved);
    show(52, 68, [{ type: "run_started", runId: 1 }]);
    expect(stage.toArena(0, 44)).toEqual({ x: 0, y: 0 });
    show(2948, 1852, [{ type: "wave_started", wave: 2 }]);
    expect(stage.toArena(1200, 804)).toEqual({ x: 3000, y: 1900 });
    stage.destroy();
  });
});
