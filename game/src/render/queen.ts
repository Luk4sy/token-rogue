import { Container, Graphics } from "pixi.js";
import type { DeepReadonly, EnemyState, RenderFrame } from "../contract/types";
import { type BossFx, WALL_STEP } from "./bossFx";
import { type Box, DEATH_MS, GrokRig, LEAVE_MS, MELT_AT } from "./grokRig";
import type { PartAtlas } from "./partAtlas";
import { Pieces } from "./pieces";

export const GROK_RED = 0xff4d6d;
/** 主角身体图的外框，相对判定圆心。 */
export const HERO: Box = [-32, -70, 32, 41];
/** 两个判定圈的边缘离得这么近就亮。 */
const RING_NEAR = 40;
const SCRAPE_MS = 105;
const SPARK_MS = 420;
/** 水墙从身后这么远开始立，拳头和斧柄四周留空，判定圈才清楚。 */
const WALL_BEHIND = 56;

/** 身体图有没有叠到一起。 */
export function overlap(a: Box, ax: number, ay: number, b: Box, bx: number, by: number) {
  return ax + a[0] < bx + b[2] && ax + a[2] > bx + b[0] && ay + a[1] < by + b[3] && ay + a[3] > by + b[1];
}

/** 场上的暴走女王：认领、特效时机、判定圈、战败和撤走。 */
export class Queen {
  /** 只有人，画在杂兵下面。 */
  readonly view = new Container();
  /** 真实判定圈，和预警边界线同一层。 */
  readonly ring = new Graphics();
  readonly rage = new Graphics();
  /** 斧头和王冠的碎片、火花。 */
  readonly bits: Pieces;
  readonly rig: GrokRig;
  /** 判定圈亮度，0 到 1。 */
  lit = 0;
  /** 本帧斧头砸地。 */
  slammed = false;
  private live: DeepReadonly<EnemyState> | null = null;
  private runId = -1;
  private action = "move";
  private dirX = 1;
  private dirY = 0;
  private walls = 0;
  private startX = 0;
  private startY = 0;
  private scrapeMs = 0;
  private sparkMs = 0;

  constructor(
    grok: PartAtlas,
    /** 公用特效缺图时只少水花，人照画。 */
    private readonly fx: BossFx | null,
    /** 化成水泡用的气泡，借主角武器那一池。 */
    private readonly bubbles: Pieces | null,
  ) {
    this.bits = new Pieces(grok, 32);
    this.rig = new GrokRig(grok);
    this.view.addChild(this.rage, this.rig.view);
    this.view.visible = this.ring.visible = false;
  }

  destroy() {
    this.rig.destroy();
  }

  /** 头顶离圆心多高，伤害数字从这里冒出。 */
  get headroom() {
    return -this.rig.box[1];
  }

  private clear() {
    this.live = null;
    this.rig.dying = this.rig.leaving = -1;
    this.lit = this.scrapeMs = this.sparkMs = 0;
    this.action = "move";
    this.view.visible = this.ring.visible = false;
    this.bits.reset();
    this.fx?.reset();
  }

  update({ state, events, alpha, deltaMs }: DeepReadonly<RenderFrame>, playerX: number, playerY: number) {
    let start = events.length - 1;
    while (start >= 0 && events[start]!.type !== "run_started") start--;
    if (state.runId !== this.runId || start >= 0) {
      this.clear();
      this.runId = state.runId;
    }
    const dt = state.phase === "paused" ? 0 : Math.min(50, Math.max(0, deltaMs));
    this.slammed = false;
    this.fx?.update(dt);
    this.bits.update(dt);
    const { rig } = this;
    const news = events.slice(start + 1);
    const e = state.enemies.find((v) => v.enemyId === "grok_elite");
    this.rage.clear();
    if (e) {
      const x = e.prevX + (e.x - e.prevX) * alpha,
        y = e.prevY + (e.y - e.prevY) * alpha;
      if (this.live?.id !== e.id) {
        const fresh = news.some((v) => v.type === "enemy_spawned" && v.id === e.id);
        rig.begin(e.id, x, y, e.hp <= e.maxHp / 2, fresh);
        this.action = "move";
        if (fresh) this.fx?.land(x, y);
      }
      this.live = e;
      if (news.some((v) => v.type === "enemy_hit" && v.id === e.id)) rig.hit();
      if (news.some(v => v.type === "boss_skill_triggered" && v.ownerId === e.id && v.skill === "grok_wave"))
        rig.throwAxe();
      const crossed = rig.update(e, x, y, dt, playerX);
      if (e.grokEnraged) {
        // 狂暴与半血破损独立。暗酒红焰沿轮廓向上，避开实心敌弹的亮红。
        for (const side of [-1,1]) for (let i=0;i<4;i++) {
          const t = (rig.clock/520+i/4)%1;
          const ax=x+side*(46+8*Math.sin(t*5)), ay=y+31-94*t;
          this.rage.poly([ax,ay,ax+side*18,ay-38,ax+side*16,ay-8,ax+side*7,ay+7])
            .fill({color:0xbe1e42,alpha:0.85*(1-t)});
        }
      }
      const slammed = news.some(v => v.type === "boss_skill_triggered" && v.ownerId === e.id && v.skill === "grok_slam");
      this.act(e, x, y, dt, slammed);
      if (crossed) this.shatter();
      if (rig.half) this.sparkle(dt);
    } else if (this.live) {
      const death = news.find((v) => v.type === "enemy_killed" && v.id === this.live!.id);
      if (death) {
        rig.die();
        this.fx?.burst(rig.x, rig.y);
        this.debris();
      } else rig.leaving = 0;
      this.live = null;
    } else if (rig.dying >= 0 || rig.leaving >= 0) {
      const before = rig.dying;
      rig.linger(dt);
      if (before < MELT_AT && rig.dying >= MELT_AT) this.dissolve();
    }
    this.view.visible = !!this.live || (rig.dying >= 0 && rig.dying < DEATH_MS) || (rig.leaving >= 0 && rig.leaving < LEAVE_MS);

    const e2 = this.live;
    const near =
      !!e2 &&
      (e2.action === "dash" ||
        Math.hypot(playerX - rig.x, playerY - rig.y) - e2.radius - state.player.radius <= RING_NEAR ||
        overlap(HERO, playerX, playerY, rig.box, rig.x, rig.y));
    this.lit = Math.max(0, Math.min(1, this.lit + (near ? dt / 80 : -dt / 250)));
    this.ring.visible = !!e2 && this.lit > 0;
    if (!this.ring.visible) return;
    this.ring.clear();
    // 底下垫一圈深色，压在金发和浅色水花上也看得清。
    this.ring.circle(0, 0, e2!.radius).stroke({ color: 0x1a0610, width: 3.6, alpha: 0.55 });
    this.ring.circle(0, 0, e2!.radius).stroke({ color: GROK_RED, width: 2 });
    this.ring.position.set(rig.x, rig.y);
    this.ring.alpha = this.lit;
  }

