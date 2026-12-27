import { Container, Sprite } from "pixi.js";
import type { DeepReadonly, RenderFrame } from "../contract/types";
import type { PartAtlas } from "./partAtlas";
import { Pieces } from "./pieces";

/** 同时在地上的水环最多这么多。 */
export const MAX_RINGS = 8;
/** 转身时步态会跳一下，两个水环至少隔这么久。 */
const STEP_GAP_MS = 110;

/** 跑步时每落一脚，脚下荡开一个小水环。贴地，垫在预警和怪下面。 */
export class FootRings {
  readonly rings: Pieces;
  private step: number | null = null;
  private since = STEP_GAP_MS;
  private runId = -1;

  constructor(atlas: PartAtlas) {
    this.rings = new Pieces(atlas, MAX_RINGS);
  }

  /** stride 每走两步加一，flip 为正时脸朝左。 */
  update({ state, events, deltaMs }: DeepReadonly<RenderFrame>, { stride, flip }: { stride: number; flip: number }, x: number, y: number) {
    if (state.runId !== this.runId || events.some((e) => e.type === "run_started")) {
      this.runId = state.runId;
      this.rings.reset();
      this.step = null;
      this.since = STEP_GAP_MS;
    }
    if (state.phase === "paused") return;
    const dt = Math.min(50, Math.max(0, deltaMs));
    this.rings.update(dt);
    this.since += dt;
    const running = (state.phase === "playing" || state.phase === "wave_sweep") && state.player.moving && !state.player.dashTicks;
    const step = running ? Math.floor(stride * 2) : null;
    if (step !== null && step !== this.step && this.since >= STEP_GAP_MS) {
      this.since = 0;
      this.rings.add("ring", { x: x - 10 * flip, y: y + 36, from: 0.35, to: 0.95, life: 480, alpha: 0.8, fade: 0.3 });
    }
    this.step = step;
  }
}

/** 同屏最多给这么多颗豆子画水尾。 */
export const MAX_TAILS = 40;
/** 水尾从豆子中心算起最长多少逻辑像素，露在外面的只有一半多。 */
export const TAIL_LENGTH = 24;
const TAIL_HEIGHT = 8;
const TAIL_ALPHA = 0.75;
/** 超过这么多条就一起变淡，满屏豆子时加起来也不会更亮。 */
const CROWD = 14;

/** 被吸过来的豆子身后的一小截水。每帧按豆子的位置重摆，自己不记时间。 */
export class BeadTails {
  readonly view = new Container();
  private readonly tails: Sprite[];
  private used = 0;

  constructor(atlas: PartAtlas) {
    this.tails = Array.from({ length: MAX_TAILS }, () => {
      const tail = new Sprite(atlas.textures.wake!);
      // 图里水头朝右，水头藏在豆子底下。
      tail.anchor.set(0.85, 0.5);
      tail.tint = 0xa8e4ff;
      tail.visible = false;
      return tail;
    });
    this.view.addChild(...this.tails);
  }

  begin() {
    this.used = 0;
  }

  /** (dx, dy) 是豆子一步走过的距离。 */
  add(x: number, y: number, dx: number, dy: number) {
    const speed = Math.hypot(dx, dy);
    if (speed < 0.5 || this.used >= MAX_TAILS) return;
    const tail = this.tails[this.used++]!;
    tail.position.set(x, y);
    tail.rotation = Math.atan2(dy, dx);
    tail.setSize(Math.min(TAIL_LENGTH, 6 + speed * 2.4), TAIL_HEIGHT);
  }

  end() {
    const alpha = TAIL_ALPHA * Math.min(1, CROWD / Math.max(1, this.used));
    this.tails.forEach((tail, i) => {
      tail.visible = i < this.used;
      tail.alpha = alpha;
    });
  }
}

/** 波末吸豆走弧线，偏离直线多远。left 是剩下时间的比例，far 是离主角多远。 */
export const sweepArc = (left: number, far: number) => Math.sin(left * Math.PI) * Math.min(42, far * 0.22);
