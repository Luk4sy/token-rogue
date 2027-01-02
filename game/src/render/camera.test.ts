import { describe, expect, it } from "vitest";
import {
  ARENA_HEIGHT, ARENA_WIDTH, SIGHT_HEIGHT, SIGHT_WIDTH, VIEW_HEIGHT, VIEW_WIDTH, WALKABLE,
  type GameEvent, type GamePhase,
} from "../contract/types";
import { Camera, type Point } from "./camera";
import { PerspectiveCamera, Vector3 } from "three";
import { fitCamera, followView, look, pick, X, Z } from "./hd/camera";
import { sightBox } from "../engine/sight";

it.each([[1440, 900], [1280, 720], [640, 480], [390, 844], [240, 1080]])(
  "HD %i×%i 中心、四边、四角及快速移动时，开火视野四角可见且可反投",
  (width, height) => {
    const camera = new PerspectiveCamera(34, 1, 0.12, 145);
    const tracker = new Camera();
    const rect = { left: 7, top: 11, width, height };
    fitCamera(camera, width, height, 2);
    for (const x of [1500, WALKABLE.minX, WALKABLE.maxX, 1800]) {
      for (const y of [950, WALKABLE.minY, WALKABLE.maxY, 1200]) {
        const player = { x, y };
        tick(tracker, player, 16);
        followView(camera, tracker);
        const box = sightBox(player);
        for (const px of [box.minX, box.maxX]) for (const py of [box.minY, box.maxY]) {
          const q = new Vector3(X(px), 0, Z(py)).project(camera);
          expect(Math.max(Math.abs(q.x), Math.abs(q.y), Math.abs(q.z))).toBeLessThanOrEqual(1);
          const hit = pick(camera, rect, rect.left + (1 + q.x) * width / 2, rect.top + (1 - q.y) * height / 2)!;
          expect(hit.x).toBeCloseTo(px, 7);
          expect(hit.y).toBeCloseTo(py, 7);
        }
      }
    }
  },
);

it("HD 镜头连续变更尺寸后，像素等比且反投与地面投影互逆", () => {
  const camera = new PerspectiveCamera(34, 1, 0.12, 145);
  look(camera, 2, -3);
  for (const [width, height, dpr] of [
    [1440, 900, 2], [1920, 1080, 1.25], [640, 480, 1], [375, 813, 3], [1365, 768, 1.25],
  ] as const) {
    const scale = fitCamera(camera, width, height, dpr);
    expect(scale).toBeLessThanOrEqual(Math.min(dpr, 1.5));
    expect(scale).toBeGreaterThanOrEqual(1);
    expect(Math.floor(width * scale) * height).toBe(Math.floor(height * scale) * width);
    expect(camera.projectionMatrix.elements[0]! * width).toBeCloseTo(camera.projectionMatrix.elements[5]! * height, 9);
    const rect = { left: 13, top: 27, width, height };
    for (const [u, v] of [[0, 0], [1, 1], [0.5, 0.5], [0.8, 0.2]] as const) {
      const point = pick(camera, rect, rect.left + width * u, rect.top + height * v)!;
      const ndc = new Vector3(X(point.x), 0, Z(point.y)).project(camera);
      expect(ndc.x).toBeCloseTo(2 * u - 1, 10);
      expect(ndc.y).toBeCloseTo(1 - 2 * v, 10);
    }
  }
});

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
