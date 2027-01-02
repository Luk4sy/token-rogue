import { readFileSync } from "node:fs";
import { Texture } from "pixi.js";
import { expect, it } from "vitest";
import { ARENA_HEIGHT, ARENA_WIDTH, WALKABLE } from "../contract/types";
import type { Layout } from "./aquarium";
import { Camera } from "./camera";
import { Districts } from "./districts";
import { fitRoom, previewAnchors } from "./mapLayout";

const raw = JSON.parse(readFileSync("public/assets/aquarium/big/layout.json", "utf8")) as Layout;
const { layout } = fitRoom(raw);

it("四面包含角块，所有模块的长轴共用整数接缝，无漏缝或重叠", () => {
  for (const [horizontal, end] of [[true, 0], [true, ARENA_HEIGHT], [false, 0], [false, ARENA_WIDTH]] as const) {
    const axis = horizontal ? 1 : 2;
    const size = horizontal ? 3 : 4;
    const row = layout.walls
      .filter(([, x, y, w, h]) => (horizontal ? (end ? y + h : y) : (end ? x + w : x)) === end)
      .sort((a, b) => a[axis] - b[axis]);
    let cursor = 0;
    for (const wall of row) {
      expect(wall[axis]).toBe(cursor);
      expect(Number.isInteger(wall[size]) && wall[size] > 0).toBe(true);
      cursor += wall[size];
    }
    expect(cursor).toBe(horizontal ? ARENA_WIDTH : ARENA_HEIGHT);
  }
});

it("墙灯跟随模块，所有灯心留在可走区外；新版摆位表不再扩排", () => {
  for (const [, x, y] of layout.lights) {
    expect(x < WALKABLE.minX || y < WALKABLE.minY || x > WALKABLE.maxX || y > WALKABLE.maxY).toBe(true);
    expect(layout.walls.filter(([, a, b, w, h]) => x >= a && y >= b && x < a + w && y < b + h)).toHaveLength(1);
  }
  expect(fitRoom(layout).layout).toBe(layout);
});

it("按九个 id 定位地标、导光和地面贴花，支持入口传入调整后的坐标", () => {
  const map = {
    hub: previewAnchors.hub,
    pois: previewAnchors.pois.map(p => ({ ...p, x: p.x + 12, y: p.y - 10 })).reverse(),
  };
  const { layout: moved } = fitRoom(raw, [], map);
  expect(moved.marks).toHaveLength(13);
  const sites = new Districts(map, Texture.WHITE);
  const camera = new Camera();
  for (const [i, p] of map.pois.entries()) {
    expect(moved.marks.some(([, x, y]) => x === p.x && y === p.y)).toBe(true);
    expect(sites.children[i]).toMatchObject({ x: p.x, y: p.y });
    camera.aim(p);
    sites.cullSites(camera);
    expect(sites.children[i]!.visible).toBe(true);
  }
  camera.aim({ x: 0, y: 0 });
  sites.cullSites(camera);
  expect(sites.children.filter(s => s.visible).length).toBeLessThan(map.pois.length);
  sites.destroy({ children: true });
});
