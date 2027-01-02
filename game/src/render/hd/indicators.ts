import * as T from "three";
import type { RenderFrame } from "../../contract/types";
import { X, Z } from "./camera";
type Marker = { x: number; y: number; angle: number; icon: string; color: string };
export function insetPoint(dx: number, dy: number, w: number, h: number, r: number) {
  const halfX = w / 2 - r,
    halfY = h / 2 - r;
  if (Math.abs(dx) <= w / 2 && Math.abs(dy) <= h / 2) return null;
  const k = Math.min(halfX / Math.abs(dx), halfY / Math.abs(dy));
  if (!Number.isFinite(k) || k <= 0) return null;
  return { x: w / 2 + k * dx, y: h / 2 + k * dy, angle: Math.atan2(dy, dx) };
}
// 同象限杂兵合并，双子、节点与限时掉落保留独立标记。
export class Indicators {
  readonly view = document.createElement("canvas");
  private ctx = this.view.getContext("2d")!;
  private point = new T.Vector3();
  private visible = false;
  constructor() {
    this.view.style.pointerEvents = "none";
    this.view.setAttribute("aria-hidden", "true");
  }
  resize(canvas: HTMLCanvasElement) {
    const c = this.view;
    c.width = canvas.width;
    c.height = canvas.height;
    c.style.cssText = canvas.style.cssText;
    c.style.pointerEvents = "none";
  }
  draw({ state: s, alpha }: RenderFrame, camera: T.Camera, enabled: boolean) {
    const c = this.view,
      g = this.ctx,
      w = c.width,
      h = c.height;
    if (this.visible) g.clearRect(0, 0, w, h);
    this.visible = false;
    if (!enabled || w < 160 || h < 140) return;
    const list: Marker[] = [],
      r = Math.min(17, Math.max(11, w * 0.013)),
      margin = r * 1.92,
      clusters = new Set<number>();
    const add = (x: number, y: number, icon: string, color: string, group = false) => {
      const q = this.point.set(X(x), 0, Z(y)).project(camera),
        sign = q.z > 1 ? -1 : 1;
      const a = insetPoint(q.x * w * 0.5 * sign, -q.y * h * 0.5 * sign, w, h, margin);
      if (!a) return;
      const sector = (8 + Math.round((a.angle * 4) / Math.PI)) % 8;
      if (group && (clusters.has(sector) || clusters.size >= 3)) return;
      const vertical = Math.abs(a.x - margin) < 0.1 || Math.abs(a.x - w + margin) < 0.1;
      const original = vertical ? a.y : a.x;
      for (let i = 0; i < 22; i++) {
        const d = Math.ceil(i / 2) * (i % 2 ? -1 : 1) * r * 2.65;
        if (vertical) a.y = original + d;
        else a.x = original + d;
        if (a.x < margin - 0.1 || a.x > w - margin + 0.1 || a.y < margin - 0.1 || a.y > h - margin + 0.1) continue;
        if ((a.x > w - 175 && a.y < 134) || (Math.abs(a.x - w / 2) < 112 && a.y < 45)) continue;
        if (list.some((b) => Math.hypot(a.x - b.x, a.y - b.y) < 2.57 * r)) continue;
        list.push({ ...a, color, icon });
        if (group) clusters.add(sector);
        break;
      }
    };
    for (const e of s.enemies) {
      const boss = e.enemyId === "grok_elite" || e.enemyId === "gemini_twin" || e.enemyId === "gpt_boss";
      if (!boss) continue;
      add(
        T.MathUtils.lerp(e.prevX, e.x, alpha),
        T.MathUtils.lerp(e.prevY, e.y, alpha),
        e.enemyId === "gemini_twin" ? "★" : e.enemyId === "gpt_boss" ? "⬡" : "♛",
        e.enemyId === "gemini_twin"
          ? e.bossIndex
            ? "#f59bff"
            : "#ffe06a"
          : e.enemyId === "gpt_boss"
            ? "#57ffc5"
            : "#ff7970",
      );
    }
    if (s.dataNode) add(s.dataNode.x, s.dataNode.y, "◆", "#71fffe");
    for (const d of s.combatDrops ?? [])
      add(
        d.x,
        d.y,
        d.kind === "drop_heal" ? "+" : d.kind === "drop_bomb" ? "✹" : "⬟",
        d.kind === "drop_heal" ? "#8dffa9" : d.kind === "drop_bomb" ? "#ffb562" : "#94ddff",
      );
    for (const m of s.spawnMarkers) add(m.x, m.y, "×", "#ff976b", true);
    for (const e of s.enemies)
      if (e.enemyId === "fat_slime" || e.enemyId === "ad_turret" || e.enemyId === "popup_bug")
        add(e.x, e.y, "!", "#ff7076", true);
    this.visible = !!list.length;
    for (const m of list) {
      g.save();
      g.translate(m.x, m.y);
      g.scale(r, r);
      g.rotate(m.angle);
      g.beginPath();
      g.moveTo(0.52, -0.76);
      g.lineTo(1.67, 0);
      g.lineTo(0.52, 0.76);
      g.closePath();
      g.lineJoin = "round";
      g.strokeStyle = "#061c38";
      g.lineWidth = 0.32;
      g.stroke();
      g.fillStyle = m.color;
      g.fill();
      g.beginPath();
      g.arc(0, 0, 0.87, 0, Math.PI * 2);
      g.fillStyle = "#071a33";
      g.fill();
      g.stroke();
      g.lineWidth = 0.13;
      g.strokeStyle = m.color;
      g.stroke();
      g.rotate(-m.angle);
      g.scale(1 / r, 1 / r);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = "900 " + r * 1.27 + "px system-ui";
      g.fillStyle = m.color;
      g.fillText(m.icon, 0, 0, 1.32 * r);
      g.restore();
    }
  }
}
