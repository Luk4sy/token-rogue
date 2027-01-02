import { Container, Graphics, type Sprite } from "pixi.js";
import type { DeepReadonly, EnemyState, RenderFrame } from "../contract/types";
import { BossFx } from "./bossFx";
import { approach, type Box } from "./grokRig";
import { GptWalls } from "./gptWalls";
import { outline } from "./outline";
import type { PartAtlas } from "./partAtlas";
import { Pieces } from "./pieces";
import { HERO, overlap } from "./queen";

export const GPT_BOX: Box = [-87, -108, 87, 46];
type Boss = DeepReadonly<EnemyState>;

// B 版画布中心 (627,627)，世界坐标 8:1，裁片 4:1。共用左翼贴图的右翼由 atlas.sprite 翻面。
class GptRig {
  readonly body = new Container();
  readonly rim = outline({ near: [0.04, 0.16, 0.19], far: [0.22, 0.94, 0.7] });

  private readonly poses = new Map<
    string,
    { sprite: Sprite; x: number; y: number; angle: number; key: string; sx: number; sy: number }[]
  >();
  pose = "";
  constructor(atlas: PartAtlas) {
    this.body.filters = [this.rim];
    const slots = new Map<string, Sprite>();
    for (const [name, layers] of Object.entries(atlas.data.poses)) {
      if (name.startsWith("limits")) continue;
      const counts = new Map<string, number>();
      this.poses.set(
        name,
        layers.map(([key, x, y, angle = 0, mirror = false, sx = 1, sy = 1]) => {
          const n = counts.get(key) ?? 0;
          counts.set(key, n + 1);
          const slot = key + n;
          let sprite = slots.get(slot);
          if (!sprite) {
            sprite = atlas.sprite(key);
            slots.set(slot, sprite);
          }
          // 同一个部件在不同姿势中的比例与镜像可以不同。
          return {
            sprite,
            key,
            x: (x - 627) / 8,
            y: (y - 627) / 8,
            angle,
            sx: (mirror !== !!atlas.data.parts[key]!.mirrorOf ? -sx : sx) / 4,
            sy: sy / 4,
          };
        }),
      );
    }
  }

  destroy() {
    this.rim.destroy();
    // 不在当前姿势里的零件不挂在场景树上。
    for (const layers of this.poses.values())
      for (const { sprite } of layers) if (!sprite.parent && !sprite.destroyed) sprite.destroy();
    this.poses.clear();
  }

  draw(name: string, clock: number, dt: number, snap: boolean) {
    const layers = this.poses.get(name)!;
    if (this.pose !== name) {
      this.body.removeChildren();
      this.pose = name;
      for (const { sprite } of layers) this.body.addChild(sprite);
    }
    for (const { sprite, key, x, y, angle, sx, sy } of layers) {
      if (key === "blink") sprite.visible = name === "idle" || clock % 3100 > 2995;
      const wing = key.startsWith("wing") || key.startsWith("crack");
      const swing = wing
        ? (key.endsWith("_r") ? -1 : 1) * 3 * Math.sin(clock / 270)
        : key === "tail"
          ? 4 * Math.sin(clock / 310)
          : 0;
      // 头、角、表情与书按同帧锚点贴合，步态和翼尖单独缓动。
      const ease =
        !snap &&
        (wing || key === "boot" || key === "tail" || key === "skirt") &&
        sprite.scale.y === sy &&
        (!wing || Math.abs(sprite.x) > 1);
      sprite.position.set(ease ? approach(sprite.x, x, dt, 54) : x, ease ? approach(sprite.y, y, dt, 54) : y);
      sprite.angle = ease ? approach(sprite.angle, angle + swing, dt, 54) : angle + swing;
      sprite.scale.set(sx, sy);
    }
  }
}

export class Gpt {
  readonly view = new Container();
  readonly ring = new Graphics();
  readonly walls: GptWalls;
  readonly rig;
  readonly pieces;
  readonly fx;
  private run = -1;
  private id: number | null = null;
  private clock = 0;
  private hurt = 0;
  private fire = 0;
  private entry = 0;
  private panic = 0;
  private death = -1;
  private face = 1;

  constructor(
    art: PartAtlas | null,
    wall: PartAtlas | null,
    fx: PartAtlas | null,
    private bubbles: Pieces | null,
  ) {
    this.walls = new GptWalls(wall, art);
    this.rig = art && new GptRig(art);
    this.pieces = art && new Pieces(art, 32);
    this.fx = art && fx && new BossFx(fx, 64);
    if (this.fx) this.view.addChild(this.fx.low.view);
    if (this.rig) this.view.addChild(this.rig.body);
    if (this.fx) this.view.addChild(this.fx.near.view, this.fx.top.view);
    if (this.pieces) this.view.addChild(this.pieces.view);
    this.reset();
  }

  private reset() {
    this.id = null;
    this.death = -1;
    this.clock = this.hurt = this.fire = this.entry = this.panic = 0;
    this.face = 1;
    this.ring.visible = false;
    if (this.rig) this.rig.body.visible = false;
    this.walls.reset();
    this.fx?.reset();
    this.pieces?.reset();
  }
  destroy() {
    this.rig?.destroy();
  }

