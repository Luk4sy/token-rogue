import { expect, it } from "vitest";
import type { GameEvent, GameState } from "../contract/types";
import { Camera } from "./camera";
import { NodeFx } from "./nodeFx";

it("无事件恢复占领、屏边进度和超频，支持 v2 缺省", () => {
  const fx = new NodeFx(null);
  const camera = new Camera();
  const state = { runId: 1, phase: "playing", player: {} } as GameState;
  const show = (...events: GameEvent[]) => fx.update({ state, events, alpha: 1, deltaMs: 50 }, camera, 1500, 950);
  show();
  expect(fx.edge.visible || fx.aura.visible).toBe(false);
  const node = (state.dataNode = {
    id: 9,
    x: 1500,
    y: 950,
    radius: 115,
    state: "active",
    playerInside: true,
    progress: 0.5,
    progressTicks: 150,
    progressTotal: 300,
    decaying: false,
    graceTicks: 60,
    graceTotal: 60,
    ttlTicks: 500,
    ttlTotal: 1320,
  });
  show();
  expect(fx.ground.getLocalBounds().width).toBeCloseTo(233, 0);
  expect(fx.edge.visible).toBe(false);
  node.x = camera.left - 60;
  show();
  expect(fx.edge.visible).toBe(true);
  expect(fx.edge.x).toBe(28);
  state.dataNode = null;
  state.player.overclockTicks = 180;
  state.player.overclockTotal = 360;
  show();
  expect(fx.edge.visible).toBe(false);
  expect(fx.aura.visible).toBe(true);
  show({ type: "node_captured", nodeId: 9, x: 1500, y: 950, radius: 115, heal: 0, xp: 1, gold: 8, overclockSec: 6 });
  const width = fx.ground.getLocalBounds().width;
  state.phase = "paused";
  show();
  expect(fx.ground.getLocalBounds().width).toBe(width);
  state.phase = "playing";
  show();
  expect(fx.ground.getLocalBounds().width).toBeGreaterThan(width);
  state.runId++;
  state.player.overclockTicks = 0;
  show();
  expect(fx.ground.getLocalBounds().width).toBe(0);
  expect(fx.aura.visible).toBe(false);
});

it("预告、激活和各档进度向外扩散，离圈与超时收束，事件不会重建持续圈", () => {
  const fx = new NodeFx(null);
  const camera = new Camera();
  const state = { runId: 1, phase: "playing", player: {} } as GameState;
  const show = (...events: GameEvent[]) => {
    fx.update({ state, events, alpha: 1, deltaMs: 50 }, camera, 1500, 950);
    return fx.ground.getLocalBounds().width;
  };
  const node = { nodeId: 9, x: 1500, y: 950 };
  const warned = show({ ...node, type: "node_warned", radius: 115, warningSec: 1.5 });
  expect(show()).toBeGreaterThan(warned);
  const spawned = show({ ...node, type: "node_spawned", radius: 115, activeSec: 22 });
  expect(show()).toBeGreaterThan(spawned);
  let previous = 0;
  for (const milestone of [25, 50, 75] as const) {
    const width = show({ ...node, type: "node_progress", progress: milestone / 100, milestone });
    expect(width).toBeGreaterThan(previous);
    previous = width;
  }
  const left = show({ ...node, type: "node_left", progress: 0.75 });
  expect(show()).toBeLessThan(left);
  const expired = show({ ...node, type: "node_expired" });
  expect(show()).toBeLessThan(expired);
  for (let i = 0; i < 7; i++) show();
  expect(show()).toBe(0);
});
