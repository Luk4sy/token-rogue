import { AlphaFilter, Container, type Sprite } from "pixi.js";
import type { DeepReadonly, EntityId, ProjectileKind, ProjectileState, RenderFrame, ShotRef, Tier } from "../contract/types";
import { bodyEdge, Launch } from "./launch";
import type { PartAtlas } from "./partAtlas";
import { shotKey } from "./volley";
import { Trim } from "./trim";
import { CROWDED_PLAYER_SHOT_ALPHA, CROWDED_PROJECTILE_THRESHOLD } from "./visualModel";

type Flying = DeepReadonly<ProjectileState>;

/** 一颗友方弹丸的画面。原点是真实圆心，内部按橙阶大小画，再用真实半径缩放。 */
export abstract class Shot {
  readonly view = new Container();
  /** 朝飞行方向，不跟身体打转。 */
  protected readonly flow = new Container();
  protected readonly trim: Trim;
  abstract readonly kind: ProjectileKind;
  /** 图按这个半径画。 */
  protected abstract readonly drawn: number;
  protected abstract readonly tail: number;
  id: EntityId = -1;
  ref?: ShotRef;
  heading = 0;
  clock = 0;
  x = 0;
  y = 0;
  radius = 0;
  protected seed = 0;
  protected flown = 0;
  protected readonly launch = new Launch();

  constructor(atlas: PartAtlas) {
    this.trim = new Trim(atlas);
  }

  protected abstract readonly rims: readonly Sprite[];

  begin(shot: Flying, x: number, y: number, bodyX: number, bodyY: number) {
    this.id = shot.id;
    this.ref = shot.shot;
    this.seed = (shot.id * 0.61803399) % 1;
    this.clock = this.flown = 0;
    this.x = x;
    this.y = y;
    this.heading = Math.atan2(shot.vy, shot.vx);
    this.trim.wear((shot.tier ?? 1) as Tier, this.rims);
    const [ahead, edge] = this.clearance(x, y, bodyX, bodyY);
    this.launch.begin(shot.shot || shot.returning ? Infinity : ahead, edge);
  }

  /** 真实位置沿飞行方向离身体中心多远，以及身体边缘在哪。 */
  protected clearance(x: number, y: number, bodyX: number, bodyY: number): readonly [ahead: number, edge: number] {
    const cos = Math.cos(this.heading),
      sin = Math.sin(this.heading);
    return [(x - bodyX) * cos + (y - bodyY) * sin, bodyEdge(this.heading) + 0.4 * this.drawn];
  }

  update(shot: Flying, x: number, y: number, bodyX: number, bodyY: number, dt: number) {
    const travel = Math.hypot(x - this.x, y - this.y);
    this.x = x;
    this.y = y;
    this.clock += dt;
    this.flown += travel;
    this.heading = Math.atan2(shot.vy, shot.vx);
    this.radius = shot.radius;
    const [ahead, edge] = this.clearance(x, y, bodyX, bodyY);
    const push = shot.returning ? 0 : this.launch.offset(ahead, edge, travel, dt);
    const cos = Math.cos(this.heading);
    this.view.position.set(x + cos * push, y + Math.sin(this.heading) * push);
    const out = Math.min(1, this.launch.out);
    this.view.scale.set((shot.radius / this.drawn) * (0.35 + 0.65 * out * (2 - out)));
    this.flow.rotation = this.heading;
    // 往左飞时上下翻过来，肚子仍朝下。
    this.flow.scale.y = cos < 0 ? -1 : 1;
    this.trim.draw(this.clock, this.seed, this.tail, this.drawn, this.flown);
    this.pose(shot, dt);
  }

  protected abstract pose(shot: Flying, dt: number): void;
}

/** 小鲸鱼：尾鳍拍水，身体跟着反向扭，胸鳍慢半拍划。 */
export class Dart extends Shot {
  readonly kind = "whale";
  protected readonly drawn = 14;
  protected readonly tail = 16;
  protected readonly rims: Sprite[];
  private readonly body = new Container();
  /** 尾、身、鳍，各带一片剪影。 */
  private readonly pairs: [Sprite, Sprite][];

  constructor(atlas: PartAtlas) {
    super(atlas);
    const pose = atlas.pose("whale_gun");
    this.rims = pose.map(({ part }) => atlas.sprite(part + "_rim"));
    const inks = pose.map(({ part }) => atlas.sprite(part));
    // 剪影全部垫在最下面，关节处才不露边。
    this.body.addChild(...this.rims, ...inks);
    this.pairs = this.rims.map((rim, i) => [rim, inks[i]!]);
    pose.forEach(({ x, y }, i) => this.pairs[i]!.forEach((s) => s.position.set(x, y)));
    this.flow.addChild(this.trim.behind, this.body, this.trim.front);
    this.view.addChild(this.flow);
  }

