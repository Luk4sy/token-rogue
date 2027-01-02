// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { Container, Texture } from "pixi.js";
import { describe, expect, it } from "vitest";
import type { EnemyId, GamePhase, RenderFrame } from "../contract/types";
import { fitRoom } from "./mapLayout";
import type { Layout } from "./aquarium";
import { BossArrows, BossLights, bossOnStage, markFor, spread } from "./bossScene";
import { Camera } from "./camera";
import type { Box } from "./grokRig";
import { PartAtlas, type AtlasData } from "./partAtlas";

const read = (path: string) => JSON.parse(readFileSync("public/assets/" + path, "utf8")) as unknown;
const { layout } = fitRoom(read("aquarium/big/layout.json") as Layout);
const atlas = new PartAtlas(read("boss-fx/boss-fx.json") as AtlasData, Texture.WHITE.source);
const art = { layout, textures: { edge: Texture.WHITE } };

const boss = (enemyId: EnemyId, x: number, y: number, bossIndex = 0) => ({ enemyId, x, y, prevX: x, prevY: y, bossIndex, radius: 30 });
const frame = ({ enemies = [] as object[], spawnMarkers = [] as object[], phase = "playing" as GamePhase, runId = 1, deltaMs = 50 } = {}) =>
  ({ state: { enemies, spawnMarkers, phase, runId }, events: [], alpha: 1, deltaMs }) as unknown as RenderFrame;

describe("Boss 战灯光", () => {
  it("从 Boss 预警起 1 秒亮起，暂停冻结，全灭或波末 1 秒收回，重开立刻熄", () => {
    const camera = new Camera();
    const lights = new BossLights(art, atlas);
    const run = (n: number, f: RenderFrame) => {
      for (let i = 0; i < n; i++) lights.update(f, camera);
      return lights.amount;
    };
    expect(run(5, frame({ enemies: [boss("popup_bug", 900, 500)] }))).toBe(0);
    expect(lights.walls.visible).toBe(false);
    expect(run(10, frame({ spawnMarkers: [{ enemyId: "grok_elite" }] }))).toBeCloseTo(0.5);
    expect(run(10, frame({ enemies: [boss("grok_elite", 900, 500)], phase: "paused" }))).toBeCloseTo(0.5);
    expect(run(10, frame({ enemies: [boss("grok_elite", 900, 500)] }))).toBeCloseTo(1);
    expect(lights.edge.alpha).toBeCloseTo(0.2);
    expect(run(10, frame({ enemies: [boss("grok_elite", 900, 500)], phase: "wave_sweep" }))).toBeCloseTo(0.5);
    expect(run(11, frame())).toBe(0);
    run(20, frame({ enemies: [boss("gemini_twin", 900, 500)] }));
    expect(run(1, frame({ runId: 2 }))).toBe(0);
  });

  it("女王四边琥珀，双子上左金、右下紫粉，墙灯左黄右紫", () => {
    const lights = new BossLights(art, atlas);
    const tints = () => lights.edge.children.map((s) => s.tint);
    lights.update(frame({ enemies: [boss("grok_elite", 900, 500)] }), new Camera());
    expect(new Set(tints())).toEqual(new Set([0xffad47]));
    lights.update(frame({ enemies: [boss("gemini_twin", 900, 500)] }), new Camera());
    expect(tints()).toEqual([0xfbbf24, 0xe879f9, 0xe879f9, 0xfbbf24]);
    layout.lights.forEach(([type, x], i) => {
      const sprite = lights.walls.children[i] as unknown as { texture: Texture };
      const name = type === "tank" ? type : type + (x < 1500 ? "_yellow" : "_orchid");
      expect(sprite.texture).toBe(atlas.textures[name]);
    });
  });

  it("缺图不报错", () => {
    const lights = new BossLights({ layout: null, textures: {} }, null);
    lights.update(frame({ enemies: [boss("grok_elite", 900, 500)] }), new Camera());
    expect(lights.edge.children).toHaveLength(0);
    expect(bossOnStage(frame().state)).toBeNull();
  });
});

