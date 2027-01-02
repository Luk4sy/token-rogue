import { Container, Graphics, NineSliceSprite, type Texture } from "pixi.js";
import type { DeepReadonly, GameEvent, ObstacleState, RenderFrame, TelegraphState } from "../contract/types";
import type { PartAtlas } from "./partAtlas";
import { Pieces } from "./pieces";

type Segment = DeepReadonly<ObstacleState | TelegraphState>;
type Art = "warn" | "intact" | "damaged";

export function wallLayout(w: Segment) {
  const dx = w.x2 - w.x1,
    dy = w.y2 - w.y1;
  const radius = "width" in w ? w.width / 2 : w.radius;
  const art: Art = "width" in w ? "warn" : w.hp * 2 <= w.maxHp ? "damaged" : "intact";
  return {
    x: (w.x1 + w.x2) / 2,
    y: (w.y1 + w.y2) / 2,
    angle: Math.atan2(dy, dx),
    radius,
    width: Math.hypot(dx, dy) + 2 * radius,
    art,
    progress: Math.max(0, Math.min(1, 1 - w.ticksLeft / Math.max(1, w.ticksTotal))),
  };
}

// 源图 640×112。上下不切，左右端帽各留 56 像素，仅拉伸中段。
function strip(texture: Texture) {
  const s = new NineSliceSprite({ texture, leftWidth: 56, rightWidth: 56, topHeight: 0, bottomHeight: 0 });
  s.anchor.set(0.5);
  return s;
}

class Wall {
  readonly view = new Container();
  readonly edge = new Graphics();
  readonly base;
  private readonly fill;
  private readonly clip = new Graphics();
  private readonly flash = new Graphics();

  constructor(private art: PartAtlas | null) {
    this.base = art && strip(art.textures.intact!);
    this.fill = art && strip(art.textures.warn!);
    if (this.base && this.fill) {
      this.view.addChild(this.base, this.fill, this.clip);
      this.fill.mask = this.clip;
    }
    this.view.addChild(this.flash);
  }

  draw(w: Segment, strength: number) {
    const { x, y, angle, radius: r, width, art, progress } = wallLayout(w);
    const warning = art === "warn",
      color = warning ? 0xffce6a : 0x52e2b0;
    for (const layer of [this.view, this.edge]) {
      layer.position.set(x, y);
      layer.rotation = angle;
      layer.visible = true;
    }
    if (this.base && this.fill && this.art) {
      this.base.texture = this.art.textures[art]!;
      this.base.alpha = warning ? 0.44 : 1;
      this.fill.visible = warning;
      for (const s of [this.base, this.fill]) {
        s.setSize((width * 56) / r, 112);
        s.scale.set(r / 56);
      }
      if (warning)
        this.clip
          .clear()
          .rect(-width / 2, -r, width * progress, 2 * r)
          .fill(0xffffff);
    }
    // 只有细轮廓跨过人物，墙面及碎片留在角色下，红球和判定点始终最上。
    this.edge
      .clear()
      .roundRect(-width / 2 + 0.75, -r + 0.75, width - 1.5, 2 * r - 1.5, r - 0.75)
      .stroke({ color, width: 1.5, alpha: warning ? 0.95 : 0.55 });
    // 提示将喷弹的三对出口。局部 y 轴即墙面法线，不改变端帽和实体宽度。
    if ("radius" in w && (w.detonateTicks ?? 0) > 0) {
      const ticks = w.detonateTicks!;
      const progress = 1 - ticks / Math.max(ticks, w.detonateTotal ?? ticks);
      const pulse = 0.5 + 0.5 * Math.cos(ticks * 0.55);
      this.edge.roundRect(-width/2+1.5,-r+1.5,width-3,2*r-3,r-1.5)
        .fill({color:0xff294b,alpha:0.12+0.22*pulse})
        .stroke({color:0xff294b,width:3,alpha:0.72+0.28*pulse});
      for (const side of [-1,1]) for (const x of [-50,0,50]) {
        const y=side*(r+3+6*progress);
        this.edge.moveTo(x-5,y).lineTo(x,y+side*6).lineTo(x+5,y).stroke({color:0xff4855,width:3});
      }
    }
    this.flash.clear();
    if (!this.base) {
      this.flash
        .roundRect(-width / 2, -r, width, 2 * r, r)
        .fill({ color: art === "damaged" ? 0x047857 : color, alpha: warning ? 0.25 : 0.75 });
      if (warning) this.flash.rect(-width / 2, -1, width * progress, 2).fill(color);
    }
    if (strength > 0)
      this.flash.roundRect(-width / 2, -r, width, 2 * r, r).fill({ color: 0xe0fff5, alpha: 0.46 * strength });
  }
}

export class GptWalls {
  readonly floor = new Container();
  readonly edges = new Container();
  readonly waves = new Graphics();
  readonly shards;
  private pool: Wall[] = [];
  // 实体 ID 在波内唯一。连续收到死亡和吸豆清场时，同一段只碎一次。
  private readonly removed = new Set<number>();
  private readonly breaks = new Map<number, Extract<GameEvent, { type: "obstacle_broken" }>>();
  private flashes = new Map<number, number>();
  private ripples: { x: number; y: number; age: number }[] = [];
  constructor(
    private art: PartAtlas | null,
    boss: PartAtlas | null,
  ) {
    this.shards = boss && new Pieces(boss, 80);
    this.floor.addChild(this.waves);
    if (this.shards) this.floor.addChild(this.shards.view);
  }

