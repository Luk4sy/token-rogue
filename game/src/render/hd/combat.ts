import { MobStage, heading, recoil } from "./mobs";
import { stamps, progressRing } from "./effects";
import * as T from "three";
import type { RenderFrame } from "../../contract/types";
import { Book, HD2DSpriteActor, texture } from "./actor";
import { X, Z, UNIT } from "./camera";
import { stations } from "./reef";
import cast from "./cast.json";
import { hurtFlash } from "../hurtFlash";

type Stroke = {
  x: number;
  z: number;
  endX: number;
  endZ: number;
  radius: number;
  born: number;
  life: number;
  kind: string;
  label?: string;
  color?: number;
};
const mix = T.MathUtils.lerp;
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const tau = Math.PI * 2;
function decal(paint: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.translate(64, 64);
  paint(g);
  const m = new T.CanvasTexture(c);
  m.colorSpace = T.SRGBColorSpace;
  return m;
}
function disk(g: CanvasRenderingContext2D, r: number, fill: string, edge = "white", w = 4) {
  g.beginPath();
  g.arc(0, 0, r, 0, tau);
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = w;
  g.strokeStyle = edge;
  g.stroke();
}
export function crush(p: number, rest: number) {
  if (rest >= 0) return 1 - 0.48 * Math.exp(-rest * 8) * Math.cos(rest * 29);
  const lift = clamp((p - 0.71) / 0.22);
  return 1 - 0.32 * Math.sin((Math.min(1, p / 0.65) * Math.PI) / 2) + 0.5 * lift * lift * (3 - 2 * lift);
}
export class Battle {
  private mobs: MobStage;
  private aimX = 1;
  private aimZ = 0;
  private kickX = new Float64Array(12);
  private kickZ = new Float64Array(12);
  private mountFire = new Float64Array(12).fill(-10);
  private fx = stamps();
  private shieldGeometry = new T.BoxGeometry(1, 1, 1);
  private shields: T.Mesh<T.BoxGeometry, T.MeshBasicMaterial>[] = [];
  private meteors = new Map<number, { x: number; y: number; r: number }>();
  private progress: ReturnType<typeof progressRing>;
  private plane = new T.PlaneGeometry(1, 1);
  private dots: T.Sprite[] = [];
  private floors: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>[] = [];
  private people: HD2DSpriteActor[] = [];
  private ni = 0;
  private di = 0;
  private fi = 0;
  private ring = decal((g) => disk(g, 60, "transparent", "white", 5));
  private alert = decal((g) => disk(g, 60, "#ff342944", "#ff543f", 7));
  private orb = decal((g) => {
    disk(g, 54, "#ff3827", "#580d32", 8);
    disk(g, 36, "#fffad3", "#ff9145", 7);
  });
  private gem = decal((g) => disk(g, 47, "white", "#afffff", 10));
  private cross = decal((g) => {
    disk(g, 58, "#fb43512e", "#ff674f", 5);
    g.lineWidth = 13;
    g.moveTo(-30, -30);
    g.lineTo(30, 30);
    g.moveTo(-30, 30);
    g.lineTo(30, -30);
    g.stroke();
  });
  private marks = new Map<string, T.Texture>();
  private weapons = new Map<string, T.Texture>();
  private hit = new Map<number, number>();
  private fire = new Map<number, number>();
  private impactTick = new Map<number, number>();
  private land = new Map<number, number>();
  private shots: Stroke[] = [];
  private right = false;
  private attack = -Infinity;
  private movingShot = -Infinity;
  private hurt = -1;
  private dash = -1;
  private flightTime = 0;
  private splash = -1;
  private jumping = false;
  private run = -1;
  private stride = 0;
  constructor(
    private scene: T.Scene,
    private book: Book,
    private glow: T.Texture,
  ) {
    this.progress = progressRing(scene);
    this.mobs = new MobStage(scene);
  }
  async init() {
    await Promise.all([
      this.mobs.init(),
      ...["whale_gun", "boom_whale", "mini_turret", "think_ray"].map(async (n) =>
        this.weapons.set(n, await texture("/assets/orbit/" + n + ".png")),
      ),
    ]);
  }
  private floor(
    x: number,
    z: number,
    w: number,
    h: number,
    map: T.Texture | null,
    c: number,
    a = 1,
    order = 15,
  ) {
    let m = this.floors[this.fi++];
    if (!m) {
      m = new T.Mesh(
        this.plane,
        new T.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false }),
      );
      this.scene.add(m);
      this.floors.push(m);
    }
    if (!map !== !m.material.map) m.material.needsUpdate = true;
    m.material.map = map;
    m.material.color.setHex(c);
    m.material.opacity = a;
    m.visible = true;
    m.position.set(x, 0, z);
    m.rotation.set(-Math.PI / 2, 0, 0);
    m.scale.set(w, h, 1);
    m.renderOrder = order;
    return m;
  }
  private dot(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    map: T.Texture,
    c = 0xffffff,
    a = 1,
    order = 24,
  ) {
    let s = this.dots[this.di++];
    if (!s) {
      s = new T.Sprite(
        new T.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false }),
      );
      this.scene.add(s);
      this.dots.push(s);
    }
    s.material.map = map;
    s.material.rotation = 0;
    s.material.opacity = a;
    s.material.color.setHex(c);
    s.visible = true;
    s.position.set(x, y, z);
    s.scale.set(w, h, 1);
    s.renderOrder = order;
    return s;
  }
  private actor(
    x: number,
    z: number,
    height: number,
    name: string,
    t: number,
    right: boolean,
    flash = 0,
    squash = 1,
    order = 20,
  ) {
    let a = this.people[this.ni++];
    if (!a) {
      a = new HD2DSpriteActor(this.book);
      a.material.depthTest = false;
      this.people.push(a);
      this.scene.add(a);
    }
    let pink = 0;
    for (const [u, v] of stations) pink = Math.max(pink, 1 - Math.hypot(u - x, v - z) / 4);
    a.visible = true;
    a.position.set(x, 0.012, z);
    a.renderOrder = order;
    a.material.opacity = 1;
    a.material.rotation = 0;
    a.sample(name, t, height, right, flash, squash, pink);
    return a;
  }
  private line(
    x: number,
    z: number,
    ex: number,
    ez: number,
    w: number,
    color: number,
    alpha: number,
    order = 15,
  ) {
    const d = Math.hypot(ex - x, ez - z);
    const m = this.floor((x + ex) / 2, (z + ez) / 2, d, w, null, color, alpha, order);
    m.rotation.z = -Math.atan2(ez - z, ex - x);
    return m;
  }
  private label(str: string) {
    if (!this.marks.has(str)) {
      const tex = decal((g) => {
        g.fillStyle = "#fff9ce";
        g.strokeStyle = "#112042";
        g.lineWidth = 10;
        g.font = "900 54px system-ui";
        g.textAlign = "center";
        g.strokeText(str, 0, 19, 122);
        g.fillText(str, 0, 19, 122);
      });
      this.marks.set(str, tex);
    }
    return this.marks.get(str)!;
  }
  draw(f: RenderFrame, t: number, px: number, pz: number) {
    this.ni = this.fi = this.di = 0;
    const s = f.state,
      p = s.player,
      dt = f.alpha;
    if (this.run !== s.runId) {
      this.run = s.runId;
      this.stride = this.flightTime = 0;
      this.shots = [];
      this.hit.clear();
      this.fire.clear();
      this.mountFire.fill(-10);
      this.land.clear();
      this.impactTick.clear();
      this.meteors.clear();
      this.right = false;
      this.attack = this.movingShot = -Infinity;
      this.hurt = this.dash = this.splash = -1;
      this.jumping = false;
    }
    const push = (
      kind: string,
      x: number,
      z: number,
      radius: number,
      life: number,
      endX = 0,
      endZ = 0,
      label?: string,
    ) => this.shots.push({ kind, x, z, radius, life, endX, endZ, born: t, label });
    const clip = this.book.clips.get("attack")!.grid;
    const duration = clip.count / clip.fps;
    if (s.phase !== "paused") {
      if (p.moving || p.dashTicks) this.attack = -Infinity;
      if (p.moving && !p.dashTicks)
        this.stride +=
          Math.min(0.07, f.deltaMs / 1000) *
          Math.min(1.45, (Math.hypot(p.x - p.prevX, p.y - p.prevY) * 60) / 220);
      const ripple = (x: number, y: number, r: number, color: number, kind = "pulse") =>
        this.shots.push({
          x: X(x),
          z: Z(y),
          radius: r / UNIT,
          color,
          kind,
          life: 0.46,
          born: t,
          endX: 0,
          endZ: 0,
        });
      for (const e of f.events) {
        if (e.type === "emp_triggered") ripple(e.x, e.y, e.radius, 0x58ffff);
        if (e.type === "combat_drop_collected" && e.kind === "drop_bomb")
          ripple(e.x, e.y, e.bombRadius, 0xffb944);
        if (e.type === "shield_blocked") ripple(e.x, e.y, 82, 0x6bcbff);
        if (e.type === "boss_skill_triggered" && e.radius) {
          if (e.skill === "twin_meteor" && this.meteors.size) {
            for (const m of this.meteors.values()) ripple(m.x, m.y, m.r, 0xff99f7);
          } else ripple(e.x, e.y, e.radius, e.skill === "grok_slam" ? 0xff823e : 0xff99f7);
        }
        if (e.type === "boss_dashed" || (e.type === "boss_skill_triggered" && e.skill === "grok_wave")) {
          const e1 = s.enemies.find((a) => a.id === ("id" in e ? e.id : e.ownerId));
          if (e1?.enemyId === "grok_elite") ripple(e1.x, e1.y, 124, 0xff643b, "slash");
        }
        if (e.type === "obstacle_broken" || e.type === "gpt_phase_changed") ripple(e.x, e.y, 100, 0x53ffcb);
        if (e.type === "star_mine_detonated") ripple(e.x, e.y, 40, 0xff93e9);

        if (e.type === "player_hit") {
          this.hurt = t;
          push("digit", px + 0.66, pz, 2.45, 0.48, 0, 0, "−" + e.damage);
        }
        if (e.type === "enemy_hit") {
          this.hit.set(e.id, t);
          push(
            "digit",
            X(e.x) + (e.id % 2 ? 1 : -1) * (e.enemyId === "popup_bug" ? 0.61 : 0.34),
            Z(e.y),
            e.enemyId === "popup_bug" ? 1.48 : e.enemyId.includes("boss") ? 3 : 1.52,
            0.52,
            0,
            0,
            String(e.damage),
          );
        }
        if (e.type === "enemy_fired") this.fire.set(e.id, t);
        if (e.type === "weapon_fired") {
          this.mountFire[e.slot] = t;
          const dx = e.targetX - e.x,
            dz = e.targetY - e.y,
            l = Math.hypot(dx, dz);
          this.kickX[e.slot] = l ? dx / l : this.right ? 1 : -1;
          this.kickZ[e.slot] = l ? dz / l : 0;
          if (p.moving && !p.dashTicks) {
            this.aimX = this.kickX[e.slot]!;
            this.aimZ = this.kickZ[e.slot]!;
            this.movingShot = t;
          }
          if (e.weaponId !== "mini_turret") {
            if (p.moving || p.dashTicks) this.attack = -Infinity;
            // Group closely spaced volleys until the palm has opened.
            else if (t - this.attack >= duration * 0.625) this.attack = t;
          }
          if (e.weaponId === "think_ray") {
            if (e.volley)
              for (const a of e.volley.shots)
                push("ray", X(a.x), Z(a.y), 0.11, 0.17, X(a.targetX ?? e.targetX), Z(a.targetY ?? e.targetY));
            else push("ray", X(e.x), Z(e.y), 0.11, 0.17, X(e.targetX), Z(e.targetY));
          }
        }
        if (e.type === "explosion") push("splash", X(e.x), Z(e.y), e.radius / UNIT, 0.32);
      }
      if (p.dashTicks > 0 && !this.jumping) this.dash = t;
      // Resume the 16 fps loop on the next short dash. One-shots always restart.
      if (this.jumping && !p.dashTicks) this.flightTime += t - this.dash;
      this.jumping = p.dashTicks > 0;
      if ((p.moving || this.jumping) && t - this.splash > (this.jumping ? 0.027 : 0.11)) {
        this.splash = t;
        push("wake", px, pz, this.jumping ? 1.05 : 0.65, 0.39);
      }
      const dx = p.dashTicks ? p.dashDirX : p.x - p.prevX;
      if (Math.abs(dx) > 0.05) this.right = dx > 0;
    }
    for (const n of s.spawnMarkers) {
      const boss = ["gemini_twin", "grok_elite", "gpt_boss"].includes(n.enemyId),
        d = boss ? 2.3 : 1.04;
      this.floor(X(n.x), Z(n.y), d, d, this.cross, 0xffffff, 0.89);
      if (boss || n.summonerId)
        this.floor(
          X(n.x),
          Z(n.y),
          d * 1.45,
          d * 1.45,
          this.fx.rune,
          n.summonerId ? 0x66ffcf : 0xffbd71,
        ).rotation.z = t;
    }
    const twins = s.enemies.filter((e) => e.enemyId === "gemini_twin");
    if (twins.length === 2) {
      const [a, b] = twins;
      const x = X(mix(a!.prevX, a!.x, dt)),
        z = Z(mix(a!.prevY, a!.y, dt)),
        ex = X(mix(b!.prevX, b!.x, dt)),
        ez = Z(mix(b!.prevY, b!.y, dt));
      const armed = a!.action === "aim" || a!.action === "dash" || a!.phaseCharging;
      for (let j = 0; j < 14; j++) {
        const u = j / 14,
          v = (j + 0.68) / 14;
        this.line(
          mix(x, ex, u),
          mix(z, ez, u),
          mix(x, ex, v),
          mix(z, ez, v),
          armed ? 0.094 : 0.046,
          j < 7 ? 0xffce5c : 0xff8eee,
          armed ? 0.94 : 0.54,
          14,
        );
      }
      for (const sign of [-1, 1]) {
        const u = 0.5 + sign * ((t * 0.69) % 1) * 0.5;
        this.dot(
          mix(x, ex, u),
          0.12,
          mix(z, ez, u),
          0.34,
          0.34,
          this.fx.glint,
          sign < 0 ? 0xffdc68 : 0xff94ff,
          0.96,
          17,
        );
      }
    }

    this.meteors.clear();
    for (const a of s.telegraphs) {
      const x = X(a.x1),
        z = Z(a.y1),
        ex = X(a.x2),
        ez = Z(a.y2),
        w = a.width / UNIT;
      if (a.shape === "circle") {
        const meteor = a.kind === "twin_meteor",
          u = a.ticksLeft / a.ticksTotal;
        this.floor(x, z, w, w, this.fx.danger, 0xffffff, 1, 22);
        if (meteor) {
          this.meteors.set(a.id, { x: a.x1, y: a.y1, r: a.width / 2 });
          this.dot(x, 0.22 + u * 2.4, z, 0.78, 0.78, this.fx.glint, 0xff93e6, 0.94, 23);
        } else this.floor(x, z, w * 0.89, w * 0.89, this.fx.rune, 0xffae61, 0.9, 22).rotation.z = t;
        const d = w * u;
        this.floor(x, z, d, d, this.ring, 0xffe390);
      } else {
        const swap = a.kind === "gemini_swap",
          wall = a.kind === "gpt_wall";
        this.line(x, z, ex, ez, w, swap ? 0xff226e : 0xff3731, 0.38 + 0.08 * Math.sin(t * 24));
        const angle = Math.atan2(ez - z, ex - x),
          length = Math.hypot(ex - x, ez - z);
        for (const sign of [-1, 1]) {
          const u = sign * w * 0.5 * Math.sin(angle),
            v = -sign * w * 0.5 * Math.cos(angle);
          this.line(x + u, z + v, ex + u, ez + v, 0.124, 0x550d27, 0.9, 22);
          this.line(x + u, z + v, ex + u, ez + v, 0.064, wall ? 0xffbb68 : 0xff4e45, 1, 22);
        }
        for (const [u, v] of [
          [x, z],
          [ex, ez],
        ] as const)
          this.floor(u, v, w, w, this.fx.cap, 0xffffff, 1, 22).rotation.z =
            -angle + (u === x && v === z ? Math.PI : 0);
        if (swap || a.kind === "grok_dash") {
          this.line(x, z, ex, ez, 0.06, 0xffdf9d, 0.91, 18);
          const count = Math.max(1, Math.floor(length / 1.08));
          for (let j = 0; j < count; j++) {
            const v = (j + 0.5) / count;
            this.floor(
              mix(x, ex, v),
              mix(z, ez, v),
              0.62,
              0.62,
              this.fx.arrow,
              swap ? (v < 0.5 ? 0xffe361 : 0xff95ff) : 0xfff0bc,
              1,
              22,
            ).rotation.z = -angle + (swap && v > 0.5 ? Math.PI : 0);
          }
        }
        if (a.sweepAngleRad)
          for (let i = 1; i <= 24; i++) {
            const b = angle + (a.sweepAngleRad * i) / 24;
            const u = x + length * Math.cos(b),
              v = z + length * Math.sin(b),
              prev = b - a.sweepAngleRad / 24;
            this.line(
              x,
              z,
              u,
              v,
              i === 24 ? 0.13 : 0.06,
              i === 24 ? 0xffdc70 : 0xff6551,
              i === 24 ? 0.91 : 0.36,
            );
            this.line(
              x + length * Math.cos(prev),
              z + length * Math.sin(prev),
              u,
              v,
              0.091,
              0xff8747,
              0.94,
              22,
            );
            if (i % 6 === 0) {
              const arc = b - (a.sweepAngleRad * a.ticksLeft) / a.ticksTotal / 4;
              this.floor(
                x + (length - 0.42) * Math.cos(arc),
                z + (length - 0.42) * Math.sin(arc),
                0.61,
                0.61,
                this.fx.arrow,
                0xffc66e,
                1,
                22,
              ).rotation.z = -arc - (Math.sign(a.sweepAngleRad) * Math.PI) / 2;
            }
          }
      }
    }
    let shieldCount = 0;
    for (const w of s.obstacles ?? []) {
      const x = X(w.x1),
        z = Z(w.y1),
        ex = X(w.x2),
        ez = Z(w.y2),
        width = (2 * w.radius) / UNIT;
      const length = Math.hypot(ex - x, ez - z),
        angle = Math.atan2(ez - z, ex - x);
      const hot = !!w.detonateTicks,
        tint = hot ? 0xff634a : 0x55ffba;
      const height = 1.33 + (0.2 * w.hp) / w.maxHp;
      let wall = this.shields[shieldCount++];
      if (!wall) {
        wall = new T.Mesh(
          this.shieldGeometry,
          new T.MeshBasicMaterial({
            map: this.fx.honey,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            fog: false,
          }),
        );
        wall.renderOrder = 18;
        this.shields.push(wall);
        this.scene.add(wall);
      }
      wall.visible = true;
      wall.material.color.setHex(tint);
      wall.material.opacity = hot ? 0.86 + 0.13 * Math.sin(32 * t) : 0.82;
      wall.scale.set(length, height, width);
      wall.rotation.y = -angle;
      wall.position.set((x + ex) / 2, height / 2, (z + ez) / 2);
      for (const side of [-1, 1]) {
        const dx = (Math.sin(angle) * side * width) / 2,
          dz = (-Math.cos(angle) * side * width) / 2;
        this.line(x + dx, z + dz, ex + dx, ez + dz, 0.065, tint, 1, 22);
      }
      for (const [u, v] of [
        [x, z],
        [ex, ez],
      ] as const) {
        const cap = this.floor(u, v, 0.14, height, this.fx.beam, tint, 1, 19);
        cap.rotation.set(0, -angle, 0);
        cap.material.side = T.DoubleSide;
        cap.material.forceSinglePass = true;
        cap.position.y = height / 2;
        this.dot(u, height, v, 0.29, 0.29, this.fx.hex, tint, 0.98, 19);
      }
      this.line(x, z, ex, ez, 0.063, 0xcffff1, 1, 19).position.y = height;
      this.line(x, z, ex, ez, width, hot ? 0xff4635 : 0x134b59, 0.94);
      this.line(x, z, ex, ez, width * 0.53, w.detonateTicks ? 0xffcc74 : 0x8beaff, 0.92);
      for (const [u, v] of [
        [x, z],
        [ex, ez],
      ] as const)
        this.floor(u, v, width, width, this.ring, 0xc6ffff);
    }
    for (let i = shieldCount; i < this.shields.length; i++) this.shields[i]!.visible = false;
    for (const b of s.beams ?? []) {
      const x = X(b.x),
        z = Z(b.y),
        u = x + (b.length / UNIT) * Math.cos(b.angle),
        v = z + (b.length / UNIT) * Math.sin(b.angle);
      for (const [a, c] of [
        [x, z],
        [u, v],
      ] as const)
        this.floor(a, c, b.width / UNIT, b.width / UNIT, this.fx.danger, 0xffffff, 1, 23);
      this.line(x, z, u, v, b.width / UNIT, 0xff294c, 1, 23);
      this.line(x, z, u, v, (b.width / UNIT) * 0.35, 0xfff1b1, 1, 24);
    }
    for (const n of s.starMines ?? []) {
      const x = X(n.x),
        z = Z(n.y),
        d = (2 * n.radius) / UNIT;
      this.floor(x, z, d, d, this.fx.danger, 0xffffff, 1, 22);
      this.dot(x, 0.08, z, d * 0.91, d * 0.91, this.fx.star, 0xff87e4, 1, 23);
      for (const sign of [-1, 1])
        this.floor(
          x + sign * n.normalX * (d / 2 + 0.2),
          z + sign * n.normalY * (d / 2 + 0.2),
          0.32,
          0.32,
          this.fx.arrow,
          0xff99c1,
          1,
          22,
        ).rotation.z = -Math.atan2(sign * n.normalY, sign * n.normalX);
    }
    this.progress.visible = false;
    const node = s.dataNode;
    if (node) {
      const w = (node.radius * 2) / UNIT,
        x = X(node.x),
        z = Z(node.y);
      this.floor(x, z, w, w, this.ring, node.state === "warning" ? 0xffcc71 : 0x80fff2);
      const c =
        node.state === "warning" || node.decaying ? 0xffbf62 : node.playerInside ? 0x74ffaa : 0x62dcff;
      this.progress.visible = true;
      this.progress.position.set(x, 0, z);
      this.progress.scale.set(w, w, 1);
      this.progress.geometry.setDrawRange(0, 6 * Math.round(128 * node.progress));
      this.floor(x, z, w, w, this.glow, c, 0.29 + 0.1 * Math.cos(5 * t));
      this.floor(x, z, w * 0.87, w * 0.87, this.fx.rune, c, 0.85).rotation.z = t * 0.35;
      const h = 0.9 + 2.45 * node.progress;
      this.dot(x, h * 0.5, z, 0.97, h, this.fx.beam, c, 0.84, 18);
      this.dot(x, h, z, 0.51, 0.51, this.gem, c, 1, 18).material.rotation = Math.PI / 4;
    }
    for (const a of [...s.pickups, ...(s.combatDrops ?? [])]) {
      const w = a.kind === "gold" ? 0.32 : a.kind === "xp" ? 0.235 : 0.58;
      const x = X(a.x),
        z = Z(a.y);
      this.dot(
        x,
        0.12,
        z,
        w,
        w,
        this.gem,
        a.kind === "gold"
          ? 0xffbe35
          : a.kind === "xp"
            ? 0x4dffed
            : a.kind === "drop_heal"
              ? 0x73ff86
              : a.kind === "drop_bomb"
                ? 0xff8252
                : 0x82b2ff,
        1,
        17,
      );
      if ("ticksLeft" in a) {
        const c = a.kind === "drop_heal" ? 0x61ff97 : a.kind === "drop_bomb" ? 0xff7c36 : 0x81c8ff;
        const u = 0.69 + 0.25 * Math.cos(t * (a.ticksLeft <= 120 ? 21 : 5));
        this.floor(x, z, 1.48, 1.48, this.glow, c, u, 16);
        this.floor(x, z, 1.07, 1.07, this.fx.rune, c, u, 16).rotation.z = t;
        this.dot(x, 0.57, z, 0.47, 1.08, this.fx.beam, c, u * 0.66, 16);
      }
      if (w > 0.5)
        this.dot(
          x,
          0.15,
          z,
          0.63,
          0.63,
          this.label(a.kind === "drop_heal" ? "+" : a.kind === "drop_bomb" ? "!" : "◇"),
          0xffffff,
          1,
          18,
        );
    }
    this.mobs.begin();
    for (const e of s.enemies) {
      const x = X(mix(e.prevX, e.x, dt)),
        z = Z(mix(e.prevY, e.y, dt));
      const hit = t - (this.hit.get(e.id) ?? -1),
        fire = t - (this.fire.get(e.id) ?? -1);
      let key = "",
        h = 1,
        squash = 1;
      const dx = px - x,
        dz = pz - z,
        d = Math.hypot(dx, dz) || 1;
      switch (e.enemyId) {
        case "fat_slime": {
          let aim = 0,
            rest = -1;
          if (e.slam && e.action === "aim") {
            this.impactTick.set(e.id, s.tick + e.actionTicks);
            aim = 1 - e.actionTicks / e.slam.aimTicks;
            const w = (e.slam.radius * 2) / UNIT;
            this.floor(x, z, w, w, this.alert, 0xffffff);
            this.floor(x, z, w * aim, w * aim, this.ring, 0xffde73);
            squash = crush(aim, -1);
          } else if (
            e.action === "rest" &&
            (e.slam || this.land.has(e.id) || s.tick >= (this.impactTick.get(e.id) ?? Infinity))
          ) {
            // A boss can interrupt wind-up and force rest without a slam.
            if (!this.land.has(e.id)) {
              this.land.set(e.id, t);
              push("splash", x, z, 1.7, 0.37);
            }
            rest = t - this.land.get(e.id)!;
            squash = crush(0, rest);
          } else {
            this.land.delete(e.id);
            this.impactTick.delete(e.id);
            squash = 1 + 0.069 * Math.sin(t * 8 + e.id);
          }
          this.floor(x, z, 2.18 / Math.sqrt(squash), 1.74, this.glow, 0x16072b, 0.96, 12);
          this.mobs.gel(x, z, t, e.id, hit, squash, aim, rest, dx / d, dz / d);
          continue;
        }
        case "popup_bug":
          this.floor(x, z, 1.74, 1.24, this.glow, 0x00102a, 0.96, 12);
          this.mobs.bug(x, z, t, e.id, hit, d < 1.6, dx / d, dz / d);
          continue;
        case "ad_turret": {
          const charge = Math.max(clamp(1 - e.shotCooldownTicks / 18), Math.exp(-fire * 21));
          this.floor(x, z, 1.94, 1.87, this.glow, 0x00102a, 0.98, 12);
          this.mobs.turret(x, z, t, hit, fire, charge, heading(dx, dz));
          const glow = fire < 0.12 ? 1 - fire / 0.12 : charge * 0.6;
          if (glow > 0) {
            const reach = 0.46 - recoil(fire);
            this.dot(
              x + (dx / d) * reach,
              0.85 - 0.12 * charge,
              z + (dz / d) * reach,
              0.64 + 0.64 * glow,
              0.64 + 0.64 * glow,
              this.glow,
              0xffc044,
              glow,
              21,
            );
          }
          continue;
        }
        case "grok_elite":
          key = "grok_" + (e.action === "move" ? "stand" : e.action) + "0";
          h = e.action === "dash" ? 1.9 : 3.65;
          break;
        case "gemini_twin":
          key =
            "gemini_" +
            (e.bossIndex ? "pink_" : "gold_") +
            (e.action === "dash" ? "dash" : e.action === "aim" ? "aim" : "stand") +
            "0";
          h = e.action === "dash" ? 1.82 : 3.12;
          break;
        case "gpt_boss":
          key =
            "gpt_" +
            (fire < 0.2 ? "fire" : e.action === "aim" ? "charge" : e.hp < e.maxHp / 2 ? "rage" : "stand") +
            "0";
          h = 3.77;
          break;
      }
      const ratio = (cast as Record<string, number[]>)[key]![1]!;
      const boss = h > 1.7;
      if (boss) {
        const tint =
          e.enemyId === "gpt_boss"
            ? 0x63ffc8
            : e.enemyId === "gemini_twin"
              ? e.bossIndex
                ? 0xff71e5
                : 0xffcf48
              : 0xff6345;
        const bright = e.phaseCharging || e.invulnerable || e.action === "aim";
        this.floor(x, z, 4, 4, this.glow, tint, bright ? 0.75 : 0.39, 13);
        this.floor(x, z, 3.32, 3.32, this.fx.rune, tint, 0.97, 16).rotation.z = t * (bright ? 1.6 : 0.46);
        if (e.enemyId === "gemini_twin") {
          const count = e.bossPhase === "burnout" ? 0 : bright ? 6 : 3;
          for (let j = 0; j < count; j++) {
            const a = (j * tau) / count + t * (e.bossIndex ? 1 : -1);
            this.dot(
              x + 1.41 * Math.cos(a),
              0.4 + 0.18 * Math.sin(t * 4 + j),
              z + 1.41 * Math.sin(a),
              0.35,
              0.35,
              this.fx.glint,
              tint,
              0.95,
              18,
            );
          }
          if (e.action === "dash") this.line(x, z, x - e.dirX * 2.1, z - e.dirY * 2.1, 1.1, tint, 0.58, 18);
        } else if (e.enemyId === "gpt_boss") {
          this.floor(x, z, 4.14, 4.14, this.fx.hex, 0xffffff, 0.81, 16).rotation.z = t * 0.3;
          for (let j = 0; j < 6; j++) {
            const a = t * 0.48 + (j * tau) / 6;
            this.dot(
              x + Math.cos(a) * 1.89,
              0.72 + 0.16 * Math.sin(t * 3 + j),
              z + Math.sin(a) * 1.89,
              0.82,
              0.82,
              this.fx.hex,
              0xffffff,
              bright ? 1 : 0.79,
              18,
            );
          }
          if (fire < 0.3 || (e.shotCooldownTicks < 16 && e.action === "move"))
            this.dot(x, 0.55, z, 1.54, 1.54, this.fx.hex, 0xffffff, 0.96, 22).material.rotation = t * 3;
        } else if (e.action === "dash" || e.bossSkill === "grok_slam" || e.bossSkill === "grok_wave") {
          this.floor(x, z, 5.25, 5.25, this.fx.arc, 0xffffff, 0.98, 22).rotation.z =
            -Math.atan2(e.dirY, e.dirX) + Math.sin(t * 15) * 0.39;
        }

        this.floor(x, z, 2.7, 2.7, this.ring, e.invulnerable ? 0xffde66 : tint, 0.8);
        squash = 1 + 0.023 * Math.sin(t * 3.6 + e.id);
      }
      this.floor(x, z, h * 2.01, h * 1.04, this.glow, 0x001022, 0.96, 12);
      const a = this.actor(x, z, h * ratio, key, 0, px < x, hit < 0.087 ? 0.52 : 0, squash);
      if (z > pz && z - pz < h * 1.4 && Math.abs(x - px) < h * 0.68) a.material.opacity = 0.53;
    }
    this.mobs.end();
    const dash = this.jumping,
      moving = p.moving,
      age = t - this.attack,
      shotAge = t - this.movingShot;
    const action = dash
      ? "dash"
      : t - this.hurt < 0.205
        ? "hit"
        : moving
          ? "run"
          : age < duration
            ? "attack"
            : "idle";
    const clock =
      action === "dash"
        ? t - this.dash + (this.book.clips.get("dash")!.grid.loop ? this.flightTime : 0)
        : action === "hit"
          ? t - this.hurt
          : moving
            ? this.stride
            : action === "attack"
              ? age
              : t;
    const lift = dash ? Math.sin(Math.PI * clamp((t - this.dash) / 0.18)) : 0;
    this.floor(px, pz, dash ? 3.68 : 2.33, 1.16, this.glow, 0x00142f, dash ? 0.72 - 0.18 * lift : 0.94, 12);
    this.floor(px, pz, 1.33, 1.33, this.ring, 0x95fbff, 0.49);
    const hero = this.actor(
      px,
      pz,
      3.06,
      action,
      clock,
      this.right,
      hurtFlash(f),
      dash ? 1 : 1 - 0.055 * Math.exp(-Math.max(0, t - this.dash - 0.18) * 22),
      21,
    );
    if (action === "run" && shotAge < 0.16) {
      const u = shotAge / 0.16,
        k = (1 - u) * (1 - u),
        lean = Math.max(0, 1 - shotAge / 0.06);
      hero.material.rotation = -(this.right ? 1 : -1) * 0.051 * lean;
      hero.edge(0.72 * lean);
      const x = px + this.aimX * (0.95 + 0.41 * u),
        z = pz + this.aimZ * (0.95 + 0.41 * u);
      this.floor(x, z, 1.44 + u, 1.44 + u, this.fx.rune, 0x68faff, 1 - u, 18).rotation.z = t * 4;
      this.dot(
        x,
        0.89,
        z,
        1.02 + 0.65 * u,
        1.02 + 0.65 * u,
        this.fx.rune,
        0x86faff,
        0.85 * (1 - u),
        22,
      ).material.rotation = -u * 1.3;
      for (let i = -2; i <= 2; i++) {
        const a = Math.atan2(this.aimZ, this.aimX) + i * 0.32;
        this.dot(
          x + Math.cos(a) * (0.33 + u * 0.85),
          0.76 + 0.3 * Math.sin(u * Math.PI),
          z + Math.sin(a) * (0.33 + u * 0.85),
          0.116,
          0.29,
          this.gem,
          0x9bffff,
          k,
          22,
        ).material.rotation = -a + Math.PI / 2;
      }
    }
    if (dash) hero.position.y += 0.035 + 0.105 * lift;
    this.floor(px, pz, (2 * p.radius) / UNIT, (2 * p.radius) / UNIT, this.ring, 0xffffff, 0.88, 22);
    if (p.shieldTicks || p.overclockTicks)
      this.dot(px, 1.09, pz, 2.75, 2.75, this.fx.hex, p.shieldTicks ? 0x91dbff : 0x80ffdb, 0.64, 20);
    if (p.empCharge && p.empMax && p.empCharge >= p.empMax * 0.75)
      this.floor(px, pz, 1.53, 1.53, this.fx.rune, 0x7dffff, 0.75, 18).rotation.z = t * 2;
    for (const a of [...(s.weaponMounts ?? []), ...s.turrets]) {
      const map = this.weapons.get("weaponId" in a ? a.weaponId : "mini_turret")!;
      if (map) {
        const age = "weaponId" in a ? t - (this.mountFire[a.slot] ?? -10) : 10;
        const kick = recoil(age),
          x = X(a.x) - ("weaponId" in a ? this.kickX[a.slot]! : 0) * kick,
          z = Z(a.y) - ("weaponId" in a ? this.kickZ[a.slot]! : 0) * kick;
        if (age < 0.125) this.dot(x, 0.34, z, 1.17, 1.17, this.glow, 0x76ffff, 1 - age / 0.125, 21);
        this.dot(x, 0.34, z, 0.51, 0.51, map, 0xffffff, 0.97, 19);
      }
    }
    for (const q of s.projectiles) {
      const x = X(mix(q.prevX, q.x, dt)),
        z = Z(mix(q.prevY, q.y, dt)),
        enemy = q.faction === "enemy";
      const d = Math.max(enemy ? 0.38 : 0.32, (q.radius * 2) / UNIT),
        angle = Math.atan2(q.vy, q.vx);
      this.line(
        x,
        z,
        x - 0.68 * Math.cos(angle),
        z - 0.68 * Math.sin(angle),
        d * 0.42,
        enemy ? 0xff5b5f : 0xa2ffff,
        0.69,
        23,
      );
      if (enemy) {
        const tw = q.kind === "enemy_star",
          gpt = q.sourceEnemy === "gpt_boss",
          grok = q.sourceEnemy === "grok_elite";
        const scale = tw ? 1.78 : gpt ? 1.52 : 1.31;
        const orb = this.dot(
          x,
          0.04,
          z,
          d * scale,
          d * scale,
          tw ? this.fx.star : gpt ? this.fx.shard : this.orb,
          tw ? (q.id % 2 ? 0xffd377 : 0xffa6ff) : 0xffffff,
          1,
          30,
        );
        if (tw || gpt) orb.material.rotation = t * (tw ? 3 : 1.8);
        if (grok)
          this.dot(x, 0.04, z, d * 2.25, d * 2.25, this.fx.arc, 0xffffff, 1, 29).material.rotation = t * 11;
      } else {
        const boom = q.kind === "boomerang";
        const shot = this.actor(
          x,
          z,
          boom ? 0.85 : 0.92,
          boom ? "whales_boom_whale0" : "whales_whale_gun0",
          0,
          q.vx > 0,
          0,
          1,
          25,
        );
        shot.position.y = 0.052;
        shot.center.y = (11 + (boom ? 105 : 48)) / 256;
        shot.material.rotation = -Math.atan2(q.vy * 0.73, Math.abs(q.vx)) * (q.vx > 0 ? 1 : -1);
      }
    }
    this.shots = this.shots.filter((b) => t - b.born < b.life);
    for (const b of this.shots) {
      const u = (t - b.born) / b.life;
      if (b.kind === "pulse" || b.kind === "slash") {
        const d = b.radius * 2 * (1 - (1 - u) ** 3);
        this.floor(
          b.x,
          b.z,
          d,
          d,
          b.kind === "slash" ? this.fx.arc : this.ring,
          b.color!,
          1 - u * u,
          22,
        ).rotation.z = -u * 4;
        this.floor(b.x, b.z, d * 0.83, d * 0.83, this.fx.rune, b.color!, 1 - u, 18).rotation.z = u * 2;
      } else if (b.kind === "digit")
        this.dot(b.x, b.radius + u * 0.86, b.z, 0.89, 0.89, this.label(b.label!), 0xffffff, 1 - u * u, 31);
      else if (b.kind === "ray") {
        this.line(b.x, b.z, b.endX, b.endZ, 0.19, 0x45ebff, 1 - u, 26);
        this.line(b.x, b.z, b.endX, b.endZ, 0.065, 0xffffff, 1 - u, 27);
      } else {
        const d = (0.31 + u) * b.radius;
        this.floor(b.x, b.z, d * 2, d * 2, this.ring, 0xc9ffff, 0.87 * (1 - u), 16);
        for (let i = 0; i < 6; i++) {
          const v = (i * tau) / 6 + b.born;
          this.dot(
            b.x + d * Math.cos(v),
            u * (1 - u) * 1.94,
            b.z + d * Math.sin(v),
            0.093,
            0.15,
            this.gem,
            0xbaffff,
            1 - u,
            22,
          );
        }
      }
    }
    for (let i = this.fi; i < this.floors.length; i++) this.floors[i]!.visible = false;
    for (let i = this.ni; i < this.people.length; i++) this.people[i]!.visible = false;
    for (let i = this.di; i < this.dots.length; i++) this.dots[i]!.visible = false;
  }
  dispose() {
    this.mobs.dispose();
    this.shieldGeometry.dispose();
    for (const a of this.people) a.dispose();
    for (const t of [
      this.ring,
      this.alert,
      this.orb,
      this.gem,
      this.cross,
      ...Object.values(this.fx),
      ...this.marks.values(),
      ...this.weapons.values(),
    ])
      t.dispose();
  }
}