describe("屏幕外的 Boss 箭头", () => {
  // 画面是 300～1500 × 190～950
  const camera = new Camera();
  camera.aim({ x: 900, y: 570 });

  it("身体还露着一点就不画，整个出去才画在边内 28px，指向它", () => {
    expect(markFor(camera, 1529, 570, [-30, -30, 30, 30])).toBeNull();
    expect(markFor(camera, 1531, 570, [-30, -30, 30, 30])).toMatchObject({ x: 1172, y: 380, angle: 0 });
    expect(markFor(camera, 200, 570, [-30, -30, 30, 30])).toMatchObject({ x: 28, y: 380 });
    expect(Math.abs(markFor(camera, 200, 570, [-30, -30, 30, 30])!.angle)).toBeCloseTo(Math.PI);
    expect(markFor(camera, 900, 1050, [-30, -30, 30, 30])).toMatchObject({ x: 600, y: 732, angle: Math.PI / 2 });
    const corner = markFor(camera, 1700, 1090, [-30, -30, 30, 30])!;
    expect(corner).toMatchObject({ x: 1172, y: 732 });
    expect(corner.angle).toBeGreaterThan(0);
    expect(corner.angle).toBeLessThan(Math.PI / 2);
  });

  it("头顶和脚底离圆心不一样远时，上下各按自己那边算", () => {
    const box: Box = [-60, -108, 60, 41];
    expect(markFor(camera, 900, 1057, box)).toBeNull();
    expect(markFor(camera, 900, 1059, box)).toMatchObject({ y: 732 });
    expect(markFor(camera, 900, 150, box)).toBeNull();
    expect(markFor(camera, 900, 148, box)).toMatchObject({ y: 28 });
  });

  it("越远越淡，最低 60%", () => {
    const [near, mid, far] = [1531, 1700, 9000].map((x) => markFor(camera, x, 570, [-30, -30, 30, 30])!.alpha);
    expect(near).toBeGreaterThan(0.99);
    expect(mid).toBeLessThan(near!);
    expect(mid).toBeGreaterThan(0.6);
    expect(far).toBe(0.6);
  });

  it("两只双子各用各的颜色，挤在一处时沿屏幕边错开；杂兵没有箭头", () => {
    const arrows = new BossArrows(Texture.WHITE);
    const box = (): Box => [-30, -30, 30, 30];
    const shown = () => arrows.view.children.filter((a) => a.visible);
    arrows.update(frame({ enemies: [boss("gemini_twin", 1700, 570), boss("popup_bug", 1700, 300), boss("gemini_twin", 1700, 575, 1)] }), camera, box);
    const [a, b] = shown();
    expect([a!.tint, b!.tint]).toEqual([0xfbbf24, 0xe879f9]);
    expect(a!.x).toBe(1172);
    expect(b!.y - a!.y).toBeCloseTo(28);
    arrows.update(frame({ enemies: [boss("grok_elite", 1700, 570)] }), camera, box);
    expect(shown().map((s) => s.tint)).toEqual([0xff4d6d]);
    arrows.update(frame({ enemies: [boss("popup_bug", 1700, 570)] }), camera, box);
    expect(shown()).toHaveLength(0);
  });

  it("双子和节点同在右下角时，三者都留在屏内且不重叠", () => {
    const arrows = new BossArrows(Texture.WHITE);
    const node = new Container();
    node.position.set(1172, 732);
    arrows.update(frame({ enemies: [boss("gemini_twin", 2700, 1800), boss("gemini_twin", 2750, 1700, 1)] }),
      camera, () => [-30, -30, 30, 30], node);
    expect(node.y).toBeGreaterThanOrEqual(28);
    expect(node.y).toBeLessThanOrEqual(732);
    for (const a of arrows.view.children) expect(Math.hypot(node.x - a.x, node.y - a.y)).toBeGreaterThanOrEqual(36);
  });

  it("错开后仍在画面内", () => {
    const a = { x: 1172, y: 732, angle: 0, alpha: 1 },
      b = { ...a };
    spread(a, b);
    expect(b.y).toBe(732);
    expect(a.y).toBe(704);
  });
});
