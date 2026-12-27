import { Container, type Sprite } from "pixi.js";
import type { DeepReadonly, EntityId, RenderFrame, TurretState } from "../contract/types";
import type { PartAtlas } from "./partAtlas";
import type { Pieces } from "./pieces";
import { Spring } from "./spring";
import { TURRET_BLINK_TICKS } from "./visualModel";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** 超出这个距离就不再盯着，和射程差不多。 */
const WATCH = 330;

/** 一座气泡炮台：从水里弹出来，炮管跟着目标转，红阶戴小皇冠。 */
export class Pod {
  readonly view = new Container();
  /** 以底边为准压扁拉长。 */
  private readonly body = new Container();
  private readonly rims: [Sprite, Sprite];
  private readonly base: Sprite;
  private readonly barrel: Sprite;
  private readonly crown: Sprite;
  private readonly mount: { x: number; y: number };
  private readonly crest: { x: number; y: number };
  private readonly pop = new Spring(24, 0.42);
  private readonly recoil = new Spring(34, 0.4);
  private readonly hop = new Spring(17, 0.3);
  id: EntityId = -1;
  aim = 0;
  x = 0;
  y = 0;
  private clock = 0;
  private lock = 0;

  constructor(
    private surge: PartAtlas,
    private whales: PartAtlas,
  ) {
    this.rims = [surge.sprite("base_rim"), surge.sprite("barrel_rim")];
    this.base = surge.sprite("base");
    this.barrel = surge.sprite("barrel");
    this.crown = surge.sprite("crown");
    this.mount = surge.joint("base", "barrel");
    this.crest = surge.joint("base", "crown");
    this.body.addChild(...this.rims, this.base, this.barrel, this.crown);
    this.view.addChild(this.body);
  }

  begin(t: DeepReadonly<TurretState>, target: number | null) {
    this.id = t.id;
    this.clock = t.id * 370;
    this.lock = 0;
    this.aim = target ?? Math.atan2(t.aimY, t.aimX);
    this.pop.value = this.pop.speed = this.recoil.value = this.recoil.speed = 0;
    this.hop.value = this.hop.speed = 0;
    this.hop.kick(1.6);
    const { tint } = this.whales.data.tiers![t.tier - 1]!;
    for (const rim of this.rims) rim.tint = tint;
    this.crown.visible = t.tier === 4;
  }

  /** 真实开火方向由引擎给出，立刻转过去并锁一小会儿。 */
  fire(aimX: number, aimY: number) {
    this.aim = Math.atan2(aimY, aimX);
    this.lock = 110;
    this.recoil.kick(1);
    this.hop.kick(0.45);
  }

  update(t: DeepReadonly<TurretState>, x: number, y: number, target: number | null, dt: number, alpha: number) {
    this.x = x;
    this.y = y;
    this.clock += dt;
    this.lock = Math.max(0, this.lock - dt);
    if (!this.lock && target !== null) this.aim += wrap(target - this.aim) * (1 - Math.exp((-15 * dt) / 1000));
    this.pop.follow(1, dt);
    this.recoil.follow(0, dt);
    this.hop.follow(0, dt);
    const { value: kick } = this.recoil;
    const grown = Math.max(0.05, this.pop.value);
    const breath = 0.025 * Math.sin(this.clock * 0.0052);
    this.view.position.set(x, y);
    this.body.pivot.y = this.body.y = 14;
    this.body.scale.set(grown * (1 - breath + 0.07 * kick), grown * (1 + breath - 0.09 * kick));
    const cos = Math.cos(this.aim),
      sin = Math.sin(this.aim),
      side = cos < 0 ? -1 : 1;
    this.barrel.position.set(this.mount.x - cos * 4 * kick, this.mount.y - sin * 4 * kick);
    this.barrel.rotation = this.aim;
    // 朝左时上下翻过来，炮管高光仍在上面。
    this.barrel.scale.set(0.25 * (1 - 0.14 * kick), 0.25 * side * (1 + 0.14 * kick));
    this.rims[1].position.copyFrom(this.barrel.position);
    this.rims[1].rotation = this.aim;
    this.rims[1].scale.copyFrom(this.barrel.scale);
    this.crown.position.set(this.crest.x + 1.5 * side, this.crest.y - 5 * Math.max(0, this.hop.value));
    this.crown.rotation = -0.157 * side + 0.12 * this.hop.value + 0.04 * Math.sin(this.clock * 0.0052 - 1);
    // 快消失时忽明忽暗，不用透明，免得零件透出来。
    let dark = 0;
    if (t.ticksLeft <= TURRET_BLINK_TICKS) {
      const left = t.ticksLeft + 1 - alpha;
      dark = 0.5 - 0.5 * Math.cos((left * Math.PI * 2) / (left <= 30 ? 8 : 15));
    }
    const lit = Math.round(255 - 150 * dark);
    this.body.tint = (Math.round(255 - 185 * dark) << 16) | (lit << 8) | Math.min(255, lit + 30);
  }
}