  /** 跟着动作走的水花。 */
  private act(e: DeepReadonly<EnemyState>, x: number, y: number, dt: number, slammed: boolean) {
    const { fx, rig } = this;
    if (slammed) {
      fx?.slam(x, y, this.dirX);
      this.slammed = true;
    }
    if (e.action !== this.action) {
      if (e.action === "dash") {
        this.walls = 0;
        this.startX = x;
        this.startY = y;
      }
      if (e.action === "rest" && !slammed) {
        const { x: ax, y: ay } = rig.edge;
        fx?.slam(ax, ay + 10, this.dirX);
        this.slammed = this.action === "dash";
      }
      this.action = e.action;
      this.scrapeMs = 0;
    }
    if (e.action === "aim" || e.action === "dash") {
      this.dirX = e.dirX;
      this.dirY = e.dirY;
    }
    if (e.action === "aim" && e.bossSkill !== "grok_slam") {
      this.scrapeMs -= dt;
      if (this.scrapeMs <= 0) {
        this.scrapeMs += SCRAPE_MS;
        const edge = rig.edge;
        fx?.scrape(edge.x, edge.y + 14, e.dirX);
      }
    }
    // 每走满一段才铺，位置只看走过的路，和刷新率无关。
    if (e.action === "dash") {
      const gone = Math.hypot(x - this.startX, y - this.startY);
      while (this.walls * WALL_STEP + WALL_BEHIND <= gone) {
        const at = this.walls++ * WALL_STEP;
        fx?.wall(this.startX + this.dirX * at, this.startY + this.dirY * at, this.dirX, this.dirY);
      }
    }
  }

  /** 刚过半血：王冠和斧头崩掉一块。 */
  private shatter() {
    const { rig, bits } = this;
    const fling = (part: string, from: { x: number; y: number }, i: number) => {
      const side = i % 2 ? 1 : -1;
      bits.add(part, {
        ...from, vx: side * (120 + 40 * i), vy: -230 - 30 * i, drag: 2.5, gravity: 900, spin: side * (7 + i), life: 560, fade: 0.7,
      });
    };
    fling("crown_shard_2", rig.crownAt, 0);
    fling("blade_shard_2", rig.notch, 1);
    fling("blade_shard_3", rig.notch, 2);
    bits.add("spark_b", { ...rig.crownAt, from: 0.8, to: 2, life: 200, spin: 4 });
    bits.add("spark_b", { ...rig.notch, from: 0.8, to: 2.2, life: 220, spin: -4 });
  }

  /** 半血后斧头缺口和王冠轮流冒小火花。 */
  private sparkle(dt: number) {
    this.sparkMs += dt;
    if (this.sparkMs < SPARK_MS) return;
    this.sparkMs -= SPARK_MS;
    const n = Math.floor(this.rig.clock / SPARK_MS);
    this.bits.add(n % 2 ? "spark_a" : "spark_b", {
      ...(n % 3 ? this.rig.notch : this.rig.crownAt), vy: -40, vx: n % 2 ? 18 : -18, from: 0.6, to: 1.15, spin: 3, life: 260,
    });
  }

  /** 战败时混进弹窗碎片里的斧头和王冠碎片。人不碎。 */
  private debris() {
    const parts = ["blade_shard_0", "crown_shard_0", "blade_shard_1", "crown_shard_1", "blade_shard_2", "crown_shard_2", "blade_shard_3"];
    parts.forEach((part, i) => {
      const a = -Math.PI * (0.08 + (0.84 * i) / (parts.length - 1));
      this.bits.add(part, {
        x: this.rig.x + Math.cos(a) * 58, y: this.rig.y - 48, vx: Math.cos(a) * 330, vy: Math.sin(a) * 380, drag: 2.6, gravity: 880,
        angle: i, spin: i % 2 ? 9 : -9, delay: 20, life: 860, fade: 0.7,
      });
    });
  }

  private dissolve() {
    for (let i = 0; i < 14; i++) {
      const u = ((i * 0.618) % 1) * 2 - 1;
      this.bubbles?.add("bubble", {
        x: this.rig.x + u * 48, y: this.rig.y + 34 - ((i * 0.755) % 1) * 85, vx: u * 30, vy: -120 - (i % 4) * 30, drag: 2.5,
        from: 0.8 + (i % 3) * 0.35, to: 0.4, delay: (i % 5) * 40, life: 330, fade: 0.65,
      });
    }
  }
}
