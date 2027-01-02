import { TwinPhase } from "./twinPhase";
import { Container, Graphics, type Sprite } from "pixi.js";
import type { DeepReadonly, EnemyState, RenderFrame } from "../contract/types";
import { BossFx, WAKE_STEP } from "./bossFx";
import { approach } from "./grokRig";
import type { PartAtlas } from "./partAtlas";
import { Pieces } from "./pieces";
import { HERO, overlap } from "./queen";
import { SINK_AT, TWIN_DEATH_MS, TWIN_LEAVE_MS, TwinRig } from "./twinRig";
import { getTwinColor, PRE_FIRE_WINDUP_TICKS } from "./visualModel";

const RING_NEAR = 40;
/** 掌心从空心星换成实星的时刻，按开火倒计时算。 */
const FOCUS_TICKS = 160 / (1000 / 60);
/** 两只高低差过这么多才换前后，免得来回跳。 */
const SWAP_GAP = 8;
/** 两只的图至少错开这么远，完全重合时也看得出有两个人。 */
const APART = 26;
/** 先倒下的一只用这么大的击杀特效，后一只用整套。 */
export const FIRST_FALL = 0.6;

/** 一只双子连同它自己的判定圈、掌心星光。 */
class Seat {
  readonly rig: TwinRig;
  readonly phase = new TwinPhase();
  readonly ring = new Graphics();
  live: DeepReadonly<EnemyState> | null = null;
  lit = 0;
  action = "move";
  startX = 0;
  startY = 0;
  wakes = 0;
  constructor(
    atlas: PartAtlas,
    index: number,
    readonly glow: Sprite | null,
  ) {
    this.rig = new TwinRig(atlas, index);
    this.rig.view.addChild(this.phase.view);
    this.phase.reset();
    this.ring.visible = false;
    if (glow) glow.visible = false;
  }
}

/** 场上的黑心双子：按编号认人，管特效时机、判定圈、战败和撤走。 */
export class Twins {
  readonly view = new Container();
  /** 真实判定圈，和预警边界线同一层。 */
  readonly rings = new Container();
  /** 掌心星光，盖在身上。 */
  readonly glows = new Container();
  /** 星刃和发饰的碎片。 */
  readonly bits: Pieces;
  readonly fx: BossFx | null;
  /** 0 号金，1 号紫粉。 */
  readonly seats: readonly [Seat, Seat];
  private runId = -1;
  private fallen = 0;

  constructor(
    gemini: PartAtlas,
    /** 公用特效缺图时只少水花，人照画。 */
    private readonly fxArt: PartAtlas | null,
  ) {
    this.bits = new Pieces(gemini, 32);
    this.fx = fxArt && new BossFx(fxArt, 96);
    const seat = (index: number) => new Seat(gemini, index, fxArt?.sprite("gather") ?? null);
    this.seats = [seat(0), seat(1)];
    for (const { rig, ring, glow } of this.seats) {
      this.view.addChild(rig.view);
      this.rings.addChild(ring);
      if (glow) this.glows.addChild(glow);
    }
  }

  destroy() {
    for (const { rig } of this.seats) rig.destroy();
  }

  /** 头顶离圆心多高，伤害数字从这里冒出。 */
  get tops(): [number, number] {
    return [-this.seats[0].rig.box[1], -this.seats[1].rig.box[1]];
  }

  private clear() {
    this.fallen = 0;
    this.bits.reset();
    this.fx?.reset();
    for (const seat of this.seats) {
      seat.phase.reset();
      seat.live = null;
      seat.lit = 0;
      seat.action = "move";
      seat.rig.dying = seat.rig.leaving = -1;
      seat.rig.view.visible = seat.ring.visible = false;
      if (seat.glow) seat.glow.visible = false;
    }
  }