  protected pose(shot: Flying) {
    // 蓝双弹的真实间距只有 12px，只收窄鱼身，不错开弹心。
    this.body.scale.y = shot.shot && shot.tier === 2 ? 0.51 : 1;
    const beat = this.clock * 0.027 + this.seed * 6.28;
    const turns = [0.5 * Math.sin(beat), 0, 0.45 * Math.sin(beat - 1.3) + 0.12];
    this.body.rotation = -0.1 * Math.sin(beat - 0.5);
    this.body.y = 0.9 * Math.sin(beat - 0.9);
    this.pairs.forEach((pair, i) => pair.forEach((s) => (s.rotation = turns[i]!)));
  }
}

/** 往回飞时身体外多一圈亮边。 */
const GLOW = 0xb8fbff;
/** 每秒转的弧度，回程更急。 */
const SPIN_OUT = 11;
const SPIN_BACK = 19;

/** 回旋大肥鱼：整只打转。去程拖一道水弧，回程换成亮边和虚线水弧。 */
export class Ball extends Shot {
  readonly kind = "boomerang";
  protected readonly drawn = 30;
  protected readonly tail = 40;
  protected readonly rims: Sprite[];
  private readonly glows: Sprite[];
  private readonly body = new Container();
  private readonly tails: Sprite[];
  private readonly tailRest: number;
  private readonly over = new Container();
  /** 去程水弧留在原来的方向上收掉，不跟着掉头。 */
  private readonly arc: Sprite;
  private readonly dashes: Sprite;
  private readonly vortex: Sprite;
  private readonly wash = new Container();
  private speed = SPIN_OUT;
  private angle = 0;
  private side = 1;
  private back = 0;
  private away = 0;

  constructor(atlas: PartAtlas) {
    super(atlas);
    const pose = atlas.pose("boom_whale");
    const layer = (suffix: string) =>
      pose.map(({ part, x, y }) => {
        const s = atlas.sprite(part + suffix);
        s.position.set(x, y);
        return s;
      });
    this.glows = layer("_rim");
    for (const s of this.glows) {
      s.tint = GLOW;
      s.scale.set(0.25 * (1 + 14 / Math.max(s.texture.width, s.texture.height)));
    }
    this.rims = layer("_rim");
    const inks = layer("");
    this.tails = [this.glows[0]!, this.rims[0]!, inks[0]!];
    this.tailRest = pose[0]!.angle;
    this.arc = atlas.sprite("arc");
    this.dashes = atlas.sprite("dashes");
    this.vortex = atlas.sprite("vortex");
    this.wash.addChild(this.arc);
    this.flow.addChild(this.trim.behind, this.dashes);
    this.body.addChild(...this.glows, ...this.rims, ...inks);
    this.over.addChild(this.trim.front);
    this.view.addChild(this.wash, this.flow, this.vortex, this.body, this.over);
  }

  begin(...args: Parameters<Shot["begin"]>) {
    super.begin(...args);
    this.side = Math.cos(this.heading) < 0 ? -1 : 1;
    this.away = this.heading;
    this.angle = 0;
    this.back = args[0].returning ? 1 : 0;
    this.speed = this.back ? SPIN_BACK : SPIN_OUT;
  }

  protected pose(shot: Flying, dt: number) {
    const t = dt / 1000,
      goal = shot.returning ? SPIN_BACK : SPIN_OUT,
      ease = Math.exp(-9 * t);
    this.angle += goal * t + ((this.speed - goal) * (1 - ease)) / 9;
    this.speed = goal + (this.speed - goal) * ease;
    if (shot.returning) {
      // 掉头时水尾重新长出来。
      if (!this.back) this.flown = 0;
      this.back = Math.min(1, this.back + dt / 130);
    } else this.away = this.heading;
    const back = this.back * (2 - this.back);
    this.body.rotation = this.angle * this.side;
    this.body.alpha = shot.returning ? 0.66 : 1;
    this.body.scale.x = this.side;
    for (const s of this.tails) s.rotation = this.tailRest + 0.3 * Math.sin(this.clock * 0.024 + this.seed * 6);
    for (const s of this.glows) s.visible = back > 0.3;
    this.over.rotation = this.flow.rotation;
    this.over.scale.y = this.flow.scale.y;

    const sway = 0.14 * Math.sin(this.clock * 0.016 + this.seed * 6);
    const grown = Math.min(1, this.clock / 150);
    this.wash.rotation = this.away;
    this.wash.visible = back < 1;
    this.arc.position.set(-27, 0);
    this.arc.rotation = sway - 0.12;
    this.arc.scale.set(0.25 * 1.18 * grown * (1 - back), 0.25 * 1.4 * grown * (1 - 0.6 * back));
    this.dashes.visible = back > 0;
    this.dashes.position.set(-27, 0);
    this.dashes.rotation = -sway * 1.6;
    this.dashes.scale.set(0.25 * 1.18 * back, 0.25 * 1.4 * back);
    this.vortex.visible = back > 0 && this.trim.look.stars > 0;
    this.vortex.rotation = -this.angle * 0.55 * this.side;
    this.vortex.scale.set(0.25 * 1.55 * back * (1 + 0.05 * Math.sin(this.clock * 0.02)));
  }
}

