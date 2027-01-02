// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { type Container, MeshPlane, Sprite, Texture } from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WALKABLE, type RenderFrame } from "../contract/types";
import { Ambient, type AmbientGroup, LAMP_SHADE, loadAmbient, STREAM_SEC, STREAM_SWAY } from "./ambient";
import { fitRoom } from "./mapLayout";
import type { Layout } from "./aquarium";
import * as assets from "./assets";
import { Camera } from "./camera";
import { type AtlasData, PartAtlas } from "./partAtlas";

const read = (name: string) => JSON.parse(readFileSync(`public/assets/aquarium/big/${name}.json`, "utf8"));
const raw = read("layout") as Layout;
const data = read("ambient") as AtlasData & { groups: AmbientGroup[] };
const { layout, groups } = fitRoom(raw, data.groups);
data.groups = groups;
const lamps = layout.lights.filter(([type]) => type !== "tank").length;
const textures = Object.fromEntries(layout.walls.map(([n]) => [n, Texture.WHITE]));
const make = (walls: Record<string, Texture | null> = textures, groups = data.groups) =>
  new Ambient({ atlas: new PartAtlas(data, Texture.WHITE.source), groups }, { layout, textures: walls });

const at = (x: number, y: number) => {
  const camera = new Camera();
  camera.aim({ x, y });
  return camera;
};
const NW = at(0, 0);
type Phase = RenderFrame["state"]["phase"];
const tick = (a: Ambient, { ms = 1000 / 60, phase = "playing" as Phase, runId = 1, boss = 0, restart = false, camera = NW } = {}) =>
  a.update({ state: { phase, runId }, events: restart ? [{ type: "run_started", runId }] : [], deltaMs: ms }, camera, boss);

const GROUPS = data.groups.length;
const groupsOf = (a: Ambient) => a.view.children.slice(0, GROUPS) as Container[];
const lampsOf = (a: Ambient) => a.view.children.slice(GROUPS) as Sprite[];
/** 全部位置、大小、明暗和网格顶点。 */
const look = (c: Container): number[] => [
  c.x, c.y, c.scale.x, c.alpha, c.tint,
  ...("geometry" in c ? Array.from((c as MeshPlane).geometry.positions) : []),
  ...c.children.flatMap((k) => look(k as Container)),
];
afterEach(() => vi.restoreAllMocks());