  update({ state, events, alpha, deltaMs }: DeepReadonly<RenderFrame>, playerX: number, playerY: number) {
    let start = events.length - 1;
    while (start >= 0 && events[start]!.type !== "run_started") start--;
    if (state.runId !== this.runId || start >= 0) {
      this.clear();
      this.runId = state.runId;
    }
    const dt = state.phase === "paused" ? 0 : Math.min(50, Math.max(0, deltaMs));
    this.fx?.update(dt);
    this.bits.update(dt);
    const news = events.slice(start + 1);
    this.seats.forEach((seat, index) => {
      const { rig } = seat;
      const e = state.enemies.find((v) => v.enemyId === "gemini_twin" && (v.bossIndex === 1 ? 1 : 0) === index);
      if (e) {
        const x = e.prevX + (e.x - e.prevX) * alpha,
          y = e.prevY + (e.y - e.prevY) * alpha;
        if (seat.live?.id !== e.id) {
          const fresh = news.some((v) => v.type === "enemy_spawned" && v.id === e.id);
          seat.phase.reset();
          rig.begin(e.id, x, y, e.hp <= e.maxHp / 2, fresh);
          seat.action = "move";
          if (fresh) this.fx?.land(x, y, 0.85);
        }
        seat.live = e;
        if (news.some((v) => v.type === "enemy_hit" && v.id === e.id)) rig.hit();
        const fired = news.some((v) => v.type === "enemy_fired" && v.id === e.id);
        if (fired) rig.fire();
        const crossed = rig.update(e, x, y, dt, playerX);
        seat.phase.update(e, dt, news.some(v => v.type === "boss_phase_changed" &&
          v.enemyId === e.enemyId && v.from !== v.to && v.to === e.bossPhase));
        if (e.bossPhase === "god" && e.action === "move" && (fired || rig.windup > 0)) {
          const paired = state.enemies.some(other => other.enemyId === "gemini_twin" && other.id !== e.id);
          seat.phase.volley(e, paired, Math.atan2(playerY-y,playerX-x), fired);
        }
        if (fired) this.fx?.flare(rig.palm.x, rig.palm.y, Math.atan2(playerY - y, playerX - x));
        this.trail(seat, e, x, y);
        if (crossed) this.shatter(rig);
      } else if (seat.live) {
        seat.phase.reset();
        if (news.some((v) => v.type === "enemy_killed" && v.id === seat.live!.id)) {
          rig.die();
          const size = this.fallen++ ? 1 : FIRST_FALL;
          this.fx?.burst(rig.x, rig.y, size);
          this.fx?.sink(rig.x, rig.y, SINK_AT - 40, TWIN_DEATH_MS - SINK_AT + 160);
          this.debris(rig, size);
        } else rig.leaving = 0;
        seat.live = null;
      } else if (rig.dying >= 0 || rig.leaving >= 0) rig.linger(dt);
      rig.view.visible = !!seat.live || (rig.dying >= 0 && rig.dying < TWIN_DEATH_MS) || (rig.leaving >= 0 && rig.leaving < TWIN_LEAVE_MS);
      this.palmGlow(seat);
      this.judge(seat, dt, playerX, playerY, state.player.radius);
    });

    this.part(dt);

    // 站得低的画在前面。换位途中不变，擦身而过时不会闪。
    const [a, b] = this.seats;
    const crossing = a.live?.action === "dash" || b.live?.action === "dash";
    const drop = b.rig.y - a.rig.y;
    if (!crossing && Math.abs(drop) > SWAP_GAP) this.view.setChildIndex((drop > 0 ? b : a).rig.view, 1);
  }

  /** 站到同一处时把两张图往两边挪一点。换位途中不挪，身体要对准长条。 */
  private part(dt: number) {
    const [a, b] = this.seats;
    const still = !!a.live && !!b.live && a.live.action !== "dash" && b.live.action !== "dash";
    const dx = b.rig.x - a.rig.x,
      dy = b.rig.y - a.rig.y;
    const shift = still ? Math.max(0, APART - Math.hypot(dx, dy)) / 2 : 0;
    const side = dx < 0 ? -1 : 1;
    if (!still) a.rig.nudge = b.rig.nudge = 0;
    else if (dt) {
      a.rig.nudge = approach(a.rig.nudge, -side * shift, dt, 90);
      b.rig.nudge = approach(b.rig.nudge, side * shift, dt, 90);
    }
  }