/** 场上的分身炮台：按编号认领，离场归还复用。 */
export class Pods {
  readonly view = new Container();
  readonly live = new Map<EntityId, Pod>();
  private readonly spare: Pod[] = [];
  private runId = -1;

  constructor(
    private surge: PartAtlas,
    private whales: PartAtlas,
    /** 落地水花，画在怪下面。 */
    private splashes: Pieces,
    private bubbles: Pieces,
  ) {}

  get size() {
    return this.live.size + this.spare.length;
  }

  private release(pod: Pod) {
    pod.view.visible = false;
    this.spare.push(pod);
  }

  update({ state, events, alpha, deltaMs }: DeepReadonly<RenderFrame>) {
    if (state.runId !== this.runId || events.some((e) => e.type === "run_started")) {
      for (const pod of this.live.values()) this.release(pod);
      this.live.clear();
      this.runId = state.runId;
    }
    const dt = state.phase === "paused" ? 0 : Math.min(50, Math.max(0, deltaMs));
    const present = new Set<EntityId>();
    for (const t of state.turrets) {
      present.add(t.id);
      const x = t.prevX + (t.x - t.prevX) * alpha,
        y = t.prevY + (t.y - t.prevY) * alpha;
      const target = this.nearest(state, x, y);
      let pod = this.live.get(t.id);
      if (!pod) {
        pod = this.spare.pop();
        if (!pod) this.view.addChild((pod = new Pod(this.surge, this.whales)).view);
        pod.view.visible = true;
        pod.begin(t, target);
        this.live.set(t.id, pod);
        this.land(x, y, 1);
      }
      if (events.some((e) => e.type === "turret_fired" && e.turretId === t.id)) pod.fire(t.aimX, t.aimY);
      pod.update(t, x, y, target, dt, alpha);
    }
    for (const [id, pod] of this.live) {
      if (present.has(id)) continue;
      this.live.delete(id);
      this.release(pod);
      this.land(pod.x, pod.y, 0.75);
      for (let i = 0; i < 4; i++)
        this.bubbles.add("bubble", {
          x: pod.x + (i - 1.5) * 8, y: pod.y, vx: (i - 1.5) * 34, vy: -90 - (i % 2) * 40, drag: 4, from: 1.3 - (i % 2) * 0.4, to: 0.5, life: 340, fade: 0.7,
        });
    }
  }

  private land(x: number, y: number, size: number) {
    this.splashes.add("landing", { x, y: y + 12, from: 0.45 * size, to: 1.15 * size, life: 380, fade: 0.45 });
  }

  /** 引擎也打最近的怪，提前转过去，开火那一刻才不突然甩头。 */
  private nearest(state: DeepReadonly<RenderFrame>["state"], x: number, y: number) {
    let best = WATCH,
      angle: number | null = null;
    for (const e of state.enemies) {
      const d = Math.hypot(e.x - x, e.y - y);
      if (d < best) [best, angle] = [d, Math.atan2(e.y - y, e.x - x)];
    }
    return angle;
  }
}