type Maker = (atlas: PartAtlas) => Shot;
/** 变淡和恢复走完全程的时间，子弹数在界线上下跳时不闪。 */
const FADE_MS = 120;

/** 场上的友方弹丸：按编号认领，离场归还复用。 */
export class Shots {
  readonly view = new Container();
  readonly live = new Map<EntityId, Shot>();
  /** 本帧刚消失的，命中事件要用它们的方向。 */
  readonly gone: Shot[] = [];
  private readonly directions = new Map<string, number>();
  private readonly spare = new Map<ProjectileKind, Shot[]>();
  /** 弹丸先整只合成再变淡，叠在一起的零件和描边不会透出来。 */
  private readonly fade = new AlphaFilter({ alpha: 1, resolution: "inherit", antialias: "inherit" });
  private runId = -1;

  constructor(
    private readonly atlas: PartAtlas,
    private readonly makers: Partial<Record<ProjectileKind, Maker>>,
  ) {
    this.fade.enabled = false;
    this.view.filters = [this.fade];
  }

  get opacity() {
    return this.fade.alpha;
  }

  /** 同屏子弹多时让出画面给敌弹。不拥挤时关掉滤镜，不多花一遍绘制。 */
  private thin(crowded: boolean, dt: number) {
    const step = ((1 - CROWDED_PLAYER_SHOT_ALPHA) * dt) / FADE_MS;
    this.fade.alpha = crowded
      ? Math.max(CROWDED_PLAYER_SHOT_ALPHA, this.fade.alpha - step)
      : Math.min(1, this.fade.alpha + step);
    this.fade.enabled = this.fade.alpha < 1;
  }

  destroy() {
    this.fade.destroy();
  }

  handles(kind: ProjectileKind) {
    return kind in this.makers;
  }

  /** 已建对象数，用来核对反复重开时不增长。 */
  get size() {
    return this.live.size + this.gone.length + [...this.spare.values()].reduce((n, list) => n + list.length, 0);
  }

  private release(shot: Shot) {
    shot.view.visible = false;
    const list = this.spare.get(shot.kind);
    if (list) list.push(shot);
    else this.spare.set(shot.kind, [shot]);
  }

  update({ state, events, alpha, deltaMs }: RenderFrame, bodyX: number, bodyY: number) {
    this.directions.clear();
    // 贴脸同帧命中时，弹丸可能从未进入任何一帧快照。
    for (const e of events) {
      if (e.type === "run_started" || e.type === "wave_started") this.directions.clear();
      if ((e.type !== "weapon_fired" && e.type !== "turret_fired") || !e.volley) continue;
      const { slot, volleyId, shots } = e.volley;
      for (const s of shots) if (s.kind === "projectile")
        this.directions.set(shotKey({ slot, volleyId, shotIndex: s.shotIndex }), Math.atan2(s.vy, s.vx));
    }
    for (const shot of this.gone.splice(0)) this.release(shot);
    if (state.runId !== this.runId || events.some((e) => e.type === "run_started" || e.type === "wave_started")) {
      for (const shot of this.live.values()) this.release(shot);
      this.live.clear();
      this.fade.alpha = 1;
      this.runId = state.runId;
    }
    const dt = state.phase === "paused" ? 0 : Math.min(50, Math.max(0, deltaMs));
    this.thin(state.projectiles.length > CROWDED_PROJECTILE_THRESHOLD, dt);
    const present = new Set<EntityId>();
    for (const p of state.projectiles) {
      const make = this.makers[p.kind];
      if (!make || p.faction !== "player") continue;
      present.add(p.id);
      const x = p.prevX + (p.x - p.prevX) * alpha,
        y = p.prevY + (p.y - p.prevY) * alpha;
      let shot = this.live.get(p.id);
      if (!shot) {
        shot = this.spare.get(p.kind)?.pop();
        if (!shot) this.view.addChild((shot = make(this.atlas)).view);
        shot.view.visible = true;
        shot.begin(p, x, y, bodyX, bodyY);
        this.live.set(p.id, shot);
      }
      shot.update(p, x, y, bodyX, bodyY, dt);
    }
    for (const [id, shot] of this.live) {
      if (shot.ref) this.directions.set(shotKey(shot.ref), shot.heading);
      if (present.has(id)) continue;
      this.live.delete(id);
      shot.view.visible = false;
      this.gone.push(shot);
    }
  }

  impact(kind: ProjectileKind, x: number, y: number, ref?: ShotRef) {
    return ref ? this.directions.get(shotKey(ref)) : this.striker(kind, x, y)?.heading;
  }

  /** 打中 (x, y) 的那颗弹丸，找不到返回 undefined。 */
  striker(kind: ProjectileKind, x: number, y: number) {
    let best: Shot | undefined,
      near = 90;
    for (const shot of [...this.gone, ...this.live.values()]) {
      const d = shot.kind === kind ? Math.hypot(shot.x - x, shot.y - y) : Infinity;
      if (d < near) [near, best] = [d, shot];
    }
    return best;
  }
}