  /** 换位途中贴地的水痕，各用自己的颜色。位置只看走过的路，和刷新率无关。 */
  private trail(seat: Seat, e: DeepReadonly<EnemyState>, x: number, y: number) {
    if (e.action !== seat.action) {
      if (e.action === "dash") {
        seat.wakes = 0;
        // 起点取这一步之前的位置，不会被插值带歪。
        seat.startX = e.prevX;
        seat.startY = e.prevY;
      }
      seat.action = e.action;
    }
    if (e.action !== "dash") return;
    const gone = Math.hypot(x - seat.startX, y - seat.startY);
    // 第一段从起点往前铺，尖头不超过身前的判定圈，两端都不伸出长条。
    const nose = 41.5 - e.radius;
    for (let at = (seat.wakes + 0.7) * WAKE_STEP; at + nose <= gone; at = (++seat.wakes + 0.7) * WAKE_STEP)
      this.fx?.wake(seat.startX + e.dirX * at, seat.startY + e.dirY * at, e.dirX, e.dirY, seat.rig.index);
  }

  /** 开火前掌心先是一颗淡的空心星，最后变实变亮。比星弹淡，没有红边和白芯。 */
  private palmGlow({ rig, glow, live }: Seat) {
    if (!glow) return;
    glow.visible = !!live && rig.windup > 0;
    if (!glow.visible) return;
    const left = live!.shotCooldownTicks;
    const solid = left <= FOCUS_TICKS;
    const art = solid ? "focus" : "gather";
    glow.texture = this.fxArt!.textures[art]!;
    glow.anchor.copyFrom(this.fxArt!.anchor(art));
    const q = solid ? 1 - left / FOCUS_TICKS : (PRE_FIRE_WINDUP_TICKS - left) / (PRE_FIRE_WINDUP_TICKS - FOCUS_TICKS);
    glow.width = glow.height = solid ? 14 + 6 * q : 8 + 4 * q;
    glow.alpha = solid ? 0.5 + 0.4 * q : 0.4;
    glow.position.copyFrom(rig.palm);
  }

  private judge(seat: Seat, dt: number, playerX: number, playerY: number, playerRadius: number) {
    const { live: e, rig, ring } = seat;
    const near =
      !!e &&
      (e.action === "dash" ||
        Math.hypot(playerX - rig.x, playerY - rig.y) - e.radius - playerRadius <= RING_NEAR ||
        overlap(HERO, playerX, playerY, rig.box, rig.x, rig.y));
    seat.lit = Math.max(0, Math.min(1, seat.lit + (near ? dt / 80 : -dt / 250)));
    ring.visible = !!e && seat.lit > 0;
    if (!ring.visible) return;
    ring.clear();
    // 底下垫一圈深色，压在金发上也看得清。
    ring.circle(0, 0, e!.radius).stroke({ color: 0x1a0620, width: 4, alpha: 0.7 });
    ring.circle(0, 0, e!.radius).stroke({ color: getTwinColor(rig.index), width: 2 });
    ring.position.set(rig.x, rig.y);
    ring.alpha = seat.lit;
  }

  /** 刚过半血：发饰和星刃崩掉几块。 */
  private shatter(rig: TwinRig) {
    const { x, y } = rig.pinAt;
    const blade = rig.index === 1 ? "pink_blade_broken" : "gold_blade_broken";
    ["pin_broken", blade, blade].forEach((part, i) => {
      const side = i % 2 ? 1 : -1;
      this.bits.add(part, {
        x, y, vx: side * (130 + 40 * i), vy: -210 - 30 * i, drag: 2.5, gravity: 900, spin: side * (7 + i), from: 0.45, to: 0.35, life: 520, fade: 0.7,
      });
    });
  }

  /** 战败时星刃熄灭，一枚枚掉下来，混在弹窗碎片里。 */
  private debris(rig: TwinRig, size: number) {
    const blade = rig.index === 1 ? "pink_blade_broken" : "gold_blade_broken";
    for (let i = 0; i < 7; i++) {
      const a = (i - 3) * 29 * (Math.PI / 180);
      this.bits.add(i === 3 ? "pin_broken" : blade, {
        x: rig.x + Math.sin(a) * 53, y: rig.y - 44 - 49 * Math.cos(a), vx: Math.sin(a) * 240 * size, vy: -190 * size, drag: 2.6, gravity: 880,
        angle: a, spin: i % 2 ? 7 : -7, from: 0.8, to: 0.6, life: 560 + 40 * (i % 3), fade: 0.6, tint: 0xb8b0c0,
      });
    }
  }
}
