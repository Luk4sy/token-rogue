import { Graphics } from "pixi.js";
import type { CombatDropKind, GameEvent, RenderFrame } from "../contract/types";

const TAU = Math.PI * 2;
const colors = { drop_heal: 0x34d399, drop_shield: 0x38bdf8, drop_bomb: 0xf59e0b };
const ice = colors.drop_shield,
  white = 0xe0fbff;

function hex(g: Graphics, x: number, y: number, r: number) {
  const w = (r * Math.sqrt(3)) / 2,
    h = r / 2;
  return g.poly([x, y - r, x + w, y - h, x + w, y + h, x, y + r, x - w, y + h, x - w, y - h]);
}

export function dropAlpha(ticks: number) {
  // 倒计时自身作时钟，最后两秒闪烁周期逐渐缩短。
  if (ticks > 120) return 1;
  return 0.65 + 0.35 * Math.cos(0.72 * ticks - 0.0019 * ticks * ticks);
}

function icon(g: Graphics, kind: CombatDropKind, x: number, y: number, alpha: number) {
  const color = colors[kind];
  g.circle(x, y, 19).fill({ color, alpha: 0.16 * alpha });
  const body =
    kind === "drop_heal"
      ? g
          .moveTo(x, y - 16)
          .bezierCurveTo(x + 4, y - 10, x + 13, y - 3, x + 13, y + 3)
          .arc(x, y + 3, 13, 0, Math.PI)
          .bezierCurveTo(x - 13, y - 3, x - 4, y - 10, x, y - 16)
          .closePath()
      : kind === "drop_shield"
        ? hex(g, x, y, 16)
        : g.circle(x, y, 14);
  body.fill({ color: 0x06192d, alpha }).stroke({ color, width: 2.5, alpha });
  if (kind === "drop_heal") {
    g.rect(x - 8, y, 16, 5)
      .rect(x - 2.5, y - 5.5, 5, 16)
      .fill({ color, alpha });
  } else if (kind === "drop_shield") {
    g.poly([x - 7, y - 6, x, y - 9, x + 7, y - 6, x + 6, y + 3, x, y + 9, x - 6, y + 3]).fill({ color, alpha });
    g.moveTo(x, y - 6)
      .lineTo(x, y + 5)
      .stroke({ color: white, width: 1.8, alpha });
  } else {
    g.poly([x + 1, y - 11, x - 8, y + 2, x - 1, y + 2, x - 3, y + 11, x + 8, y - 3, x + 2, y - 3, x + 6, y - 11]).fill({
      color,
      alpha,
    });
  }
}

type Flash = {
  x: number;
  y: number;
  age: number;
  life: number;
  color: number;
  radius: number;
  kind: "emp" | "ring" | "break" | "burst" | "fade";
  drop?: CombatDropKind;
};

/** 快照负责可交互实体，短暂动画只记事件坐标，不保留引擎对象。 */
export class CombatFx {
  readonly drops = new Graphics();
  readonly shield = new Graphics();
  readonly waves = new Graphics();
  private run = -1;
  private flashes: Flash[] = [];

  private add(
    p: { x: number; y: number },
    kind: Flash["kind"],
    radius: number,
    color: number,
    life: number,
    drop?: CombatDropKind,
  ) {
    this.flashes.push({ x: p.x, y: p.y, kind, radius, color, age: 0, life, drop });
  }

  private react(e: GameEvent) {
    switch (e.type) {
      case "run_started":
      case "wave_started":
        this.flashes.length = 0;
        break;
      case "emp_triggered":
        this.add(e, "emp", e.radius, ice, 430);
        break;
      case "combat_drop_spawned":
        this.add(e, "ring", 33, colors[e.kind], 250);
        break;
      case "combat_drop_expired":
        if (e.reason === "wave_sweep") this.add(e, "fade", 0, colors[e.kind], 180, e.kind);
        break;
      case "combat_drop_collected":
        if (e.kind === "drop_bomb") {
          this.add(e, "burst", e.bombRadius ?? 220, colors.drop_bomb, 390);
          // v6 事件未附消弹半径，内圈按契约 160，独立于爆破外圈。
          this.add(e, "ring", 160, 0xfff1b3, 310);
        } else this.add(e, "ring", 58, e.kind === "drop_heal" && e.empChargeGained ? ice : colors[e.kind], 290);
        break;
      case "shield_blocked":
        this.add(e, "break", 64, ice, 300);
        break;
      case "grok_enraged":
        this.add(e, "ring", 95, 0xb91c3c, 360);
        break;
      case "star_mine_detonated":
        this.add(e, "burst", 34, 0xffb4cd, 175);
        break;
      case "boss_skill_triggered":
        if (e.skill === "grok_slam" || e.skill === "twin_meteor")
          this.add(e, "burst", e.radius ?? (e.skill === "grok_slam" ? 135 : 68), 0xff9e71, 260);
        if (e.skill === "gpt_summon") this.add(e, "ring", 92, 0x52e2b0, 400);
        break;
    }
  }

