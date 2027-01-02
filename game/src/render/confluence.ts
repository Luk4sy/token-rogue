import { TIER_COLORS } from "./visualModel";
import { Container, type Sprite } from "pixi.js";
import type { DeepReadonly, GameEvent, RenderFrame, SlotIndex } from "../contract/types";
import type { PartAtlas } from "./partAtlas";
import type { Spirit } from "./spirit";

export const MERGE_MS = 460;
const MEET = 0.56;
/** 水流不论品阶都是水色，品阶色只在汇合那一下亮。 */
const WATER = 0x8fe9ff;
type Merged = Extract<GameEvent, { type: "weapon_merged" }>;

/** 合成汇流：商店里合成先记下最高阶，开波时补播一次。两道水绕着新武器收拢，按新品阶亮一下。 */
export class Confluence {
  readonly view = new Container();
  private readonly streams: [Sprite, Sprite];
  private readonly flash: Sprite;
  private readonly glow: Sprite;
  private readonly ring: Sprite;
  private readonly stars: Sprite[];
  private pending: Merged | null = null;
  private slot = 0;
  private tier = 1;
  private age = MERGE_MS;
  private met = false;
  private runId = -1;

  constructor(
    surge: PartAtlas,
    private whales: PartAtlas,
    private spirit: Spirit,
  ) {
    this.streams = [surge.sprite("stream"), surge.sprite("stream")];
    this.glow = surge.sprite("flash");
    this.flash = surge.sprite("flash");
    this.ring = whales.sprite("ring");
    this.stars = Array.from({ length: 6 }, () => whales.sprite("star"));
    for (const s of this.streams) s.tint = WATER;
    this.view.addChild(this.ring, ...this.streams, this.glow, this.flash, ...this.stars);
    this.view.visible = false;
  }

  get playing() {
    return this.age < MERGE_MS;
  }

  /** at 是各槽武器此刻画在哪里。 */
  update({ state, events, deltaMs }: DeepReadonly<RenderFrame>, at: (slot: number) => { x: number; y: number }) {
    let start = events.length - 1;
    while (start >= 0 && events[start]!.type !== "run_started") start--;
    if (state.runId !== this.runId || start >= 0) {
      this.pending = null;
      this.age = MERGE_MS;
      this.runId = state.runId;
    }
    this.age += state.phase === "paused" ? 0 : Math.min(50, Math.max(0, deltaMs));
    for (let i = start + 1; i < events.length; i++) {
      const e = events[i]!;
      if (e.type === "weapon_merged" && e.tier >= (this.pending?.tier ?? 0)) this.pending = e;
    }
    if (this.pending && state.phase === "playing") {
      const slot = this.locate(state.weapons, this.pending);
      if (slot !== null) {
        this.slot = slot;
        this.tier = this.pending.tier;
        this.age = 0;
        this.met = false;
        this.glow.tint = TIER_COLORS[this.tier - 1]!;
      }
      this.pending = null;
    }
    this.view.visible = this.playing;
    if (!this.playing) return;
    const { x, y } = at(this.slot);
    this.view.position.set(x, y);
    const red = this.tier === 4;
    const q = this.age / MERGE_MS,
      gather = Math.min(1, q / MEET);
    const size = (red ? 1.35 : 1) * (1.15 - 0.6 * gather * gather);
    const turn = 0.6 + gather * 5.2 + gather * gather * 2.4,
      radius = (red ? 34 : 26) * (1 - gather * gather);
    this.streams.forEach((stream, i) => {
      const a = turn + i * Math.PI;
      stream.visible = q < MEET;
      stream.position.set(Math.cos(a) * radius, Math.sin(a) * radius);
      stream.rotation = a + Math.PI;
      stream.scale.set(0.25 * size * Math.min(1, q / 0.1));
    });
    const lit = Math.max(0, (q - MEET + 0.06) / (1 - MEET + 0.06));
    const swell = Math.sin(Math.PI * Math.min(1, lit)) ** 0.6 * (1 - 0.3 * lit);
    // 品阶色只露出白光外的一圈边。
    const flare = (red ? 2.6 : 1.8) * swell;
    this.glow.scale.set(0.25 * flare * 1.3);
    this.flash.scale.set(0.25 * flare);
    this.glow.rotation = this.flash.rotation = 0.35 * lit;
    const out = Math.max(0, (q - MEET) / (1 - MEET)),
      open = 1 - (1 - out) ** 2;
    this.ring.visible = out > 0;
    this.ring.scale.set(0.25 * (0.4 + (red ? 1.25 : 0.65) * open));
    this.ring.rotation = open * 0.8;
    this.ring.alpha = Math.min(1, (1 - out) / 0.4);
    this.stars.forEach((star, i) => {
      star.visible = red && out > 0;
      const a = (i / 6) * Math.PI * 2 + 0.3;
      star.position.set(Math.cos(a) * 52 * open, Math.sin(a) * 52 * open);
      star.rotation = open * 2;
      star.scale.set(0.25 * 2 * (1 - out * out));
    });
    if (!this.met && q >= MEET) {
      this.met = true;
      // 合成红武追加一条鲸影，和开火共用限频。
      const { x: px, y: py, facingX } = state.player;
      if (red) this.spirit.call(px, py, facingX < 0 ? Math.PI : 0, state.telegraphs.length > 0);
    }
  }

  /** 合成后又挪了位置或卖掉，按同种同阶找；找不到就不播。 */
  private locate(weapons: DeepReadonly<RenderFrame["state"]["weapons"]>, merged: Merged): SlotIndex | null {
    const fits = (i: number) => weapons[i]?.weaponId === merged.weaponId && weapons[i]?.tier === merged.tier;
    if (fits(merged.slot)) return merged.slot;
    const found = weapons.findIndex((_, i) => fits(i));
    return found < 0 ? null : (found as SlotIndex);
  }
}
