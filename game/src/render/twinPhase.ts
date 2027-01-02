import { Graphics } from "pixi.js";
import type { DeepReadonly, EnemyState } from "../contract/types";

const TAU = 2 * Math.PI;
const GOLD = 0xffd675,
  VIOLET = 0xd798ff;
export function exhausted(e: DeepReadonly<EnemyState>) {
  return e.bossPhase === "burnout" || (e.bossPhase == null && (e.damageTakenMul ?? 1) > 1);
}

/** 每个席位一份。阶段计时取快照，切换事件只负责短脉冲。 */
export class TwinPhase {
  readonly view = new Graphics();
  private pulse = 0;

  /** 星弹本身保留白芯红边，发射端用金扇面或紫环显示分工。 */
  volley(e: DeepReadonly<EnemyState>, paired: boolean, aim: number, fired: boolean) {
    const purple = e.bossIndex === 1;
    const ring = paired && purple;
    const count = !paired ? 5 : ring ? 6 : 7;
    const step = ring ? Math.PI / 3 : 14 * Math.PI / 180;
    const start = ring ? ((e.ringRotationStep ?? 0) - Number(fired)) * Math.PI / 6 : aim - step * (count - 1) / 2;
    for (let i=0; i<count; i++) {
      const a = start + step*i, c=Math.cos(a), s=Math.sin(a);
      this.view.moveTo(c*39,s*39).lineTo(c*51,s*51)
        .stroke({color:purple ? VIOLET : GOLD, width:3, cap:"round"});
    }
  }

  reset() {
    this.pulse = 0;
    this.view.clear().visible = false;
  }

  update(e: DeepReadonly<EnemyState>, dt: number, changed: boolean) {
    this.pulse = changed ? 1 : Math.max(0, this.pulse - dt / 360);
    const g = this.view.clear();
    const god = e.bossPhase === "god" || e.invulnerable;
    const tired = exhausted(e);
    g.visible = !!(god || tired || e.phaseCharging || this.pulse);
    if (!g.visible) return;
    const ticks = e.bossPhaseTicks ?? 0;
    const left = ticks / Math.max(1, e.bossPhaseTotal ?? ticks);
    if (this.pulse)
      g.circle(0, -27, 94 - 40 * this.pulse).stroke({ color: god ? GOLD : 0xacefff, width: 4, alpha: 0.55 * this.pulse });
    if (tired) {
      for (let i = 0; i < 4; i++) {
        const t = 1 - ((ticks / 54 + i / 4) % 1);
        const x = 9 * Math.sin(6 * t + i * 2),
          y = -73 - t * 36;
        g.circle(x, y, 3 + t * 6).fill({ color: 0xffffff, alpha: 0.65 * (1 - t) });
      }
      g.ellipse(0, -83, 24, 6).stroke({ width: 2, color: 0xa5f3fc, alpha: 0.8 });
      for (let i = 0; i < 3; i++) {
        const a = (i * TAU) / 3 + ticks * 0.08;
        g.circle(24 * Math.cos(a), -83 + 6 * Math.sin(a), 3).fill(GOLD);
      }
    } else if (god || e.phaseCharging) {
      const y = e.action === "dash" ? 0 : -31;
      const r = god ? 79 : 76 + 24 * left;
      if (god) {
        g.circle(0, y, r).fill({ color: VIOLET, alpha: 0.065 }).stroke({ color: GOLD, width: 2, alpha: 0.46 });
        g.circle(0, y, r - 5).stroke({ color: VIOLET, width: 3, alpha: 0.35 });
      }
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8 + ticks * 0.013;
        const d = god ? r : r * (0.35 + 0.65 * ((ticks / 28 + i / 8) % 1));
        const x = d * Math.cos(a),
          sy = y + d * Math.sin(a);
        const k = 4 + 2 * Math.sin(a * 4 + ticks * 0.08);
        g.poly([
          x,
          sy - k,
          x + 1,
          sy - 1,
          x + k,
          sy,
          x + 1,
          sy + 1,
          x,
          sy + k,
          x - 1,
          sy + 1,
          x - k,
          sy,
          x - 1,
          sy - 1,
        ]).fill({ color: i % 2 ? VIOLET : GOLD, alpha: 0.8 });
      }
      if (god && left > 0)
        g.moveTo(0, y - r)
          .arc(0, y, r, -TAU / 4, TAU * (left - 0.25))
          .stroke({ color: VIOLET, width: 2, alpha: 0.64 });
    }
  }
}