  update({ state, events, deltaMs, alpha }: RenderFrame, x: number, y: number) {
    const dt = state.phase === "paused" ? 0 : Math.min(50, Math.max(0, deltaMs));
    if (state.runId !== this.run) this.flashes.length = 0;
    this.run = state.runId;
    if (this.flashes.length) this.flashes = this.flashes.filter((f) => (f.age += dt) < f.life);
    for (const ev of events) this.react(ev);
    this.drops.clear();
    for (const drop of state.combatDrops ?? []) {
      const dx = drop.prevX + (drop.x - drop.prevX) * alpha,
        dy = drop.prevY + (drop.y - drop.prevY) * alpha;
      icon(this.drops, drop.kind, dx, dy, dropAlpha(drop.ticksLeft));
      const left = drop.ticksLeft / Math.max(1, drop.ticksTotal);
      if (left > 0)
        this.drops
          .moveTo(dx, dy - 19)
          .arc(dx, dy, 19, -TAU / 4, TAU * (left - 0.25))
          .stroke({ color: colors[drop.kind], width: 1.5 });
    }

    const ticks = state.player.shieldTicks ?? 0;
    const shield = this.shield.clear();
    if (ticks > 0) {
      const strength = 0.7 + 0.2 * Math.cos(ticks * (ticks <= 60 ? 0.45 : 0.08));
      hex(shield, x, y - 14, 58)
        .fill({ color: ice, alpha: 0.055 })
        .stroke({ width: 6, color: ice, alpha: 0.24 });
      hex(shield, x, y - 14, 58).stroke({ width: 2, color: 0x91eaff, alpha: strength });
    }
    this.waves.clear();
    for (const f of this.flashes) this.draw(f);
  }

  private draw({ x, y, kind, color, age, life, radius, drop }: Flash) {
    const t = age / life,
      alpha = 1 - t,
      r = radius * (1 - alpha ** 3);
    if (kind === "fade" && drop) {
      icon(this.drops, drop, x, y, alpha);
      return;
    }
    if (kind === "break") {
      for (let i = 0; i < 6; i++) {
        const a = (TAU * i) / 6,
          dx = Math.cos(a),
          dy = Math.sin(a),
          d = radius * (0.65 + t * 0.7);
        const cx = x + dx * d,
          cy = y - 14 + dy * d;
        this.shield
          .poly([cx - 15 * dy, cy + 15 * dx, cx + 9 * dx, cy + 9 * dy, cx + 15 * dy, cy - 15 * dx])
          .fill({ color, alpha: alpha * 0.65 })
          .stroke({ color: white, width: 2, alpha });
      }
      return;
    }
    const g = this.waves;
    g.circle(x, y, Math.max(2, r)).stroke({ color, width: kind === "ring" ? 3 : 7, alpha: alpha * 0.75 });
    if (kind === "ring") return;
    g.circle(x, y, radius).stroke({ color, width: 1.5, alpha: alpha * 0.8 });
    if (kind === "emp") {
      for (let i = 0; i <= 72; i++) {
        const a = (i * TAU) / 72,
          dist = Math.max(2, r - 6 + 6 * Math.sin(i * 7.6 + age * 0.09));
        const px = x + Math.cos(a) * dist,
          py = y + Math.sin(a) * dist;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath().stroke({ color: white, width: 2.5, alpha });
    } else {
      for (let i = 0; i < 12; i++) {
        const a = (i * TAU) / 12,
          dx = Math.cos(a),
          dy = Math.sin(a);
        g.moveTo(x + dx * r * 0.65, y + dy * r * 0.65).lineTo(x + dx * r, y + dy * r);
      }
      g.stroke({ width: 2.5, color, alpha });
    }
  }
}
