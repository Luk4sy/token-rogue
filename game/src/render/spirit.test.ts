import { type AlphaFilter, DOMAdapter, Texture } from "pixi.js";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { GameEvent, GameState, RenderFrame } from "../contract/types";
import { PartAtlas } from "./partAtlas";
import { Spirit, SPIRIT_MS } from "./spirit";

const data = JSON.parse(readFileSync("public/assets/whales/whales.json", "utf8"));
beforeAll(() => DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as never }));

const shot = (tier: number) =>
  ({ type: "weapon_fired", weaponId: "whale_gun", tier, slot: 0, x: 600, y: 380, targetX: 800, targetY: 380 }) as GameEvent;

function world() {
  const spirit = new Spirit(new PartAtlas(data, Texture.WHITE.source));
  const state = { runId: 1, phase: "playing", telegraphs: [] as unknown[] };
  const show = (deltaMs: number, events: GameEvent[] = []) =>
    spirit.update({ state: state as unknown as GameState, events, alpha: 1, deltaMs } as RenderFrame, 600, 380);
  return { spirit, state, show };
}

describe("大鲸影", () => {
  it("六把红炮连射 20 秒，每 4 秒最多一条，每条 0.6 秒，不透明度不过 30%", () => {
    const { spirit, show } = world();
    let count = 0,
      shown = 0,
      last = 0;
    for (let i = 0; i < 1200; i++) {
      const before = spirit.view.visible;
      show(1000 / 60, i % 4 ? [] : [shot(4), shot(4)]);
      if (spirit.view.visible) shown++;
      if (spirit.view.visible && !before) {
        if (count) expect(((i - last) * 1000) / 60).toBeGreaterThanOrEqual(3999);
        last = i;
        count++;
      }
      expect(spirit.opacity).toBeLessThanOrEqual(0.3);
    }
    expect(count).toBe(5);
    expect((shown * 1000) / 60 / count).toBeLessThanOrEqual(SPIRIT_MS + 17);
    expect((spirit.view.filters as AlphaFilter[])[0]!.blendMode).toBe("add");
  });

  it("低品阶不出；Boss 预警亮着不出，已经出来的很快收掉；重开能立刻再出", () => {
    const { spirit, state, show } = world();
    show(16, [shot(3)]);
    expect(spirit.view.visible).toBe(false);
    state.telegraphs = [{}];
    show(16, [shot(4)]);
    expect(spirit.view.visible).toBe(false);
    state.telegraphs = [];
    show(16, [shot(4)]);
    for (let i = 0; i < 12; i++) show(16);
    expect(spirit.opacity).toBeGreaterThan(0.1);
    state.telegraphs = [{}];
    for (let i = 0; i < 6; i++) show(16);
    expect(spirit.view.visible).toBe(false);
    state.telegraphs = [];
    state.runId = 2;
    show(16, [{ type: "run_started", runId: 2 }, shot(4)]);
    show(16);
    expect(spirit.view.visible).toBe(true);
  });
});
