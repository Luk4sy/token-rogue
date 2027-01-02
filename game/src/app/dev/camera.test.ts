import { expect, test } from "vitest";
import { VIEW_HEIGHT, VIEW_WIDTH, WALKABLE } from "../../contract/types";
import { sightBox } from "../fake/geometry";
import { followCamera, keepSight, snapCamera } from "./camera";

const center = { x: 900, y: 570 };

test("24px 内不动，超出后约 0.1 秒追上，最多偏 60px，不走时间就不动", () => {
  expect(followCamera(center, { x: 924, y: 570 }, 16)).toEqual(center);
  expect(followCamera(center, { x: 950, y: 570 }, 0)).toEqual(center);
  // 超出 26px，过一个时间常数剩 1/e
  expect(950 - followCamera(center, { x: 950, y: 570 }, 100).x).toBeCloseTo(24 + 26 / Math.E, 5);
  expect(1100 - followCamera(center, { x: 1100, y: 570 }, 1).x).toBeCloseTo(60, 5);
});

test("停在地图边，贴着侧墙上下小动时镜头不动", () => {
  expect(snapCamera({ x: 52, y: 68 })).toEqual({ x: 600, y: 380 });
  expect(snapCamera({ x: 2948, y: 1852 })).toEqual({ x: 2400, y: 1520 });
  const edge = snapCamera({ x: 52, y: 570 });
  expect(followCamera(edge, { x: 52, y: 590 }, 16)).toEqual(edge);
  // 走到边上时镜头要真的贴到边，不能停在 24px 外
  let camera = center;
  for (let i = 0; i < 60; i++) camera = followCamera(camera, { x: 2948, y: 570 }, 16);
  expect(camera.x).toBe(2400);
});

test("一路乱冲，视野框始终在画面里", () => {
  let hero = { ...center };
  let camera = snapCamera(hero);
  for (let i = 0; i < 6000; i++) {
    const a = Math.floor(i / 40) * 2.4;
    hero = {
      x: Math.min(WALKABLE.maxX, Math.max(WALKABLE.minX, hero.x + Math.cos(a) * 14)),
      y: Math.min(WALKABLE.maxY, Math.max(WALKABLE.minY, hero.y + Math.sin(a) * 14)),
    };
    camera = followCamera(camera, hero, 1000 / 60);
    const box = sightBox(hero);
    expect(box.minX).toBeGreaterThanOrEqual(camera.x - VIEW_WIDTH / 2 - 1e-6);
    expect(box.maxX).toBeLessThanOrEqual(camera.x + VIEW_WIDTH / 2 + 1e-6);
    expect(box.minY).toBeGreaterThanOrEqual(camera.y - VIEW_HEIGHT / 2 - 1e-6);
    expect(box.maxY).toBeLessThanOrEqual(camera.y + VIEW_HEIGHT / 2 + 1e-6);
  }
});

test("冲刺时画面用的是上一步的位置，按真实位置再限一次后视野框仍在画面里", () => {
  let camera = snapCamera(center);
  let x = center.x;
  let worst = 0;
  for (let i = 0; i < 11; i++) {
    const drawn = { x, y: center.y };
    x += (220 * 2.6) / 60;
    const player = { x, y: center.y };
    const loose = followCamera(camera, drawn, 1000 / 60);
    worst = Math.max(worst, sightBox(player).maxX - loose.x - VIEW_WIDTH / 2);
    camera = keepSight(loose, player);
    expect(sightBox(player).maxX).toBeLessThanOrEqual(camera.x + VIEW_WIDTH / 2 + 1e-6);
  }
  // 不限的话会超出，说明这条测的是真问题
  expect(worst).toBeGreaterThan(1);
});
