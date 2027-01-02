import { shotKey } from "./volley";
import type { DeepReadonly, GameState, RenderFrame } from "../contract/types";
import { bodyEdge } from "./launch";
import type { PartAtlas } from "./partAtlas";
import { Pieces } from "./pieces";
import type { Shots } from "./shots";
import { bossImpact } from "./visualModel";

export const MAX_SURGE = 192;
const MAX_LOW = 32;

/** 射线命中、水爆、炮台水弹命中和受伤。low 画在怪下面，自己画在最上层的水花里。 */
export class SurgeFx extends Pieces {
  readonly low: Pieces;
  private runId = -1;

  constructor(
    atlas: PartAtlas,
    private readonly shots: Shots,
  ) {
    super(atlas, MAX_SURGE);
    this.low = new Pieces(atlas, MAX_LOW);
  }

  play({ state, events, deltaMs }: DeepReadonly<RenderFrame>, bodyX: number, bodyY: number) {
    let start = events.length - 1;
    while (start >= 0 && events[start]!.type !== "run_started") start--;
    if (state.runId !== this.runId || start >= 0) {
      this.reset();
      this.low.reset();
      this.runId = state.runId;
    }
    this.base.x = bodyX;
    this.base.y = bodyY;
    const dt = state.phase === "paused" ? 0 : Math.min(50, Math.max(0, deltaMs));
    this.update(dt);
    this.low.update(dt);
    /** 本帧被射线直接打中的点，爆破波及的不套环。 */
    const aimed: { x: number; y: number; key?: string; targetId?: number | null }[] = [];
    for (const e of events.slice(start + 1)) {
      if (e.type !== "weapon_fired" || e.weaponId !== "think_ray") continue;
      if (!e.volley) aimed.push({ x: e.targetX, y: e.targetY });
      else for (const s of e.volley.shots) {
        if (s.kind !== "ray") continue;
        aimed.push({ x: s.targetX ?? e.targetX, y: s.targetY ?? e.targetY, targetId: s.targetId,
          key: shotKey({ slot: e.slot, volleyId: e.volley.volleyId, shotIndex: s.shotIndex }) });
      }
    }
    for (const e of events.slice(start + 1)) {
      if (e.type === "explosion") this.burst(e.x, e.y, e.radius);
      else if (e.type === "player_hit") this.hurt(state);
      else if (e.type === "enemy_hit" && e.weaponId === "think_ray") {
        const radius = state.enemies.find((m) => m.id === e.id)?.radius ?? 18;
        const front = bossImpact(e, radius, bodyX, bodyY);
        if (front) this.splat(front.x, front.y, Math.atan2(e.y - bodyY, e.x - bodyX), 0.9);
        else if (aimed.some(p => (!e.shot || p.key === shotKey(e.shot)) && (p.targetId != null ? p.targetId === e.id : p.x === e.x && p.y === e.y))) this.hoop(e.x, e.y, radius, e.id);
        else this.splat(e.x, e.y, Math.atan2(e.y - bodyY, e.x - bodyX), 0.6);
      } else if (e.type === "enemy_hit" && e.weaponId === "mini_turret") {
        const angle = this.shots.impact("turret_shot", e.x, e.y, e.shot) ?? 0;
        const front = bossImpact(e, state.enemies.find((m) => m.id === e.id)?.radius ?? 18, bodyX, bodyY);
        this.splat(front?.x ?? e.x - Math.cos(angle) * 9, front?.y ?? e.y - Math.sin(angle) * 9, angle, 0.5);
      }
    }
  }

  /** 水环从外面套上来，收紧到贴身。 */
  private hoop(x: number, y: number, radius: number, seed: number) {
    const size = (radius + 7) / 18;
    this.add("hoop", { x, y, angle: seed * 1.7, spin: 7, from: 1.5 * size, to: size, life: 270, fade: 0.65 });
  }

  /** 圆边始终等于事件给的半径，不做放大动画，免得看错范围。 */
  private burst(x: number, y: number, radius: number) {
    this.low.add("burst", { x, y, from: radius / 70, to: radius / 70, life: 280, alpha: 0.66, fade: 0.35 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      this.add("drop", {
        x: x + Math.cos(a) * 16, y: y + Math.sin(a) * 16, vx: Math.cos(a) * 230, vy: Math.sin(a) * 230 - 40, gravity: 320,
        from: 1.4, to: 0.7, life: 300, fade: 0.6,
      });
    }
  }

  /** 小水点。 */
  private splat(x: number, y: number, angle: number, size: number) {
    this.add("spray", {
      x, y, vx: Math.cos(angle) * 40, vy: Math.sin(angle) * 40, angle: angle + 0.5, from: 0.5 * size, to: 1.1 * size, life: 200, fade: 0.45,
    });
    const back = angle + Math.PI;
    for (const side of [-0.7, 0.7])
      this.add("drop", {
        x, y, vx: Math.cos(back + side) * 120, vy: Math.sin(back + side) * 120, gravity: 300, from: 1.3 * size, to: size, life: 220, fade: 0.6,
      });
  }

  /** 撞击星贴在挨打那一侧的身体外缘，不盖判定点，水珠往外溅。 */
  private hurt(state: DeepReadonly<GameState>) {
    const { knockbackDirX: kx, knockbackDirY: ky, facingX } = state.player;
    const angle = kx || ky ? Math.atan2(-ky, -kx) : facingX < 0 ? Math.PI : 0;
    const cos = Math.cos(angle),
      sin = Math.sin(angle),
      at = bodyEdge(angle) + 2;
    for (const side of [-1, 1]) {
      const a = angle + side * 0.95;
      this.add("spray", {
        x: cos * at, y: sin * at, vx: Math.cos(a) * 190, vy: Math.sin(a) * 190, angle: a + 0.6, from: 0.4, to: 0.85, delay: 45, life: 280, fade: 0.5, pinned: true,
      });
    }
    for (let i = 0; i < 6; i++) {
      const a = angle + (i - 2.5) * 0.42,
        v = 200 + (i % 3) * 55;
      this.add("drop", {
        x: cos * at, y: sin * at, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, drag: 5, gravity: 520, from: 1.6, to: 1, delay: 30, life: 360, fade: 0.7, pinned: true,
      });
    }
    this.add("impact", { x: cos * at, y: sin * at, angle: angle * 0.3, spin: 0.8, from: 0.95, to: 1.55, life: 230, fade: 0.6, pinned: true });
  }
}
