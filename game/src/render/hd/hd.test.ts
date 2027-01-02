import { Book, HD2DSpriteActor } from "./actor";
import idleDoc from "./dafeiyu-idle.json";
import runDoc from "./dafeiyu-run.json";
import { vi } from "vitest";

import { describe, expect, it } from "vitest";
import * as T from "three";
import { fitCamera, look, pick, X, Z } from "./camera";
import { resolveClip, tile, type Sheet } from "./actor";
import { crush } from "./combat";
import hero from "./hero.json";

describe("整帧图集", () => {
  it("以 fps 循环或停在释放最后一帧", () => {
    const run = resolveClip(hero, "run"),
      cast = resolveClip(hero, "attack");
    expect(tile(run, 0.5)).toEqual(run.start);
    expect(tile(cast, 7)).toBe(cast.start + cast.count - 1);
  });
  it("每动作独立图、行列与锚点优先", () => {
    const sheet: Sheet = {
      ...hero,
      animations: {
        run: {
          image: "run.png",
          frameWidth: 256,
          frameHeight: 256,
          columns: 8,
          rows: 1,
          anchor: { x: 0.5, y: 0.92 },
          start: 0,
          count: 8,
          fps: 12,
          loop: true,
        },
      },
    };
    const c = resolveClip(sheet, "run");
    expect([c.image, c.frameHeight, c.anchor.y, tile(c, 0.51)]).toEqual(["run.png", 256, 0.92, 6]);
    expect(() => resolveClip({ ...sheet, version: 2 }, "run")).toThrow();
    expect(() => resolveClip({ ...sheet, animations: { run: { ...c, count: 9 } } }, "run")).toThrow();
  });
  it("史莱姆抬到 118% 后砸地回弹", () => {
    expect(crush(0.66, -1)).toBeCloseTo(0.68);
    expect(crush(0.97, -1)).toBeCloseTo(1.18);
    expect(crush(0, 0)).toBeCloseTo(0.52);
    expect(crush(0, 0.1)).toBeGreaterThan(1);
    expect(crush(0, 1)).toBeCloseTo(1);
  });
});
const screens = [
  [1440, 900],
  [640, 480],
  [1920, 1080],
  [390, 844],
] as const;
describe("透视反投影", () => {
  for (const [width, height] of screens)
    it("中心与四角落点 " + width, () => {
      const camera = new T.PerspectiveCamera(34, width / height, 0.12, 145);
      const rect = { width, height, left: 2, top: 44 };
      for (const angle of [0, 21, 115]) {
        look(camera, 18, -12, angle, 44);
        for (const a of [0, 0.5, 1])
          for (const b of [0, 0.5, 1]) {
            const q = pick(camera, rect, rect.left + a * width, rect.top + b * rect.height)!;
            const v = new T.Vector3(X(q.x), 0, Z(q.y)).project(camera);
            expect(v.x).toBeCloseTo(a * 2 - 1, 8);
            expect(v.y).toBeCloseTo(1 - b * 2, 8);
          }
        expect(pick(camera, rect, 3, 41)).toBeNull();
      }
    });
});

