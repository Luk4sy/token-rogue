import { describe, expect, it } from "vitest";
import {
  ARENA_HEIGHT, ARENA_WIDTH, SIGHT_HEIGHT, SIGHT_WIDTH, VIEW_HEIGHT, VIEW_WIDTH, WALKABLE,
  type GameEvent, type GamePhase,
} from "../contract/types";
import { Camera, type Point } from "./camera";

const MID = { x: 900, y: 570 };
const tick = (
  camera: Camera, hero: Point, deltaMs = 1000 / 60,
  { phase = "playing" as GamePhase, runId = 1, events = [] as GameEvent[], player = hero } = {},
) => {
  camera.update({ state: { phase, runId, player }, events, deltaMs }, hero);
  return { x: camera.x, y: camera.y };
};
const at = (hero: Point) => {
  const camera = new Camera();
  tick(camera, hero);
  return camera;
};

describe("镜头", () => {
  it("24px 以内不动，超出的部分每 0.1 秒剩 1/e，最多偏 60px", () => {
    const camera = at(MID);
    expect(tick(camera, { x: 924, y: 570 })).toEqual(MID);
    expect(950 - tick(camera, { x: 950, y: 570 }, 100).x).toBeCloseTo(24 + 26 / Math.E, 6);
    const fast = at(MID);
    tick(fast, { x: 1000, y: 700 }, 1);
    expect(Math.hypot(1000 - fast.x, 700 - fast.y)).toBeCloseTo(60, 6);
  });

  it("60、120、180Hz 跑同样久，镜头停在同一处", () => {
    const [a, b, c] = [60, 120, 180].map((hz) => {
      const camera = at(MID);
      for (let i = 0; i < hz / 5; i++) tick(camera, { x: 955, y: 590 }, 1000 / hz);
      return camera;
    });
    for (const other of [b!, c!]) {
      expect(other.x).toBeCloseTo(a!.x, 6);
      expect(other.y).toBeCloseTo(a!.y, 6);
    }
  });

  it("停在地图四边，走到边上时真的贴到边，贴着墙小动时不动", () => {
    for (const [hero, x, y] of [
      [{ x: WALKABLE.minX, y: WALKABLE.minY }, 600, 380],
      [{ x: WALKABLE.maxX, y: WALKABLE.maxY }, 2400, 1520],
      [{ x: WALKABLE.maxX, y: WALKABLE.minY }, 2400, 380],
      [{ x: WALKABLE.minX, y: WALKABLE.maxY }, 600, 1520],
    ] as const) {
      const camera = at(MID);
      let last = MID;
      for (let i = 1; i <= 120; i++) {
        last = { x: MID.x + ((hero.x - MID.x) * i) / 120, y: MID.y + ((hero.y - MID.y) * i) / 120 };
        tick(camera, last);
      }
      expect({ x: camera.x, y: camera.y }).toEqual({ x, y });
      expect(camera.left).toBe(x - 600);
      expect(camera.top).toBe(y - 380);
    }
    const side = at({ x: WALKABLE.minX, y: 570 });
    expect(tick(side, { x: WALKABLE.minX, y: 590 })).toEqual({ x: 600, y: 570 });
  });

  it("开波、重开和换局直接对准，暂停时不动", () => {
    const far = { x: 700, y: 500 };
    for (const event of [{ type: "wave_started", wave: 2 }, { type: "run_started", runId: 1 }] as GameEvent[])
      expect(tick(at(MID), far, 16, { events: [event] })).toEqual(far);
    expect(tick(at(MID), far, 16, { runId: 2 })).toEqual(far);
    const camera = at(MID);
    expect(tick(camera, far, 500, { phase: "paused" })).toEqual(MID);
    expect(tick(camera, far, 16)).not.toEqual(MID);
  });

  it("一路乱冲，画面不出地图，1080×640 视野框始终在画面里", () => {
    const camera = at(MID);
    let hero: Point = MID;
    const slack = 1e-6;
    for (let i = 0; i < 8000; i++) {
      const turn = Math.floor(i / 37) * 2.4;
      hero = {
        x: Math.min(WALKABLE.maxX, Math.max(WALKABLE.minX, hero.x + Math.cos(turn) * 14)),
        y: Math.min(WALKABLE.maxY, Math.max(WALKABLE.minY, hero.y + Math.sin(turn) * 14)),
      };
      tick(camera, hero, i % 3 ? 1000 / 60 : 1000 / 144);
      const x = Math.min(ARENA_WIDTH - SIGHT_WIDTH, Math.max(0, hero.x - SIGHT_WIDTH / 2));
      const y = Math.min(ARENA_HEIGHT - SIGHT_HEIGHT, Math.max(0, hero.y - SIGHT_HEIGHT / 2));
      expect(camera.left >= 0 && camera.left + VIEW_WIDTH <= ARENA_WIDTH).toBe(true);
      expect(camera.top >= 0 && camera.top + VIEW_HEIGHT <= ARENA_HEIGHT).toBe(true);
      expect(x >= camera.left - slack && x + SIGHT_WIDTH <= camera.left + VIEW_WIDTH + slack).toBe(true);
      expect(y >= camera.top - slack && y + SIGHT_HEIGHT <= camera.top + VIEW_HEIGHT + slack).toBe(true);
    }
  });

  it("冲刺时画出来的主角落后真实位置一步，视野框按真实位置算仍在画面里", () => {
    const camera = at(MID);
    let x = MID.x,
      loose = 0;
    for (let i = 0; i < 11; i++) {
      const drawn = { x, y: MID.y };
      x += (220 * 2.6) / 60;
      loose = Math.max(loose, x - drawn.x);
      tick(camera, drawn, 1000 / 60, { player: { x, y: MID.y } });
      expect(x + SIGHT_WIDTH / 2).toBeLessThanOrEqual(camera.left + VIEW_WIDTH + 1e-6);
    }
    // 只按画出来的位置限，会超出这么多
    expect(loose).toBeGreaterThan(9);
    expect(x - camera.x).toBeCloseTo(60, 6);
  });

  it("只看得见画面里和边上一圈的东西", () => {
    const camera = at(MID);
    expect(camera.sees(290, 570, 10)).toBe(true);
    expect(camera.sees(289, 570, 10)).toBe(false);
    expect(camera.sees(900, 961, 10)).toBe(false);
  });
});
