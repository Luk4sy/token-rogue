import { Container, Graphics, Mesh, MeshGeometry, Sprite, Texture } from "pixi.js";
import { ARENA_WIDTH, VIEW_HEIGHT, VIEW_WIDTH, type DeepReadonly, type RenderFrame } from "../contract/types";
import type { AquariumArt } from "./aquarium";
import type { Camera } from "./camera";
import type { PartAtlas } from "./partAtlas";
import type { Box } from "./grokRig";
import { getTwinColor, isBossEnemy } from "./visualModel";

/** 灯和边光亮起、收掉各用的时间。 */
export const LIGHT_MS = 1000;
const AMBER = 0xffad47;
const GOLD = 0xfbbf24;
const ORCHID = 0xe879f9;
const EMERALD = 0x10b981;
const GROK = 0xff4d6d;

type State = DeepReadonly<RenderFrame["state"]>;

/** 场上或预警里的 Boss，没有返回 null。 */
export function bossOnStage({ phase, enemies, spawnMarkers }: Pick<State, "phase" | "enemies" | "spawnMarkers">) {
  if (phase === "wave_sweep") return null;
  return [...enemies, ...spawnMarkers].find((e) => isBossEnemy(e.enemyId))?.enemyId ?? null;
}

/** Boss 战的墙上灯位和屏幕四边的边光。地面亮度不变。 */
export class BossLights {
  /** 跟着地图走。 */
  readonly walls = new Container();
  /** 贴着屏幕，原点是画面左上角。 */
  readonly edge = new Container();
  amount = 0;
  private theme: ReturnType<typeof bossOnStage> = null;
  private runId = -1;
  private readonly lamps: { sprite: Sprite; amber: Texture; duo: Texture; reach: number }[] = [];
  /** 上、右、下、左。 */
  private readonly sides: Mesh[];
  private readonly alpha: number;

  constructor(art: AquariumArt, atlas: PartAtlas | null) {
    this.alpha = art.layout?.edge.alpha ?? 0;
    this.walls.visible = this.edge.visible = false;
    if (atlas && art.layout) {
      for (const [type, x, y, w, h, degrees] of art.layout.lights) {
        const tank = type === "tank";
        const amber = atlas.textures[tank ? type : type + "_amber"]!;
        const duo = tank ? amber : atlas.textures[type + (x < ARENA_WIDTH / 2 ? "_yellow" : "_orchid")]!;
        const sprite = new Sprite(amber);
        sprite.anchor.set(0.5);
        sprite.position.set(x, y);
        sprite.angle = degrees;
        sprite.setSize(w, h);
        this.walls.addChild(sprite);
        this.lamps.push({ sprite, amber, duo, reach: Math.max(w, h) });
      }
    }
    const texture = art.textures.edge;
    this.sides = texture && art.layout ? trapezoids(texture, art.layout.edge.depth) : [];
    if (this.sides.length) this.edge.addChild(...this.sides);
  }

  update({ state, events, deltaMs }: DeepReadonly<RenderFrame>, camera: Camera) {
    if (state.runId !== this.runId || events.some((e) => e.type === "run_started")) {
      this.runId = state.runId;
      this.amount = 0;
    }
    if (state.phase !== "paused") {
      const boss = bossOnStage(state);
      if (boss) this.dress(boss);
      const step = Math.min(50, Math.max(0, deltaMs)) / LIGHT_MS;
      this.amount = Math.max(0, Math.min(1, this.amount + (boss ? step : -step)));
    }
    this.walls.visible = this.edge.visible = this.amount > 0;
    if (!this.amount) return;
    const lit = this.amount * this.amount * (3 - 2 * this.amount);
    this.walls.alpha = lit;
    this.edge.alpha = lit * this.alpha;
    for (const { sprite, reach } of this.lamps) sprite.visible = camera.sees(sprite.x, sprite.y, reach);
  }

  private dress(boss: ReturnType<typeof bossOnStage>) {
    if (boss === this.theme) return;
    this.theme = boss;
    const twins = boss === "gemini_twin", gpt = boss === "gpt_boss";
    for (const { sprite, amber, duo } of this.lamps) {
      sprite.texture = twins ? duo : amber;
      sprite.tint = gpt ? 0x49ffc1 : 0xffffff;
    }
    this.sides.forEach((side, i) => (side.tint = gpt ? EMERALD : !twins ? AMBER : i === 1 || i === 2 ? ORCHID : GOLD));
  }
}

/** 四条向内淡出的光带，两头沿对角线切开，角上不会叠亮。 */
function trapezoids(texture: Texture, depth: number) {
  return ([[0, 0, 0], [VIEW_WIDTH, 0, 90], [VIEW_WIDTH, VIEW_HEIGHT, 180], [0, VIEW_HEIGHT, -90]] as const).map(([x, y, degrees], i) => {
    const length = i % 2 ? VIEW_HEIGHT : VIEW_WIDTH;
    const cut = depth / length;
    const side = new Mesh({
      geometry: new MeshGeometry({
        positions: new Float32Array([0, 0, length, 0, length - depth, depth, depth, depth]),
        uvs: new Float32Array([0, 0, 1, 0, 1 - cut, 1, cut, 1]),
        indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
      }),
      texture,
    });
    side.position.set(x, y);
    side.angle = degrees;
    return side;
  });
}

