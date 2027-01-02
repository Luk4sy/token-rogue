import { Container, type Sprite } from "pixi.js";
import type { DeepReadonly, RenderFrame, Tier } from "../contract/types";
import { eachRay } from "./volley";
import { TIER_COLORS } from "./visualModel";
import { bodyEdge } from "./launch";
import type { PartAtlas } from "./partAtlas";
import type { Pieces } from "./pieces";

export const RAY_MS = 180;
const GEM_MS = 240;
const MAX_RAYS = 36; // 六槽各三束，容纳两个尚未消退的齐射轮次。
/** 刀尖长度，全长不到两个刀尖时两边各缩一半。 */
const TIP = 32;
const WIDTH = [1, 1.15, 1.3, 1.5] as const;
type Point = { x: number; y: number };

/** 刀身一层：两头刀尖，中间一段拉长。 */
export class Blade {
  readonly parts: [Sprite, Sprite, Sprite];
  constructor(atlas: PartAtlas) {
    this.parts = [atlas.sprite("tip"), atlas.sprite("blade"), atlas.sprite("tip")];
  }
  lay(from: number, to: number, thick: number) {
    const [near, mid, far] = this.parts;
    const length = Math.max(0, to - from),
      cap = Math.min(TIP, length / 2);
    near.x = from;
    near.scale.set((0.25 * cap) / TIP, 0.25 * thick);
    mid.x = from + cap;
    mid.scale.set((0.25 * (length - 2 * cap)) / 16, 0.25 * thick);
    far.x = to;
    far.scale.set((-0.25 * cap) / TIP, 0.25 * thick);
  }
}

class Beam {
  readonly view = new Container();
  private readonly edge: Blade;
  private readonly core: Blade;
  private origin?: Point;
  private branch = false;
  age = RAY_MS;
  tier = 1;
  to: Point = { x: 0, y: 0 };

  constructor(atlas: PartAtlas) {
    this.edge = new Blade(atlas);
    this.core = new Blade(atlas);
    this.view.addChild(...this.edge.parts, ...this.core.parts);
    this.view.visible = false;
  }

  fire(tier: Tier, x: number, y: number, origin?: Point, branch = false) {
    this.origin = origin;
    this.branch = branch;
    this.age = 0;
    this.tier = tier;
    this.to = { x, y };
    for (const s of this.core.parts) s.tint = tier === 4 ? TIER_COLORS[3] : 0xffffff;
    for (const s of this.edge.parts) {
      s.tint = tier === 4 ? 0xe0faff : TIER_COLORS[tier - 1]!;
      s.alpha = tier === 4 ? 0.68 : 0.9;
    }
  }

  draw(brow: Point) {
    this.view.visible = this.age < RAY_MS;
    if (!this.view.visible) return;
    brow = this.origin ?? brow;
    const angle = Math.atan2(this.to.y - brow.y, this.to.x - brow.x),
      length = Math.hypot(this.to.x - brow.x, this.to.y - brow.y);
    const start = this.origin ? 0 : Math.min(bodyEdge(angle, brow.x - this.base.x, brow.y - this.base.y), length * 0.6);
    this.view.position.copyFrom(brow);
    this.view.rotation = angle;
    // 先射到头，停一下，尾巴再追上去，不靠变透明消失。
    const head = Math.min(1, this.age / 32),
      tail = Math.max(0, (this.age - 95) / (RAY_MS - 95)) ** 2;
    const reach = length - start;
    const thick = (this.branch ? 0.43 : 1) * WIDTH[this.tier - 1]! * (1.35 - 0.95 * (this.age / RAY_MS)) * (1 + 0.08 * Math.sin(this.age * 0.16));
    const gold = this.tier === 4;
    this.edge.lay(start + reach * tail, start + reach * head, thick * (gold ? 0.96 : 1.04));
    this.core.lay(start + reach * tail, start + reach * head, thick * (gold ? 0.78 : 0.7));
  }
  base: Point = { x: 0, y: 0 };
}

