// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { Texture } from "pixi.js";
import { describe, expect, it } from "vitest";
import { ARENA_HEIGHT, ARENA_WIDTH, VIEW_HEIGHT, VIEW_WIDTH, WALKABLE, type RenderFrame } from "../contract/types";
import { Aquarium, ORB_RADIUS, orbScale, type Layout } from "./aquarium";
import { fitRoom } from "./mapLayout";
import { Camera } from "./camera";

const { layout } = fitRoom(JSON.parse(readFileSync("public/assets/aquarium/big/layout.json", "utf8")) as Layout);
const names = ["floor", "ripple", ...layout.marks.map(([n]) => n), ...layout.walls.map(([n]) => n)];
const textures = Object.fromEntries(names.map((n) => [n, Texture.WHITE]));
const RIPPLES = 32;

const draw = (layer: Aquarium, camera = new Camera(), phase: RenderFrame["state"]["phase"] = "playing", runId = 1, restart = false) => {
  layer.update({ state: { phase, runId }, events: restart ? [{ type: "run_started", runId }] : [], deltaMs: 16 }, camera);
  return layer.children.map((s) => [s.x, s.y, s.rotation, s.alpha]);
};

describe("机房水族馆", () => {
  it("摆放表和契约的地图一样大，墙贴着可走区外沿，角上只占边角", () => {
    expect(layout.world).toEqual([ARENA_WIDTH, ARENA_HEIGHT]);
    for (const [name, x, y, w, h] of layout.walls) {
      expect(x >= 0 && y >= 0 && x + w <= ARENA_WIDTH && y + h <= ARENA_HEIGHT, name).toBe(true);
      if (name.length === 2) continue;
      const outside = x + w <= WALKABLE.minX || x >= WALKABLE.maxX || y + h <= WALKABLE.minY || y >= WALKABLE.maxY;
      expect(outside, name).toBe(true);
    }
  });

  it("镜头停在哪里，画面里都看得见一处地标或墙，屏幕外的不画", () => {
    const layer = new Aquarium({ layout, textures });
    // 前两个是垫底的墙色和地板。
    const fixed = layer.children.slice(2, 2 + layout.marks.length).concat(layer.children.slice(2 + layout.marks.length + RIPPLES));
    expect(fixed).toHaveLength(layout.marks.length + layout.walls.length);
    for (let x = 600; x <= 2400; x += 50)
      for (let y = 380; y <= 1520; y += 38) {
        const camera = new Camera();
        camera.aim({ x, y });
        draw(layer, camera);
        for (const s of fixed) {
          const inside = Math.abs(s.x - x) < (VIEW_WIDTH + s.width) / 2 && Math.abs(s.y - y) < (VIEW_HEIGHT + s.height) / 2;
          if (inside) expect(s.visible).toBe(true);
        }
        const shown = fixed.filter((s) => s.visible).length;
        expect(shown).toBeGreaterThan(0);
        expect(shown).toBeLessThan(fixed.length);
      }
    layer.destroy({ children: true });
  });

  it("水纹随状态推进，暂停冻结，事件或局号都能重置，地板和墙不动", () => {
    const layer = new Aquarium({ layout, textures });
    const camera = new Camera();
    const from = 2 + layout.marks.length;
    const initial = draw(layer, camera);
    const moved = draw(layer, camera);
    expect(moved.slice(0, from)).toEqual(initial.slice(0, from));
    expect(moved.slice(from + RIPPLES)).toEqual(initial.slice(from + RIPPLES));
    expect(moved.slice(from, from + RIPPLES)).not.toEqual(initial.slice(from, from + RIPPLES));
    expect(draw(layer, camera, "paused")).toEqual(moved);
    expect(draw(layer, camera, "playing", 1, true)).toEqual(initial);
    expect(draw(layer, camera, "wave_sweep")).toEqual(moved);
    expect(draw(layer, camera, "playing", 2)).toEqual(initial);
    layer.destroy({ children: true });
  });

  it("图全缺时用两块纯色分出墙和地面", () => {
    const layer = new Aquarium({ layout: null, textures: {} });
    draw(layer);
    const [wall, floor] = layer.children;
    expect(floor!.getBounds().rectangle).toMatchObject({ x: 52, y: 68, width: 2896, height: 1784 });
    expect(wall!.tint).not.toBe(floor!.tint);
    layer.destroy({ children: true });
  });

  it.each([3, 7, 11.5])("红球实边按快照半径 %s 缩放", (radius) => {
    expect(orbScale(radius) * ORB_RADIUS).toBeCloseTo(radius);
  });
});