it("即梦跑帧与待机等高、脚线一致，移动施法不中断 14 fps 循环", async () => {
  const mock = vi
    .spyOn(T.TextureLoader.prototype, "loadAsync")
    .mockImplementation(async () => new T.Texture({ width: 3072, height: 2664 } as HTMLImageElement));
  const book = new Book();
  const sprite = new HD2DSpriteActor(book);
  try {
    await book.init();
    const run = book.clips.get("run")!;
    expect(run.grid).toMatchObject(runDoc.animations.run);
    expect(run.grid.fps).toBe(14);
    expect(book.clips.get("cast")).toBe(run);
    expect(book.clips.get("recover")).toBe(run);
    for (const key of ["idle", "attack", "dash", "hit"]) expect(book.clips.get(key)!.tex).not.toBe(run.tex);
    for (const right of [false, true]) {
      sprite.sample("run", 0.4, 1, right);
      expect((sprite.scale.y * 283) / 320).toBeCloseTo(231 / 296);
      expect(sprite.center.x).toBe(0.5);
      expect((sprite.center.y - 0.08) * sprite.scale.y).toBeCloseTo(8 / 296);
    }
    expect(tile(run.grid, 12 / 14)).toBe(0);
    sprite.sample("idle", 0, 1, false);
    const idle = book.clips.get("idle")!;
    expect(idle.grid).toMatchObject(idleDoc.animations.idle);
    expect(idle.grid.fps).toBe(7);
    expect(tile(idle.grid, 12 / 7)).toBe(0);
    for (const right of [false, true]) {
      sprite.sample("run", 0.2, 1, right);
      const size = sprite.scale.clone(),
        pivot = sprite.center.clone();
      for (let i = 0; i < 12; i++) {
        sprite.sample("idle", i / 7, 1, right);
        expect(sprite.material.map).toBe(idle.tex);
        expect(sprite.scale).toEqual(size);
        expect(sprite.center).toEqual(pivot);
      }
    }
    const dash = book.clips.get("dash")!;
    expect(dash.grid).toMatchObject({ count: 8, fps: 16, loop: true, frameWidth: 320, frameHeight: 320 });
    expect(tile(dash.grid, 0.5)).toBe(0);
    for (const right of [false, true]) {
      sprite.sample("run", 0, 1, right);
      const size = sprite.scale.y;
      sprite.sample("dash", 0.08, 1, right);
      expect(sprite.material.map).toBe(dash.tex);
      expect(sprite.scale.x).toBeCloseTo(size * 1.4);
      expect(sprite.scale.y).toBe(sprite.scale.x);
      expect(sprite.center.y).toBeCloseTo(0.08);
      expect((sprite.scale.y * 129) / 320).toBeLessThan((size * 283) / 320);
    }
    const attack = book.clips.get("attack")!;
    expect(attack.grid).toMatchObject({ count: 8, fps: 16, loop: false });
    expect(tile(attack.grid, 0.5)).toBe(7);
    for (const right of [false, true]) {
      sprite.sample("idle", 0, 1, right);
      const height = sprite.scale.y * 283,
        feet = sprite.scale.y * (sprite.center.y - 0.08);
      for (let i = 0; i < 8; i++) {
        sprite.sample("attack", i / 16, 1, right);
        expect(sprite.material.map).toBe(attack.tex);
        expect(sprite.scale.y * 277.5).toBeCloseTo(height);
        expect(sprite.scale.y * (sprite.center.y - 0.08)).toBeCloseTo(feet);
        expect(sprite.center.x).toBeCloseTo(0.5 + (right ? 7 : -7) / 320);
      }
    }
    sprite.sample("hit", 0, 1, false);
    expect(sprite.material.map).not.toBe(idle.tex);
    expect(sprite.scale.y).toBe(1);
  } finally {
    mock.mockRestore();
    sprite.dispose();
    book.dispose();
  }
});

