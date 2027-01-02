import { expect, it } from "vitest";
import type { GameEvent, GameState, SlotIndex, RenderFrame, WeaponMount } from "../contract/types";
import { Mounts } from "./volley";

const slots: SlotIndex[] = [0, 1, 2, 3, 4, 5];
function setup() {
  const state = {
    runId: 1,
    phase: "playing",
    tick: 0,
    player: { x: 600, y: 380 },
    enemies: [],
    weapons: slots.map(() => ({ weaponId: "whale_gun", tier: 2, cooldownTicks: 0 })),
  } as unknown as GameState;
  const mounts = new Mounts();
  const show = (...events: GameEvent[]) => {
    const frame: RenderFrame = { state, events, alpha: 1, deltaMs: 40 };
    mounts.update(frame, 600, 380);
  };
  return { state, mounts, show };
}

it("旧快照按占用顺序环绕，六秒一圈，空槽不占角度", () => {
  const { state, mounts, show } = setup();
  state.weapons[1] = state.weapons[2] = state.weapons[4] = state.weapons[5] = null;
  for (const tick of [0, 360]) {
    state.tick = tick;
    show();
    expect(mounts.poses[0]).toMatchObject({ x: 600, y: 338 });
    expect(mounts.poses[3]).toMatchObject({ x: 600, y: 422 });
    expect(mounts.poses.filter((p) => p.mount)).toHaveLength(2);
  }
});

it("六槽乱序挂点按 slot 认领，蓝双弹一个后坐，暂停冻结，重开无残留", () => {
  const { state, mounts, show } = setup();
  state.weaponMounts = slots
    .map((slot): WeaponMount => ({ slot, weaponId: "whale_gun", tier: 2, x: 600 + slot * 6, y: 338 }))
    .reverse();
  const fired: GameEvent = {
    type: "weapon_fired",
    slot: 0,
    tier: 2,
    weaponId: "whale_gun",
    x: 600,
    y: 380,
    targetX: 900,
    targetY: 380,
    volley: {
      volleyId: 1,
      slot: 0,
      tick: 0,
      weaponId: "whale_gun",
      tier: 2,
      targetId: 1,
      shots: [374, 386].map((y, i) => ({
        shotIndex: i,
        kind: "projectile",
        projectileId: 20 + i,
        x: 600,
        y,
        vx: 430,
        vy: 0,
      })),
    },
  };
  show(fired);
  expect(mounts.poses.map((p) => p.x)).toEqual([600, 606, 612, 618, 624, 630]);
  expect(mounts.poses[0]!.y).toBe(342);
  expect(mounts.links.getLocalBounds().maxY).toBeGreaterThanOrEqual(386);
  state.phase = "paused";
  for (let n = 0; n < 5; n++) show();
  expect(mounts.poses[0]!.y).toBe(342);
  state.runId++;
  show(fired, { type: "run_started", runId: state.runId });
  expect(mounts.poses[0]!.y).toBe(338);
  expect(mounts.links.getLocalBounds().width).toBe(0);
});
