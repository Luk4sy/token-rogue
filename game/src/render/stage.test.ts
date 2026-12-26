// @vitest-environment jsdom
import { Application } from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPixiStage } from "./stage";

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
});
