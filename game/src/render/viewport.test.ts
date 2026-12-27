import { describe, expect, it } from "vitest";
import { VIEW_HEIGHT, VIEW_WIDTH } from "../contract/types";
import * as viewport from "./viewport";
import { BOTTOM_INSET, computeViewport, TOP_INSET, type ViewportRect } from "./viewport";

const CORNER = { left: 0, top: 0 };
const clientToArena = (x: number, y: number, rect: ViewportRect, corner = CORNER) => viewport.clientToArena(x, y, rect, corner);

const TEST_POINTS = [
  { name: "左上角", x: 0, y: 0 },
  { name: "右上角", x: VIEW_WIDTH, y: 0 },
  { name: "左下角", x: 0, y: VIEW_HEIGHT },
  { name: "右下角", x: VIEW_WIDTH, y: VIEW_HEIGHT },
  { name: "中心", x: VIEW_WIDTH / 2, y: VIEW_HEIGHT / 2 },
] as const;

function expectCornerAccuracy(rect: ViewportRect) {
  const vp = computeViewport(rect.width, rect.height);
  for (const pt of TEST_POINTS) {
    const clientX = rect.left + vp.offsetX + pt.x * vp.scale;
    const clientY = rect.top + vp.offsetY + pt.y * vp.scale;
    const mapped = clientToArena(clientX, clientY, rect);
    expect(mapped, pt.name).not.toBeNull();
    expect(Math.abs(mapped!.x - pt.x), `${pt.name} X 误差`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(mapped!.y - pt.y), `${pt.name} Y 误差`).toBeLessThanOrEqual(0.5);
  }
}

describe("viewport / toArena 坐标换算", () => {
  it("宽屏适配下四角与中心误差 <= 0.5，左右黑边返回 null", () => {
    const rect: ViewportRect = { left: 24, top: 10, width: 1920, height: 900 };
    const vp = computeViewport(rect.width, rect.height);
    expect(vp.offsetX).toBeGreaterThan(0);
    expect(vp.offsetY).toBe(TOP_INSET);

    expectCornerAccuracy(rect);

    // 左侧黑边与右侧黑边均返回 null
    expect(clientToArena(rect.left + vp.offsetX - 1, rect.top + rect.height / 2, rect)).toBeNull();
    expect(clientToArena(rect.left + 2, rect.top + 2, rect)).toBeNull();
    expect(
      clientToArena(rect.left + vp.offsetX + vp.arenaPixelWidth + 1, rect.top + rect.height / 2, rect),
    ).toBeNull();
    expect(clientToArena(rect.left + rect.width - 2, rect.top + rect.height - 2, rect)).toBeNull();
  });

  it("窄屏适配下四角与中心误差 <= 0.5，上下黑边返回 null", () => {
    const rect: ViewportRect = { left: 16, top: 40, width: 800, height: 1000 };
    const vp = computeViewport(rect.width, rect.height);
    expect(vp.offsetX).toBe(0);
    expect(vp.offsetY).toBeGreaterThan(0);

    expectCornerAccuracy(rect);

    // 上侧黑边与下侧黑边均返回 null
    expect(clientToArena(rect.left + rect.width / 2, rect.top + vp.offsetY - 1, rect)).toBeNull();
    expect(clientToArena(rect.left + 10, rect.top + 5, rect)).toBeNull();
    expect(
      clientToArena(rect.left + rect.width / 2, rect.top + vp.offsetY + vp.arenaPixelHeight + 1, rect),
    ).toBeNull();
    expect(clientToArena(rect.left + rect.width - 10, rect.top + rect.height - 5, rect)).toBeNull();
  });

  it.each([
    [1280, 720],
    [1920, 1080],
    [1024, 768],
    [800, 450],
    [800, 600],
  ])("%i×%i 上方至少留 44px、下方至少留 42px，留空处不接受鼠标", (width, height) => {
    const rect: ViewportRect = { left: 0, top: 0, width, height };
    const vp = computeViewport(width, height);
    expect(vp.offsetY).toBeGreaterThanOrEqual(44);
    expect(vp.offsetY + vp.arenaPixelHeight).toBeLessThanOrEqual(height - 42 + 1e-6);
    expect(vp.offsetX + vp.arenaPixelWidth).toBeLessThanOrEqual(width + 1e-6);
    expectCornerAccuracy(rect);
    expect(clientToArena(width / 2, vp.offsetY - 1, rect)).toBeNull();
    expect(clientToArena(width / 2, vp.offsetY + vp.arenaPixelHeight + 1, rect)).toBeNull();

    // 画面里靠上的一行，画面和鼠标落在同一处
    const top = clientToArena(width / 2, vp.offsetY + 68 * vp.scale, rect);
    expect(top!.x).toBeCloseTo(VIEW_WIDTH / 2, 6);
    expect(top!.y).toBeCloseTo(68, 6);
  });

  it("镜头在别处时加上画面左上角的地图坐标，黑边仍返回 null", () => {
    const rect: ViewportRect = { left: 24, top: 10, width: 1920, height: 900 };
    const vp = computeViewport(rect.width, rect.height);
    const corner = { left: 431.5, top: 212.25 };
    for (const { name, x, y } of TEST_POINTS) {
      const p = clientToArena(rect.left + vp.offsetX + x * vp.scale, rect.top + vp.offsetY + y * vp.scale, rect, corner);
      expect(p!.x, name).toBeCloseTo(x + 431.5, 6);
      expect(p!.y, name).toBeCloseTo(y + 212.25, 6);
    }
    expect(clientToArena(rect.left + vp.offsetX - 1, 500, rect, corner)).toBeNull();
  });

  it.each([
    [1920, 1080],
    [1280, 720],
    [800, 450],
  ])("%i×%i 是宽屏，画面正好填满上下留空之间", (width, height) => {
    const vp = computeViewport(width, height);
    expect(vp.scale).toBeCloseTo((height - 86) / VIEW_HEIGHT, 9);
    expect(vp.offsetY).toBeCloseTo(TOP_INSET, 9);
    expect(vp.offsetY + vp.arenaPixelHeight).toBeCloseTo(height - BOTTOM_INSET, 9);
  });

  it.each([
    [1024, 768],
    [800, 600],
  ])("%i×%i 上下本来就空得够多，仍按整个窗口居中，大小不变", (width, height) => {
    const vp = computeViewport(width, height);
    expect(vp.scale).toBeCloseTo(width / VIEW_WIDTH, 9);
    expect(vp.offsetY).toBeCloseTo((height - vp.arenaPixelHeight) / 2, 9);
  });

  it("容器尺寸为 0 或不比上下留空高时安全返回 null", () => {
    expect(clientToArena(100, 100, { left: 0, top: 0, width: 0, height: 0 })).toBeNull();
    expect(clientToArena(100, 20, { left: 0, top: 0, width: 400, height: 40 })).toBeNull();
    expect(computeViewport(400, 86)).toEqual({ scale: 0, offsetX: 0, offsetY: 0, arenaPixelWidth: 0, arenaPixelHeight: 0 });
    expect(clientToArena(200, 44, { left: 0, top: 0, width: 400, height: 86 })).toBeNull();
    expect(computeViewport(400, 87).scale).toBeGreaterThan(0);
  });
});
