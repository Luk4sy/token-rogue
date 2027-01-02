import { ARENA_HEIGHT, ARENA_WIDTH, CAMERA, VIEW_HEIGHT, VIEW_WIDTH, type RenderFrame } from "../contract/types";

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** 一个方向上镜头中心能停的位置，再往外就看到地图外面了。 */
const stop = (at: number, view: number, map: number) => Math.max(view / 2, Math.min(map - view / 2, at));

/** 跟着主角走的镜头，x、y 是画面中心的地图坐标，不含震屏。 */
export class Camera {
  x = ARENA_WIDTH / 2;
  y = ARENA_HEIGHT / 2;
  private runId = -1;

  /** 画面左上角的地图坐标。 */
  get left() {
    return this.x - VIEW_WIDTH / 2;
  }
  get top() {
    return this.y - VIEW_HEIGHT / 2;
  }

  /** 直接对准，停在地图边。 */
  aim(hero: Point) {
    this.x = stop(hero.x, VIEW_WIDTH, ARENA_WIDTH);
    this.y = stop(hero.y, VIEW_HEIGHT, ARENA_HEIGHT);
  }

  /** hero 是插值后的主角位置。 */
  update(
    { state, events, deltaMs }: Pick<RenderFrame, "events" | "deltaMs"> & {
      state: Pick<RenderFrame["state"], "phase" | "runId"> & { player: Point };
    },
    hero: Point,
  ) {
    if (state.runId !== this.runId || events.some((e) => e.type === "run_started" || e.type === "wave_started")) {
      this.runId = state.runId;
      this.aim(hero);
    } else if (state.phase !== "paused") {
      this.follow(hero, deltaMs);
      this.hold(state.player);
    }
  }

  /**
   * 画出来的主角在两步之间，冲刺时比真实位置最多落后一步。
   * 视野框按真实位置算，镜头也按真实位置再限一次，框才始终在画面里。
   */
  private hold({ x, y }: Point) {
    const near = (at: number, to: number) => Math.max(to - CAMERA.maxOffset, Math.min(to + CAMERA.maxOffset, at));
    this.aim({ x: near(this.x, x), y: near(this.y, y) });
  }

  /** 离主角的距离分两段：不动区以内留着，超出的按时间常数收掉。只由经过的时间决定，和刷新率无关。 */
  private follow(hero: Point, ms: number) {
    // 主角站的地方镜头去不了时，停到边上就算到位，剩下的距离不参与追赶。
    // 也不能拿停边后的位置去比不动区，那样镜头会停在离边 24px 处，视野框里的怪就出屏幕了。
    const dx = this.x === stop(hero.x, VIEW_WIDTH, ARENA_WIDTH) ? 0 : hero.x - this.x;
    const dy = this.y === stop(hero.y, VIEW_HEIGHT, ARENA_HEIGHT) ? 0 : hero.y - this.y;
    const far = Math.hypot(dx, dy);
    if (ms <= 0 || far <= CAMERA.deadZone) return;
    const excess = (far - CAMERA.deadZone) * Math.exp(-ms / (CAMERA.followSec * 1000));
    const step = (far - Math.min(CAMERA.maxOffset, CAMERA.deadZone + excess)) / far;
    this.aim({ x: this.x + dx * step, y: this.y + dy * step });
  }

  /** (x, y) 四周 reach 以内有没有一部分在画面里。reach 要算上震屏。 */
  sees(x: number, y: number, reach: number, vertical = reach) {
    return Math.abs(x - this.x) <= VIEW_WIDTH / 2 + reach && Math.abs(y - this.y) <= VIEW_HEIGHT / 2 + vertical;
  }
}