/** 深度思考射线：额前宝石一闪，水刀从身体边缘射到目标。刀在怪下面，宝石在人前面。 */
export class Ray {
  readonly beams = new Container();
  readonly gem = new Container();
  private readonly list: Beam[];
  private readonly rim: Sprite;
  private readonly stone: Sprite;
  private cursor = 0;
  private gemAge = GEM_MS;
  private runId = -1;

  constructor(
    private surge: PartAtlas,
    private whales: PartAtlas,
    /** 水尾、气泡和金星与别的武器共用一池。 */
    private bits: Pieces,
  ) {
    this.list = Array.from({ length: MAX_RAYS }, () => new Beam(surge));
    this.beams.addChild(...this.list.map((b) => b.view));
    this.rim = surge.sprite("gem_rim");
    this.stone = surge.sprite("gem");
    this.gem.addChild(this.rim, this.stone);
    this.gem.visible = false;
  }

  get active() {
    return this.list.filter((b) => b.age < RAY_MS).length;
  }

  update({ state, events, deltaMs }: DeepReadonly<RenderFrame>, brow: Point, bodyX: number, bodyY: number) {
    let start = events.length - 1;
    while (start >= 0 && events[start]!.type !== "run_started" && events[start]!.type !== "wave_started") start--;
    if (state.runId !== this.runId || start >= 0) {
      for (const b of this.list) b.age = RAY_MS;
      this.gemAge = GEM_MS;
      this.cursor = 0;
      this.runId = state.runId;
    }
    const dt = state.phase === "paused" ? 0 : Math.min(50, Math.max(0, deltaMs));
    this.gemAge += dt;
    for (const b of this.list) b.age += dt;
    for (let i = start + 1; i < events.length; i++) {
      const e = events[i]!;
      if (e.type !== "weapon_fired" || e.weaponId !== "think_ray") continue;
      eachRay(e, (from, x, y, branch) => {
        const origin = e.volley ? { x: from.x, y: from.y } : undefined;
        this.list[this.cursor]!.fire(e.tier, x, y, origin, branch);
        this.cursor = (this.cursor + 1) % MAX_RAYS;
        if (!branch) this.spark(e.tier, x, y, origin ?? brow);
      });
    }
    for (const b of this.list) {
      b.base = { x: bodyX, y: bodyY };
      b.draw(brow);
    }
    this.gem.visible = this.gemAge < GEM_MS;
    if (!this.gem.visible) return;
    const q = this.gemAge / GEM_MS;
    this.gem.position.copyFrom(brow);
    this.gem.scale.set(0.85 * Math.sin(Math.PI * Math.min(1, 0.22 + 0.78 * q)) ** 0.7);
    this.gem.rotation = 0.35 * (1 - q);
  }

  private spark(tier: Tier, x: number, y: number, brow: Point) {
    const look = this.whales.data.tiers![tier - 1]!;
    this.gemAge = 0;
    this.rim.tint = TIER_COLORS[tier - 1]!;
    const angle = Math.atan2(y - brow.y, x - brow.x),
      cos = Math.cos(angle),
      sin = Math.sin(angle),
      far = Math.hypot(x - brow.x, y - brow.y);
    // 刀过之后留下的水尾、气泡，和别的武器同一套品阶规则。
    if (look.wakeLength)
      this.bits.add("wake", {
        x: x - cos * 22, y: y - sin * 22, vx: cos * 40, vy: sin * 40, angle, from: look.wakeLength / 40, to: look.wakeLength / 60, delay: 90, life: 200, fade: 0.4,
      });
    for (let i = 0; i < look.bubbles; i++) {
      const at = far * (0.45 + 0.17 * i),
        side = i % 2 ? 1 : -1;
      this.bits.add("bubble", {
        x: brow.x + cos * at, y: brow.y + sin * at, vx: -sin * 60 * side, vy: cos * 60 * side, from: 0.9, to: 0.35, delay: 70, life: 260, fade: 0.6,
      });
    }
    if (look.stars) {
      this.bits.add("star", { x: x - cos * 24, y: y - sin * 24 - 8, spin: 4, from: 0.5, to: 1.5, delay: 25, life: 240 });
      this.bits.add("star", { x: brow.x + 9, y: brow.y - 9, spin: -4, from: 0.4, to: 1.1, life: 230 });
    }
  }
}