describe("水族馆微动", () => {
  it("各组和墙按下标对上，每组先铺空缸再画动物；灯只取长条和机柜", () => {
    expect(data.groups.map((g) => g.wall)).toEqual(layout.walls.map(([n]) => n));
    const a = make();
    tick(a);
    groupsOf(a).forEach((view, i) => {
      const { back, actors } = data.groups[i]!;
      expect(view.children).toHaveLength(1 + actors.length);
      const under = view.children[0] as Sprite;
      expect([under.x, under.y]).toEqual([back[1], back[2]]);
      expect(under.width).toBeCloseTo(back[3]);
      expect(under.height).toBeCloseTo(back[4]);
      expect(under.alpha).toBe(1);
      expect(under.scale.x < 0).toBe(back[5]);
    });
    expect(lampsOf(a)).toHaveLength(lamps);
  });

  it("鱼和水母偏移不超过素材给的范围，也不进可走行区", () => {
    const a = make();
    const cameras = [at(0, 0), at(3000, 0), at(0, 1900), at(3000, 1900), at(1500, 0), at(1500, 1900), at(0, 950), at(3000, 950)];
    for (let n = 0; n < 1200; n++) {
      tick(a, { camera: cameras[n % 8]!, ms: 50 });
      groupsOf(a).forEach((view, i) => {
        if (!view.visible) return;
        data.groups[i]!.actors.forEach(([part, x, y, w, h, , , dx, dy], j) => {
          if (part === "stream") return;
          const actor = view.children[j + 1]!;
          let box: number[];
          if (actor instanceof MeshPlane) {
            const v = actor.geometry.positions;
            const xs = [...v].filter((_, k) => k % 2 === 0),
              ys = [...v].filter((_, k) => k % 2);
            box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
          } else {
            const s = actor as Sprite;
            box = [s.x - s.width / 2, s.y - s.height / 2, s.x + s.width / 2, s.y + s.height / 2];
          }
          const slack = 0.01;
          const inside = box[0]! >= x - w / 2 - dx - slack && box[2]! <= x + w / 2 + dx + slack && box[1]! >= y - h / 2 - dy - slack && box[3]! <= y + h / 2 + dy + slack;
          expect(inside, `${i} ${part}`).toBe(true);
          const { minX, minY, maxX, maxY } = WALKABLE;
          expect(box[2]! <= minX || box[0]! >= maxX || box[3]! <= minY || box[1]! >= maxY, `${i} ${part}`).toBe(true);
        });
      });
    }
  });

  it("鱼头朝着游的方向", () => {
    const a = make();
    tick(a);
    const fish = groupsOf(a)[4]!.children[1] as Sprite;
    let right = 0,
      left = 0;
    for (let i = 0; i < 700; i++) {
      const x = fish.x;
      tick(a);
      if (Math.abs(fish.x - x) < 0.05) continue;
      if (fish.x > x) right++;
      else left++;
      expect(Math.sign(fish.scale.x)).toBe(fish.x > x ? -1 : 1);
    }
    expect(Math.min(right, left)).toBeGreaterThan(100);
  });

  it("水流 0.9 秒循环一次，管口和接水处不动，中段摆动不超过 0.6px，薄片之间不裂开", () => {
    const a = make();
    tick(a);
    const stream = groupsOf(a)[0]!.children[1] as Container;
    const slices = stream.children as MeshPlane[];
    const first = look(stream);
    const rest = slices[0]!.geometry.positions[0]!;
    let moved = 0;
    for (let i = 0; i < 54; i++) {
      tick(a, { ms: (STREAM_SEC * 1000) / 54 });
      expect(slices[0]!.geometry.positions[0]).toBeCloseTo(rest, 4);
      expect(slices.at(-1)!.geometry.positions[6]).toBeCloseTo(rest, 4);
      slices.forEach((s, k) => {
        const p = s.geometry.positions;
        moved = Math.max(moved, Math.abs(p[0]! - rest));
        if (!k) return;
        const above = slices[k - 1]!.geometry;
        expect([p[0], p[1]]).toEqual([above.positions[6], above.positions[7]]);
        expect(s.geometry.uvs[1]).toBe(above.uvs[7]);
      });
    }
    expect(moved).toBeGreaterThan(0.3);
    expect(moved).toBeLessThanOrEqual(STREAM_SWAY);
    look(stream).forEach((v, i) => expect(v).toBeCloseTo(first[i]!, 3));
  });

  it("屏幕外的墙和灯不画也不更新，八个方向都裁到只剩看得见的", () => {
    const a = make();
    tick(a);
    const far = groupsOf(a)[3]!;
    expect(far.visible).toBe(false);
    const before = look(far);
    for (let i = 0; i < 30; i++) tick(a);
    expect(look(far)).toEqual(before);
    for (const camera of [NW, at(3000, 1900), at(1500, 950)]) {
      tick(a, { camera });
      groupsOf(a).forEach((view, i) => {
        const [, x, y, w, h] = layout.walls[i]!;
        if (x < camera.left + 1200 && x + w > camera.left && y < camera.top + 760 && y + h > camera.top) expect(view.visible).toBe(true);
      });
      expect(groupsOf(a).filter((v) => v.visible).length).toBeLessThan(GROUPS);
    }
  });

  it("暂停完全冻结，重开和换局号都从头开始，零件数不变", () => {
    const a = make();
    tick(a);
    const start = look(a.view);
    const count = a.view.children.length;
    for (let i = 0; i < 90; i++) tick(a);
    const now = look(a.view);
    expect(now).not.toEqual(start);
    for (let i = 0; i < 20; i++) tick(a, { phase: "paused" });
    expect(look(a.view)).toEqual(now);
    tick(a, { restart: true });
    expect(look(a.view)).toEqual(start);
    for (let i = 0; i < 90; i++) tick(a);
    tick(a, { runId: 2 });
    expect(look(a.view)).toEqual(start);
    expect(a.view.children).toHaveLength(count);
  });

  it("60 和 180 帧每秒走到同一处", () => {
    const run = (fps: number) => {
      const a = make();
      tick(a);
      for (let i = 0; i < fps * 3; i++) tick(a, { ms: 1000 / fps });
      return look(a.view);
    };
    const slow = run(60);
    run(180).forEach((v, i) => {
      // 水流的灰度取整，可能差一级。
      if (Math.abs(v) < 1e5) expect(v).toBeCloseTo(slow[i]!, 3);
    });
  });

  it("Boss 灯亮时鱼隐去、遮片撤掉，空缸和水流照旧；灯灭后回来", () => {
    const a = make();
    tick(a, { boss: 1 });
    const [corner, tank] = [groupsOf(a)[0]!, groupsOf(a)[4]!];
    expect(tank.visible).toBe(true);
    expect(tank.children.map((c) => c.alpha)).toEqual([1, 0, 0, 0, 0]);
    expect(corner.children[1]!.alpha).toBeCloseTo(0.71);
    const jelly = groupsOf(a)[layout.walls.findIndex(([n]) => n === "left0")]!.children[1]!;
    expect(jelly.alpha).toBeGreaterThan(0.3);
    expect(jelly.alpha).toBeLessThan(0.6);
    expect(lampsOf(a).every((s) => !s.visible)).toBe(true);
    tick(a);
    expect(tank.children[1]!.alpha).toBeCloseTo(0.86);
    expect(lampsOf(a).some((s) => s.visible)).toBe(true);
  });

  it("指示灯只变暗，最深 0.12，3 到 6 秒一轮", () => {
    const a = make();
    const lamp = lampsOf(a)[0]!;
    let low = 1,
      high = 0;
    for (let i = 0; i < 60 * 6; i++) {
      tick(a);
      low = Math.min(low, lamp.alpha);
      high = Math.max(high, lamp.alpha);
    }
    expect(low).toBeLessThan(0.002);
    expect(high).toBeGreaterThan(LAMP_SHADE - 0.002);
    expect(high).toBeLessThanOrEqual(LAMP_SHADE);
  });

  it("某块墙没读到、摆位表对不上时，这一组不画，其余照旧", () => {
    expect(make({ ...textures, top0: null }).view.children).toHaveLength(GROUPS - layout.walls.filter(([n]) => n === "top0").length + lamps);
    const swapped = [data.groups[4]!, ...data.groups.slice(1)];
    expect(make(textures, swapped).view.children).toHaveLength(GROUPS - 1 + lamps);
  });

  it.each(["ambient.json", "ambient.png"])("缺 %s 时返回空并报出文件名", async (missing) => {
    const asked = vi.spyOn(assets, "tryLoad").mockImplementation(async (url) => (url.endsWith(missing) ? null : ({} as never)));
    expect(await loadAmbient("/assets/")).toBeNull();
    expect(asked.mock.calls.map(([url]) => url)).toContain(`/assets/aquarium/big/${missing}`);
  });
});
