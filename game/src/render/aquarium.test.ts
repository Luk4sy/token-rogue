// @vitest-environment jsdom
import { Texture } from "pixi.js";
import { describe, expect, it } from "vitest";
import { ARENA_HEIGHT, ARENA_WIDTH, WALKABLE, type RenderFrame } from "../contract/types";
import { Aquarium, ORB_RADIUS, orbScale, panels } from "./aquarium";

describe("机房水族馆", () => {
  it("机柜与地面无重叠且完整覆盖场地", () => {
    const { minX, maxX, minY, maxY } = WALKABLE;
    expect(panels.floor).toEqual([minX, minY, maxX - minX, maxY - minY]);
    const rects = Object.values(panels);
    let area = 0;
    for (const [index, [x, y, w, h]] of rects.entries()) {
      expect(x >= 0 && y >= 0 && x + w <= ARENA_WIDTH && y + h <= ARENA_HEIGHT).toBe(true);
      for (const [a, b, c, d] of rects.slice(0, index)) {
        expect(x + w <= a || a + c <= x || y + h <= b || b + d <= y).toBe(true);
      }
      area += w * h;
    }
    expect(area).toBe(ARENA_WIDTH * ARENA_HEIGHT);
  });

  it("无事件时水纹随状态推进，暂停冻结，事件或局号都能重置", () => {
    const t = Texture.WHITE;
    const layer = new Aquarium({ floor: t, left: t, right: t, top: t, bottom: t, ripple: t });
    const draw = (phase: RenderFrame["state"]["phase"], runId = 1, restart = false) => {
      layer.update({
        state: { phase, runId },
        events: restart ? [{ type: "run_started", runId }] : [],
        deltaMs: 16,
      });
      return layer.children.map((s) => [s.x, s.y, s.rotation, s.alpha]);
    };
    const initial = draw("playing");
    const moved = draw("playing");
    expect(moved.slice(0, 5)).toEqual(initial.slice(0, 5));
    expect(moved.slice(5)).not.toEqual(initial.slice(5));
    expect(draw("paused")).toEqual(moved);
    expect(draw("playing", 1, true)).toEqual(initial);
    expect(draw("wave_sweep")).toEqual(moved);
    expect(draw("playing", 2)).toEqual(initial);
    layer.destroy({ children: true });
  });

  it.each([3, 7, 11.5])("红球实边按快照半径 %s 缩放", (radius) => {
    expect(orbScale(radius) * ORB_RADIUS).toBeCloseTo(radius);
  });
});