const ARROW = { inset: 28, width: 24, height: 17, alphaMin: 0.6 };
/** 离屏幕边这么远时淡到最低。 */
const FAINT_AT = 500;

export interface Mark {
  x: number;
  y: number;
  angle: number;
  alpha: number;
}

/** 屏幕外的东西该在哪画箭头，坐标从画面左上角算起。box 是身体相对 (x, y) 的外框，还露着一点就返回 null。 */
export function markFor(camera: Camera, x: number, y: number, [left, top, right, bottom]: Box): Mark | null {
  const sx = x - camera.left,
    sy = y - camera.top;
  const beyond = Math.max(-sx - right, sx + left - VIEW_WIDTH, -sy - bottom, sy + top - VIEW_HEIGHT);
  if (beyond < 0) return null;
  const { inset, alphaMin } = ARROW;
  const ax = Math.max(inset, Math.min(VIEW_WIDTH - inset, sx)),
    ay = Math.max(inset, Math.min(VIEW_HEIGHT - inset, sy));
  return { x: ax, y: ay, angle: Math.atan2(sy - ay, sx - ax), alpha: Math.max(alphaMin, 1 - ((1 - alphaMin) * beyond) / FAINT_AT) };
}

/** 两只双子在同一个方向时，把箭头沿屏幕边错开，免得叠成一个。 */
export function spread(a: Mark, b: Mark) {
  const gap = ARROW.width + 4;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  if (Math.hypot(dx, dy) >= gap) return;
  // 贴着左右边时上下错开，贴着上下边时左右错开。
  const upright = a.x <= ARROW.inset || a.x >= VIEW_WIDTH - ARROW.inset;
  const axis = upright ? "y" : "x";
  const limit = (upright ? VIEW_HEIGHT : VIEW_WIDTH) - ARROW.inset;
  const [low, high] = a[axis] <= b[axis] ? [a, b] : [b, a];
  const middle = Math.max(ARROW.inset + gap / 2, Math.min(limit - gap / 2, (a[axis] + b[axis]) / 2));
  low[axis] = middle - gap / 2;
  high[axis] = middle + gap / 2;
}

/** 屏幕外 Boss 的箭头，原点是画面左上角。 */
export class BossArrows {
  readonly view = new Container();
  private readonly arrows: Container[];

  constructor(texture: Texture | null) {
    this.arrows = [0, 1].map(() => {
      const arrow = texture ? new Sprite(texture) : plainArrow();
      if (arrow instanceof Sprite) {
        arrow.anchor.set(0.5);
        arrow.setSize(ARROW.width, ARROW.height);
      }
      arrow.visible = false;
      return arrow;
    });
    this.view.addChild(...this.arrows);
  }

  /** box 给出这只 Boss 画出来的身体外框，不算武器和翅膀。 */
  update({ state, alpha }: DeepReadonly<RenderFrame>, camera: Camera, box: (e: State["enemies"][number]) => Box, node?: Container) {
    const found: { mark: Mark; tint: number }[] = [];
    for (const e of state.enemies) {
      if (!isBossEnemy(e.enemyId)) continue;
      const mark = markFor(camera, e.prevX + (e.x - e.prevX) * alpha, e.prevY + (e.y - e.prevY) * alpha, box(e));
      if (mark) found.push({ mark, tint: e.enemyId === "gpt_boss" ? EMERALD : e.enemyId === "gemini_twin" ? getTwinColor(e.bossIndex) : GROK });
    }
    if (found.length > 1) spread(found[0]!.mark, found[1]!.mark);
    // 节点和双子都在同一角时，保留双子的边缘间距，节点沿原边就近让位。
    if (node?.visible && found.length) {
      const vertical = node.x === ARROW.inset || node.x === VIEW_WIDTH - ARROW.inset;
      const axis = vertical ? "y" : "x";
      const max = (vertical ? VIEW_HEIGHT : VIEW_WIDTH) - ARROW.inset;
      const start = node[axis];
      const free = () => found.every(({ mark }) => Math.hypot(mark.x - node.x, mark.y - node.y) >= 36);
      for (let d = 36; !free() && d <= 144; d += 36) {
        node[axis] = Math.min(max, start + d);
        if (!free()) node[axis] = Math.max(ARROW.inset, start - d);
      }
    }
    this.arrows.forEach((arrow, i) => {
      const item = found[i];
      arrow.visible = !!item;
      if (!item) return;
      arrow.position.set(item.mark.x, item.mark.y);
      arrow.rotation = item.mark.angle;
      arrow.alpha = item.mark.alpha;
      arrow.tint = item.tint;
    });
  }
}

/** 缺图时的三角箭头。 */
function plainArrow() {
  return new Graphics()
    .poly([12, 0, -10, 8.5, -5, 0, -10, -8.5])
    .fill(0xffffff)
    .stroke({ color: 0x07152b, width: 2, join: "round" });
}
