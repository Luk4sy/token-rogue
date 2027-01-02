import { Container, Graphics, type Sprite } from "pixi.js";
import type { DeepReadonly, EntityId, RenderFrame, TurretState, WeaponVolley } from "../contract/types";
import type { PartAtlas } from "./partAtlas";
import type { Pieces } from "./pieces";
import { Spring } from "./spring";
import { TIER_COLORS, TURRET_BLINK_TICKS } from "./visualModel";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** 超出这个距离就不再盯着，和射程差不多。 */
const WATCH = 330;
const barrels = [[0], [-4, 4], [-5, 5], [0, -5, 5]] as const;
export const barrelOffsets = (tier: TurretState["tier"]) => barrels[tier - 1]!;

/** 一座气泡炮台：从水里弹出来，炮管跟着目标转，橙阶戴小皇冠。 */
export class Pod {
  readonly view = new Container();
  /** 以底边为准压扁拉长。 */
  private readonly body = new Container();
  private readonly links = new Graphics();
  private readonly rim: Sprite;
  private readonly base: Sprite;
  readonly barrels: { tube: Sprite; rim: Sprite; flash: Sprite; angle: number; left: number; ox: number; oy: number }[];
  private offsets: readonly number[] = [0];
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
    this.rim = surge.sprite("base_rim");
    this.base = surge.sprite("base");
    this.barrels = Array.from({ length: 3 }, () => ({
      rim: surge.sprite("barrel_rim"),
      tube: surge.sprite("barrel"),
      flash: surge.sprite("flash"),
      angle: 0,
      left: 0,
      ox: 0,
      oy: 0,
    }));
    this.crown = surge.sprite("crown");
    this.mount = surge.joint("base", "barrel");
    this.crest = surge.joint("base", "crown");
    this.body.addChild(this.rim, this.base);
    for (const b of this.barrels) this.body.addChild(b.rim, b.tube);
    this.body.addChild(this.crown, ...this.barrels.map((b) => b.flash));
    this.view.addChild(this.body, this.links);
  }

  begin(t: DeepReadonly<TurretState>, target: number | null) {
    this.id = t.id;
    this.clock = t.id * 370;
    this.lock = 0;
    this.aim = target ?? Math.atan2(t.aimY, t.aimX);
    this.pop.value = this.pop.speed = this.recoil.value = this.recoil.speed = 0;
    this.hop.value = this.hop.speed = 0;
    this.hop.kick(1.6);
    this.offsets = barrelOffsets(t.tier);
    this.rim.tint = TIER_COLORS[t.tier - 1]!;
    this.barrels.forEach((b, i) => {
      b.angle = this.aim;
      b.left = 0;
      b.rim.tint = this.rim.tint;
      b.tube.visible = b.rim.visible = i < this.offsets.length;
      b.flash.visible = false;
    });
    this.crown.visible = t.tier === 4;
  }

  /** 真实开火方向由引擎给出，立刻转过去并锁一小会儿。 */
  fire(t: DeepReadonly<TurretState>, volley?: DeepReadonly<WeaponVolley>) {
    this.aim = Math.atan2(t.aimY, t.aimX);
    for (const s of volley?.shots ?? []) {
      if (s.kind !== "projectile") continue;
      let i = s.shotIndex;
      if (t.tier === 2) {
        // 左右偏移以主轴法向为准；贴墙缩到零时快照记录的是下一管。
        const offset = (s.y - t.y) * t.aimX - (s.x - t.x) * t.aimY;
        i = offset === 0 ? (t.barrelIndex === 0 ? 1 : 0) : Number(offset > 0);
      }
      const b = this.barrels[i];
      if (!b) continue;
      b.angle = Math.atan2(s.vy, s.vx);
      b.ox = s.x - t.x;
      b.oy = s.y - t.y;
      b.left = 115;
    }
    if (volley) this.pop.value = Math.max(0.85, this.pop.value);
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
    this.links.clear();
    for (let i = 0; i < this.offsets.length; i++) {
      const offset = this.offsets[i]!;
      const b = this.barrels[i]!;
      b.left = Math.max(0, b.left - dt);
      const angle = b.left > 0 ? b.angle : this.aim;
      const push = b.left || t.tier === 1 ? kick * 4 : 0;
      const dx = Math.cos(angle),
        dy = Math.sin(angle);
      const bx = this.mount.x - sin * offset - dx * push;
      const by = this.mount.y + cos * offset - dy * push;
      for (const s of [b.rim, b.tube]) {
        s.position.set(bx, by);
        s.rotation = angle;
        s.scale.set(0.25 * (1 - 0.14 * kick), (dx < 0 ? -1 : 1) * (t.tier === 1 ? 0.25 : 0.115));
      }
      b.flash.visible = b.left > 0;
      b.flash.position.set(bx + dx * 19, by + dy * 19);
      if (b.flash.visible) {
        const mx = b.flash.x * this.body.scale.x;
        const my = this.body.y + (b.flash.y - this.body.pivot.y) * this.body.scale.y;
        this.links
          .moveTo(b.ox, b.oy)
          .lineTo(mx, my)
          .stroke({ color: 0xeafaff, width: 1.6, alpha: b.left / 160 });
      }
      b.flash.scale.set((0.26 * b.left) / 115);
      b.flash.tint = t.tier === 4 ? 0xffce69 : 0xe4fbff;
    }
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
    let start = events.length - 1;
    while (start >= 0 && events[start]!.type !== "run_started" && events[start]!.type !== "wave_started") start--;
    if (state.runId !== this.runId || start >= 0) {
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
      const target = state.weaponMounts || t.barrelIndex != null ? Math.atan2(t.aimY, t.aimX) : this.nearest(state, x, y);
      let pod = this.live.get(t.id);
      if (!pod) {
        pod = this.spare.pop();
        if (!pod) this.view.addChild((pod = new Pod(this.surge, this.whales)).view);
        pod.view.visible = true;
        pod.begin(t, target);
        this.live.set(t.id, pod);
        this.land(x, y, 1);
      }
      for (let i = start + 1; i < events.length; i++) {
        const e = events[i]!;
        if (
          e.type === "turret_fired" &&
          e.turretId === t.id &&
          (!e.volley || (e.volley.slot === t.slot && (e.volley.turretId ?? t.id) === t.id))
        )
          pod.fire(t, e.volley);
      }
      pod.update(t, x, y, target, dt, alpha);
    }
    for (const [id, pod] of this.live) {
      if (present.has(id)) continue;
      this.live.delete(id);
      this.release(pod);
      this.land(pod.x, pod.y, 0.75);
      for (let i = 0; i < 4; i++)
        this.bubbles.add("bubble", {
          x: pod.x + (i - 1.5) * 8,
          y: pod.y,
          vx: (i - 1.5) * 34,
          vy: -90 - (i % 2) * 40,
          drag: 4,
          from: 1.3 - (i % 2) * 0.4,
          to: 0.5,
          life: 340,
          fade: 0.7,
        });
    }
  }

  private land(x: number, y: number, size: number) {
    this.splashes.add("landing", { x, y: y + 12, from: 0.45 * size, to: 1.15 * size, life: 380, fade: 0.45 });
  }

  /** 只为旧快照保留的待机转头。 */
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