import { Indicators, edgePoint } from "./indicators";
import { towers, wells, pebble } from "./finish";
describe("海台边缘与指示", () => {
  it("悬挑基座和装饰最远外廓都离开行走区", () => {
    for (const [x, z, k] of towers)
      expect(Math.max(Math.abs(x) - 30, Math.abs(z) - 19)).toBeGreaterThan(Math.max(3.55, 4 * k));
    for (const [x, z, k] of wells) expect(Math.min(30 - Math.abs(x), 19 - Math.abs(z))).toBeGreaterThan(1.9 * k);
  });
  it("岩石具有连续曲面法线", () => {
    const rock = pebble(),
      n = rock.attributes.normal!;
    for (let i = 0; i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1);
    rock.dispose();
  });
  it("只按射线经过的 HUD 内收，计入箭尖与描边", () => {
    const boxes = [
      { left: 220, right: 420, top: 8, bottom: 60 },
      { left: 555, right: 631, top: 41, bottom: 90 },
      { left: 180, right: 460, top: 420, bottom: 472 },
    ];
    const edge = (x: number, y: number) => edgePoint(x, y, 640, 480, 25, boxes);
    expect(edge(0, -1)).toEqual({ x: 320, y: 85 });
    expect(edge(0, 1)).toEqual({ x: 320, y: 395 });
    expect(edge(1, 0)).toEqual({ x: 615, y: 240 });
    expect(edge(0.8, -0.6)).toEqual({ x: 530, y: 82.5 });
  });

  for (const [w, h] of screens)
    it("全幅投影、DPR 与同向标记避让后瞄准 " + w, () => {
      const camera = new T.PerspectiveCamera(34, 1, 0.12, 145);
      const scale = fitCamera(camera, w, h, 1.5);
      look(camera, 0, 0, 12);
      const ctx = {
        setTransform: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        fillText: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        scale: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        closePath: vi.fn(),
        stroke: vi.fn(),
        fill: vi.fn(),
        arc: vi.fn(),
      };
      const view = { getContext: () => ctx, setAttribute: vi.fn(), style: { setProperty: vi.fn() } };
      vi.stubGlobal("document", { createElement: () => view, querySelector: () => null });
      try {
        const layer = new Indicators();
        layer.resize({
          width: w * scale,
          height: h * scale,
          clientWidth: w,
          clientHeight: h,
          style: {},
        } as HTMLCanvasElement);
        expect(ctx.setTransform).toHaveBeenCalledWith(scale, 0, 0, scale, 0, 0);
        expect(layer.view.width).toBe(w * scale);
        expect(layer.view.height).toBe(h * scale);
        expect(view.style.setProperty).toHaveBeenCalledWith("height", h + "px", "important");
        const target = { x: 2900, y: 1300, prevX: 2900, prevY: 1300 };
        const state = {
          enemies: ["gpt_boss", "fat_slime"].map((enemyId) => ({ ...target, enemyId })),
          dataNode: target,
          combatDrops: [{ ...target, kind: "drop_heal" }],
          spawnMarkers: [{ x: 1500, y: 950 }],
        };
        layer.draw({ state, alpha: 1 } as unknown as Parameters<Indicators["draw"]>[0], camera, true);
        expect(ctx.fillText.mock.calls.map((c) => c[0])).toEqual(["⬡", "◆", "+", "!"]);
        const q = new T.Vector3(X(target.x), 0, Z(target.y)).project(camera);
        const positions = ctx.translate.mock.calls;
        positions.forEach(([x, y], i) => {
          const angle = Math.atan2(((1 - q.y) * h) / 2 - y, ((1 + q.x) * w) / 2 - x);
          expect(ctx.rotate.mock.calls[i * 2]![0]).toBeCloseTo(angle, 9);
          expect(Math.min(x, w - x, y, h - y)).toBeCloseTo(w >= 1440 ? 35.11 : 24.13);
          for (const [px, py] of positions.slice(0, i)) expect(Math.hypot(x - px, y - py)).toBeGreaterThan(28);
        });
      } finally {
        vi.unstubAllGlobals();
      }
    });
});

import { heading, recoil, stridePhase } from "./mobs";
describe("三维杂兵", () => {
  it("喇叭局部正 Z 轴对准四象限和跨界目标", () => {
    for (let i = 0; i <= 64; i++) {
      const a = (i * Math.PI) / 32,
        yaw = heading(Math.cos(a), Math.sin(a));
      const dir = new T.Vector3(0, 0, 1).applyAxisAngle(new T.Vector3(0, 1, 0), yaw);
      expect(dir.x).toBeCloseTo(Math.cos(a));
      expect(dir.z).toBeCloseTo(Math.sin(a));
    }
  });
  it("炮筒有限行程，回位不积累", () => {
    const range = Array.from({ length: 61 }, (_, i) => recoil(i / 120));
    expect(range[0]).toBe(0);
    expect(Math.max(...range)).toBeLessThan(0.146);
    expect(range[4]).toBeGreaterThan(0.12);
    expect(Math.min(...range)).toBe(0);
    expect(range[60]).toBe(0);
  });
  it("六腿对侧错相，前后腿同步且始终有支撑", () => {
    for (let i = 0; i < 30; i++) {
      const lift = (s: number, k: number) => Math.max(0, Math.sin(stridePhase(i * 0.29, s, k)));
      expect(lift(-1, 0)).toBeCloseTo(lift(-1, 2));
      expect(lift(1, 1)).toBeCloseTo(lift(-1, 0));
      for (let k = 0; k < 3; k++) expect(lift(-1, k) * lift(1, k)).toBeCloseTo(0);
    }
  });
});