  reset() {
    this.removed.clear();
    this.breaks.clear();
    this.flashes.clear();
    this.ripples.length = 0;
    this.shards?.reset();
  }

  private react(ev: DeepReadonly<GameEvent>) {
    switch (ev.type) {
      case "gpt_wall_warned":
        for (const id of ev.telegraphIds) this.flashes.set(id, 0.6);
        break;
      case "obstacle_charge_started":
        this.flashes.set(ev.id, 0.5);
        break;
      case "obstacle_spawned":
        this.flashes.delete(ev.telegraphId);
        this.flashes.set(ev.obstacle.id, 1);
        break;
      case "obstacle_hit":
        this.flashes.set(ev.id, 0.75);
        this.shards?.add("glass", { x: ev.x, y: ev.y, vy: -85, vx: 55, spin: 7, life: 200, from: 0.6, to: 0.2 });
        break;
      case "obstacle_crossed":
        this.ripples.push({ x: ev.x, y: ev.y, age: 0 });
        break;
      case "obstacle_broken":
        this.flashes.delete(ev.id);
        if (ev.reason === "boss_dead" || ev.reason === "wave_sweep") {
          // 清场只落少量翡翠玻璃，不飞金边和条款。
          for (const side of [-1, 1]) {
            for (const speed of [65, 145]) {
              this.shards?.add("glass", {
                x: ev.x,
                y: ev.y,
                vx: side * speed,
                vy: speed - 120,
                drag: 4,
                gravity: 520,
                spin: side * 7,
                from: 0.8,
                to: 0.25,
                alpha: 0.8,
                life: 230,
              });
            }
          }
          break;
        }
        if (ev.reason === "detonated") {
          // 红弹由快照绘制，只溅出玻璃，不重复生成弹丸或奖励金边。
          for (let i=0; i<10; i++) {
            const a = i * Math.PI / 5;
            this.shards?.add("glass", { x:ev.x, y:ev.y, vx:320*Math.cos(a), vy:320*Math.sin(a),
              spin: i%2 ? 8 : -8, drag:4, life:300, to:0.25, tint:0xffbc9c });
          }
          break;
        }
        if (ev.reason !== "destroyed") break;
        for (let i = 0; i < 14; i++) {
          const a = i * 2.4;
          this.shards?.add(i % 5 === 0 ? "page" : i % 3 === 0 ? "gold" : "glass", {
            x: ev.x,
            y: ev.y,
            vx: Math.cos(a) * 310,
            vy: Math.sin(a) * 235 - 80,
            drag: 3,
            gravity: 430,
            angle: a,
            spin: Math.cos(a) * 8,
            life: 450 + i * 15,
            to: 0.55,
          });
        }
    }
  }

  update(state: RenderFrame["state"], events: RenderFrame["events"], dt: number) {
    this.shards?.update(dt);
    for (const [id, value] of this.flashes) {
      const next = value - dt / 200;
      if (next <= 0) this.flashes.delete(id);
      else this.flashes.set(id, next);
    }
    for (const p of this.ripples) p.age += dt;
    // 一帧可含多个 tick。先合并移除原因，避免命中、清场和拆毁叠放。
    this.breaks.clear();
    for (const ev of events) {
      if (ev.type !== "obstacle_broken" || this.removed.has(ev.id)) continue;
      if (!this.breaks.has(ev.id) || ev.reason === "destroyed") this.breaks.set(ev.id, ev);
    }
    for (const ev of events) {
      if (ev.type === "obstacle_broken") continue;
      if (ev.type === "obstacle_hit" && (this.breaks.has(ev.id) || this.removed.has(ev.id))) continue;
      this.react(ev);
    }
    for (const ev of this.breaks.values()) {
      this.removed.add(ev.id);
      this.react(ev);
    }
    this.waves.clear();
    this.ripples = this.ripples.filter((p) => p.age < 320);
    for (const p of this.ripples) {
      const t = p.age / 320;
      for (const offset of [0, 9])
        this.waves
          .ellipse(p.x, p.y, 14 + offset + 34 * t, 8 + offset + 19 * t)
          .stroke({ color: offset ? 0x67e8f9 : 0xf0fdff, width: 3 * (1 - t), alpha: 1 - t });
    }
    let n = 0;
    const draw = (w: Segment) => {
      let wall = this.pool[n++];
      if (!wall) {
        wall = new Wall(this.art);
        this.pool.push(wall);
        this.floor.addChildAt(wall.view, 0);
        this.edges.addChild(wall.edge);
      }
      wall.draw(w, this.flashes.get(w.id) ?? 0);
    };
    for (const w of state.obstacles ?? []) draw(w);
    for (const t of state.telegraphs) if (t.kind === "gpt_wall") draw(t);
    for (; n < this.pool.length; n++) {
      const wall = this.pool[n]!;
      wall.edge.visible = wall.view.visible = false;
    }
  }
}
