import type { RenderFrame } from "../contract/types";

export function nearDanger({ state, alpha }: RenderFrame, x: number, y: number) {
  const r = state.player.radius;
  for (const shot of state.projectiles) {
    if (shot.faction !== "enemy") continue;
    const dx = shot.prevX + (shot.x - shot.prevX) * alpha - x;
    const dy = shot.prevY + (shot.y - shot.prevY) * alpha - y;
    if (dx * dx + dy * dy <= (80 + r + shot.radius) ** 2) return true;
  }
  for (const e of state.enemies) {
    const dx = e.prevX + (e.x - e.prevX) * alpha - x;
    const dy = e.prevY + (e.y - e.prevY) * alpha - y;
    if (dx * dx + dy * dy <= (40 + r + e.radius) ** 2) return true;
  }
  for (const b of state.beams ?? []) {
    const c = Math.cos(b.angle), s = Math.sin(b.angle);
    const d = Math.max(0, Math.min(b.length, (x-b.x)*c + (y-b.y)*s));
    if (Math.hypot(x-b.x-d*c, y-b.y-d*s) <= 20 + r + b.width/2) return true;
  }
  for (const mine of state.starMines ?? [])
    if (Math.hypot(x-mine.x, y-mine.y) <= 20 + r + mine.radius) return true;
  for (const t of state.telegraphs) {
    if (t.kind === "gpt_wall") continue; // 落墙只推开，无伤害。
    const vx = t.x2 - t.x1,
      vy = t.y2 - t.y1;
    const u = Math.max(0, Math.min(1, ((x - t.x1) * vx + (y - t.y1) * vy) / (vx * vx + vy * vy || 1)));
    if ((x - t.x1 - u * vx) ** 2 + (y - t.y1 - u * vy) ** 2 <= (20 + r + t.width / 2) ** 2) return true;
  }
  return false;
}

export class Danger {
  amount = 0;
  private hold = 0;
  private runId = -1;

  update(frame: RenderFrame, x: number, y: number) {
    if (frame.state.runId !== this.runId || frame.events.some((e) => e.type === "run_started")) {
      this.amount = this.hold = 0;
      this.runId = frame.state.runId;
    }
    if (frame.state.phase === "paused") return;
    const dt = Math.min(50, Math.max(0, frame.deltaMs));
    this.hold = Math.max(0, this.hold - dt);
    if (frame.events.some((e) => e.type === "player_hit" || e.type === "shield_blocked")) this.hold = 650;
    if (nearDanger(frame, x, y)) this.hold = Math.max(150, this.hold);
    this.amount = Math.max(0, Math.min(1, this.amount + (this.hold > 0 ? dt / 80 : -dt / 250)));
  }
}
