import { ARENA_HEIGHT, ARENA_WIDTH, type ArenaMapDef } from "../contract/types";
import type { AmbientGroup } from "./ambient";
import type { Layout } from "./aquarium";

type Wall = Layout["walls"][number];
type Mark = Layout["marks"][number];
export type MapArt = Pick<ArenaMapDef, "hub" | "pois">;

// 无参入口和旧场景只需要展示坐标，不在渲染层推算节点或生成规则。
export const previewAnchors: MapArt = {
  hub: { minX: 1100, maxX: 1900, minY: 650, maxY: 1250 },
  pois: [
    { id: "hub", name: "中央主算力池", x: 1500, y: 950 },
    { id: "nw", name: "西北冷却水池", x: 850, y: 500 },
    { id: "ne", name: "东北机柜长廊", x: 2150, y: 500 },
    { id: "sw", name: "西南主控终端", x: 850, y: 1400 },
    { id: "se", name: "东南排水泵房", x: 2150, y: 1400 },
    { id: "north", name: "北中继", x: 1500, y: 350 },
    { id: "south", name: "南中继", x: 1500, y: 1550 },
    { id: "west", name: "西中继", x: 700, y: 950 },
    { id: "east", name: "东中继", x: 2300, y: 950 },
  ],
};

const motifs: Record<string, string> = {
  hub: "hatch",
  nw: "drain",
  ne: "stencil",
  sw: "keyboard",
  se: "fan",
  north: "fan",
  south: "drain",
  west: "hatch",
  east: "hatch",
};

function landmarks(source: Mark[], map: MapArt) {
  const marks: Mark[] = [];
  const add = (name: string, x: number, y: number, scale: number) => {
    const mark = source.find(([key]) => key === name);
    if (mark) marks.push([name, x, y, mark[3] * scale, mark[4] * scale, mark[5]]);
  };
  for (const { id, x, y } of map.pois) {
    add(motifs[id] ?? "stencil", x, y, id === "hub" ? 1.45 : id.length === 2 ? 1.2 : 0.72);
    if (id === "nw") add("fan", x - 440, y - 220, 0.88);
    if (id === "ne") add("hatch", x + 400, y - 210, 0.94);
    if (id === "sw") add("crack", x - 455, y + 180, 1);
    if (id === "se") add("drain", x + 450, y + 180, 1.15);
  }
  return marks;
}

/** 只在加载时扩排旧图集。墙、鱼缸、灯共用模块内坐标；不改 Pixi 缓存的原始 JSON。 */
export function fitRoom(source: Layout, actors: AmbientGroup[] = [], map = previewAnchors) {
  const [width, height] = source.world;
  if (width === ARENA_WIDTH && height === ARENA_HEIGHT) return { layout: source, groups: actors };
  const layout: Layout = {
    world: [ARENA_WIDTH, ARENA_HEIGHT],
    edge: source.edge,
    marks: landmarks(source.marks, map),
    walls: [],
    lights: [],
  };
  const groups: AmbientGroup[] = [];
  function place(wall: Wall, target: Wall) {
    const [, x, y, w, h] = wall;
    const [, left, top, tw, th] = target;
    const sx = tw / w,
      sy = th / h;
    const X = (px: number) => left + (px - x) * sx;
    const Y = (py: number) => top + (py - y) * sy;
    const group = actors[source.walls.indexOf(wall)];
    if (group?.wall === wall[0]) {
      const [part, bx, by, bw, bh, flip] = group.back;
      groups[layout.walls.length] = {
        wall: group.wall,
        back: [part, X(bx), Y(by), bw * sx, bh * sy, flip],
        actors: group.actors.map(([key, ax, ay, aw, ah, mirror, alpha, dx, dy]) => [
          key,
          X(ax),
          Y(ay),
          aw * sx,
          ah * sy,
          mirror,
          alpha,
          dx * sx,
          dy * sy,
        ]),
      };
    }
    layout.walls.push(target);
    for (const [kind, lx, ly, lw, lh, angle] of source.lights) {
      if (lx < x || ly < y || lx >= x + w || ly >= y + h) continue;
      const vertical = angle % 180 !== 0;
      layout.lights.push([kind, X(lx), Y(ly), lw * (vertical ? sy : sx), lh * (vertical ? sx : sy), angle]);
    }
  }
  const dw = ARENA_WIDTH - width,
    dh = ARENA_HEIGHT - height;
  for (const wall of source.walls) {
    const [name, x, y, w, h] = wall;
    if (name.length === 2) place(wall, [name, x ? x + dw : 0, y ? y + dh : 0, w, h]);
  }
  for (const side of ["top", "bottom", "left", "right"]) {
    const horizontal = side === "top" || side === "bottom";
    const start = horizontal ? 1 : 2,
      size = horizontal ? 3 : 4;
    const row = source.walls.filter(([name]) => name.startsWith(side)).sort((a, b) => a[start] - b[start]);
    if (!row.length) continue;
    // 保留角块，沿长轴重复中段；每段共用取整后的端点，最后一段精确贴到另一角。
    const modules = [...row, ...row.slice(1)];
    const length = (list: Wall[]) => list.reduce((sum, m) => sum + m[size], 0);
    const ratio = (length(row) + (horizontal ? dw : dh)) / length(modules);
    const origin = row[0]![start];
    let used = 0,
      at = origin;
    for (const wall of modules) {
      const [name, x, y, w, h] = wall;
      used += wall[size];
      const next = origin + Math.round(used * ratio);
      place(wall, horizontal ? [name, at, y ? y + dh : 0, next - at, h] : [name, x ? x + dw : 0, at, w, next - at]);
      at = next;
    }
  }
  return { layout, groups };
}