  private scatter(x: number, y: number) {
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4;
      this.pieces?.add(i % 3 ? "page" : "gold", {
        x,
        y: y - 48,
        vx: Math.cos(a) * 290,
        vy: Math.sin(a) * 220 - 160,
        drag: 3,
        gravity: 425,
        angle: a,
        spin: Math.cos(a) * 7,
        life: 670 + i * 20,
        to: 0.65,
      });
    }
  }

  private choose(e: Boss, total: number) {
    const rage = e.gptPhase === 2;
    const phase = (pose: string) => (rage ? pose + "_2" : pose);
    if (e.bossSkill === "gpt_audit_beam") return phase("aim");
    if (this.panic > 0) return "half";
    if (this.entry > 0 && !rage) return "enter";
    if (e.action === "aim") return phase(e.actionTicks > total * 0.52 ? "charge" : "aim");
    if (this.fire > 0) return phase("fire");
    if (this.hurt > 70) return phase("hurt");
    if (e.action === "rest") return phase("rest");
    if (e.shotCooldownTicks > 0 && e.shotCooldownTicks <= 15) return phase("charge");
    if (e.prevX !== e.x || e.prevY !== e.y) return phase(Math.floor(this.clock / 220) % 2 ? "walk_l" : "walk_r");
    return rage ? "rage" : this.clock % 3100 > 2995 ? "idle" : "stand";
  }

  update({ state, events, deltaMs, alpha }: RenderFrame, px: number, py: number) {
    let start = events.length - 1;
    while (start >= 0 && events[start]!.type !== "run_started" && events[start]!.type !== "wave_started") start--;
    if (start >= 0 || this.run !== state.runId) {
      this.reset();
      this.run = state.runId;
    }
    const news = start < 0 ? events : events.slice(start + 1);
    const dt = state.phase === "paused" ? 0 : Math.max(0, Math.min(50, deltaMs));
    this.walls.update(state, news, dt);
    if (!this.rig) return;
    const { body, rim } = this.rig;
    this.fx?.update(dt);
    this.pieces?.update(dt);
    this.ring.visible = false;
    const e = state.enemies.find((e) => e.enemyId === "gpt_boss");
    if (!e) {
      const killed = news.find((v) => v.type === "enemy_killed" && v.enemyId === "gpt_boss");
      if (killed?.type === "enemy_killed") {
        this.death = 0;
        const { x, y } = killed;
        body.position.set(x, y);
        this.rig.draw("kneel", this.clock, 0, true);
        this.scatter(x, y);
        this.fx?.burst(x, y);
        this.fx?.sink(x, y, 190, 540);
        for (let i = 0; i < 12; i++)
          this.bubbles?.add("bubble", {
            x: x + 43 * Math.cos(i * 2.4),
            y: y + 28 - (i % 5) * 13,
            vy: -150,
            delay: 190 + i * 32,
            life: 370,
            to: 0.4,
          });
      } else if (this.death >= 0) this.death += dt;
      this.id = null;
      body.visible = this.death >= 0 && this.death < 760;
      if (body.visible) {
        const sink = Math.max(0, (this.death - 180) / 580);
        body.pivot.y = -sink * sink * 52;
        Object.assign(rim.resources.flashUniforms.uniforms, { uMelt: sink, uFlash: 0, uFade: 1 - sink * sink });
      }
      return;
    }

    const first = e.id !== this.id;
    const x = e.prevX + (e.x - e.prevX) * alpha,
      y = e.prevY + (e.y - e.prevY) * alpha;
    if (first) {
      this.clock = this.fire = this.hurt = this.panic = 0;
      this.death = -1;
      this.entry = news.some((v) => v.type === "enemy_spawned" && v.id === e.id) ? 380 : 0;
      if (this.entry) this.fx?.land(x, y);
      this.id = e.id;
    }
    this.clock += dt;
    this.hurt = Math.max(0, this.hurt - dt);
    this.fire = Math.max(0, this.fire - dt);
    this.entry = Math.max(0, this.entry - dt);
    this.panic = Math.max(0, this.panic - dt);
    for (const v of news) {
      if (v.type === "gpt_phase_changed" && v.id === e.id) {
        this.panic = 320;
        this.scatter(v.x, v.y);
      }
      if (v.type === "enemy_fired" && v.id === e.id) this.fire = 190;
      if (v.type === "enemy_hit" && v.id === e.id && this.hurt === 0) this.hurt = 150;
    }

    if (Math.abs(px - x) > 12) this.face = px > x ? -1 : 1;
    const lock = state.telegraphs.find((t) => t.kind === "gpt_wall" && t.ownerId === e.id);
    this.rig.draw(this.choose(e, lock?.ticksTotal ?? (e.gptPhase === 2 ? 51 : 60)), this.clock, dt, first);
    body.visible = true;
    body.scale.x = this.face;
    body.position.set(x, y);
    body.pivot.y = 1.6 * Math.sin(this.clock / 230) - this.entry * 0.015;
    const close = overlap(HERO, px, py, GPT_BOX, x, y);
    const casting = e.action === "aim";
    const charge = casting ? (e.wallFormation === "intercept" ? 0.17 : 0.1) : 0;
    Object.assign(rim.resources.flashUniforms.uniforms, {
      uFlash: Math.max(charge, 0.37 * Math.max(0, (this.hurt - 70) / 80)),
      uFade: close ? 0.65 : 1,
      uMelt: 0,
    });
    if (close || Math.hypot(px - x, py - y) <= e.radius + state.player.radius + 40) {
      this.ring.visible = true;
      this.ring.position.set(x, y);
      this.ring
        .clear()
        .circle(0, 0, e.radius)
        .stroke({ width: 4, color: 0x072027, alpha: 0.8 })
        .circle(0, 0, e.radius)
        .stroke({ width: 2, color: 0x49edb6 });
    }
  }
}
