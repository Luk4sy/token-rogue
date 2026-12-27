import { Container, type Sprite } from "pixi.js";
import type { DeepReadonly, RenderFrame } from "../contract/types";
import type { PartAtlas } from "./partAtlas";
import type { Pieces } from "./pieces";

export const FOUNTAIN_MS = 480;
/** 脚底离中心的距离。 */
const FEET = 35;
const HEIGHT = 74;

/** 升级水柱：高的那道在人身后，身前只有脚边一圈矮浪，不挡脸和判定点。人跑它也跟着跑。 */
export class Fountain {
  readonly back = new Container();
  readonly front = new Container();
  private readonly pool: Sprite;
  private readonly column: Sprite;
  private readonly crest: Sprite;
  private readonly lip: Sprite;
  private age = FOUNTAIN_MS;
  private runId = -1;

  constructor(
    surge: PartAtlas,
    private bubbles: Pieces,
  ) {
    this.pool = surge.sprite("pool");
    this.column = surge.sprite("column");
    this.crest = surge.sprite("crest");
    this.lip = surge.sprite("crest");
    this.back.addChild(this.pool, this.column, this.crest);
    this.front.addChild(this.lip);
    this.back.visible = this.front.visible = false;
  }

  get playing() {
    return this.age < FOUNTAIN_MS;
  }

  update({ state, events, deltaMs }: DeepReadonly<RenderFrame>, x: number, y: number) {
    let start = events.length - 1;
    while (start >= 0 && events[start]!.type !== "run_started") start--;
    if (state.runId !== this.runId || start >= 0) {
      this.age = FOUNTAIN_MS;
      this.runId = state.runId;
    }
    this.age += state.phase === "paused" ? 0 : Math.min(50, Math.max(0, deltaMs));
    // 一次吃到好几级只喷一次，正在喷时不从头再来。
    if (this.age > 260 && events.some((e, i) => i > start && e.type === "level_gained")) this.burst();
    this.back.visible = this.front.visible = this.playing;
    if (!this.playing) return;
    this.back.position.set(x, y + FEET);
    this.front.position.set(x, y + FEET);
    const q = this.age / FOUNTAIN_MS;
    // 冲上去、停一下、再落回去，全程不靠变透明。
    const up = 1 - (1 - Math.min(1, q / 0.3)) ** 3,
      down = Math.max(0, (q - 0.52) / 0.48);
    const h = Math.max(0.02, up * (1 - down * down));
    const wave = Math.sin(this.age * 0.045);
    const width = 1.45 * (0.55 + 0.45 * up) * (1 - 0.35 * down);
    this.pool.scale.set(0.25 * 1.2 * (0.4 + 0.6 * up) * (1 + 0.12 * down), 0.25 * 1.05 * (0.4 + 0.6 * up) * (1 - 0.8 * down * down));
    this.column.scale.set(0.25 * width * (1 + 0.03 * wave), (0.25 * HEIGHT * h) / 50);
    this.column.y = 2;
    this.crest.position.set(0, 4 - HEIGHT * h);
    this.crest.scale.set(0.25 * width * 0.92 * (1 - 0.05 * wave), 0.25 * (0.55 + 0.6 * h) * (1 - 0.7 * down));
    this.lip.position.set(0, 4);
    this.lip.scale.set(0.25 * (0.7 + 0.35 * up + 0.12 * down), 0.25 * 0.62 * up * (1 - down * down) * (1 + 0.1 * wave));
  }

  private burst() {
    this.age = 0;
    for (let i = 0; i < 8; i++) {
      const side = i % 2 ? 1 : -1,
        n = i >> 1;
      this.bubbles.add("bubble", {
        x: side * (33 + n * 6), y: FEET - 6 - n * 7, vx: side * (24 + n * 12), vy: -150 - n * 55, drag: 3.5,
        from: 1.25 - n * 0.17, to: 0.45, delay: 30 + n * 35, life: 330 - n * 15, fade: 0.7, pinned: true,
      });
    }
  }
}
