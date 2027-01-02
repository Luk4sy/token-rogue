import * as T from "three";
import type { RenderFrame } from "../../contract/types";
import { X, Z } from "./camera";
type Marker = { x: number; y: number; angle: number; icon: string; color: string };
type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

// 仅在有屏外目标时读取一次布局。窄屏换行、双子血条、临时提示都以实际占位为准。
function hudBoxes(view: HTMLCanvasElement): Box[] {
  const hud = document.querySelector(".ui-hud");
  if (!hud) return [];
  const origin = view.getBoundingClientRect();
  const boxes: Box[] = [];
  for (const el of hud.querySelectorAll(
    ".ui-hud-vitals,.hud-meta,.ui-emp,.ui-hud-center,.ui-hud-alert,.ui-sweep-banner," +
      ".ui-hud-right,.ui-overclock-bar,.ui-minimap,.ui-dash-box,.ui-boss-list,.star,.ui-node-box,.ui-hud-weapons",
  )) {
    const b = el.getBoundingClientRect();
    if (b.width && b.height)
      boxes.push({
        left: b.left - origin.left,
        right: b.right - origin.left,
        top: b.top - origin.top,
        bottom: b.bottom - origin.top,
      });
  }
  return boxes;
}

// 从屏心沿单位方向发射射线，取视口边界或扩张后的 HUD 矩形的最近交点。
export function edgePoint(ux: number, uy: number, w: number, h: number, margin: number, boxes: Box[]) {
  const cx = w / 2,
    cy = h / 2;
  let distance = Math.min((cx - margin) / Math.abs(ux), (cy - margin) / Math.abs(uy));
  for (const b of boxes) {
    const left = b.left - margin - cx,
      right = b.right + margin - cx;
    const top = b.top - margin - cy,
      bottom = b.bottom + margin - cy;
    if ((!ux && (left > 0 || right < 0)) || (!uy && (top > 0 || bottom < 0))) continue;
    const enter = Math.max(
      ux ? (ux > 0 ? left : right) / ux : -Infinity,
      uy ? (uy > 0 ? top : bottom) / uy : -Infinity,
    );
    const exit = Math.min(ux ? (ux > 0 ? right : left) / ux : Infinity, uy ? (uy > 0 ? bottom : top) / uy : Infinity);
    if (exit >= 0 && enter <= exit) distance = Math.min(distance, enter);
  }
  if (distance <= margin || !Number.isFinite(distance)) return null;
  return { x: cx + distance * ux, y: cy + distance * uy };
}
// 同象限杂兵合并，双子、节点与限时掉落保留独立标记。
export class Indicators {
  readonly view = document.createElement("canvas");
  private ctx = this.view.getContext("2d")!;
  private point = new T.Vector4();
  private width = 0;
  private height = 0;
  private visible = false;
  constructor() {
    this.view.style.pointerEvents = "none";
    this.view.setAttribute("aria-hidden", "true");
  }
  resize(canvas: HTMLCanvasElement) {
    const c = this.view;
    this.width = canvas.clientWidth;
    this.height = canvas.clientHeight;
    c.width = canvas.width;
    c.height = canvas.height;
    c.style.cssText = canvas.style.cssText;
    // 覆盖 hud.css 对相邻画布的上下压缩，安全区只移动标记，不缩放整个视锥。
    c.style.setProperty("inset", "0", "important");
    c.style.setProperty("width", this.width + "px", "important");
    c.style.setProperty("height", this.height + "px", "important");
    c.style.pointerEvents = "none";
    if (this.width && this.height) this.ctx.setTransform(c.width / this.width, 0, 0, c.height / this.height, 0, 0);
  }
  draw({ state: s, alpha }: RenderFrame, camera: T.Camera, enabled: boolean) {
    const g = this.ctx,
      w = this.width,
      h = this.height;
    if (this.visible) g.clearRect(0, 0, w, h);
    this.visible = false;
    if (!enabled || w < 160 || h < 140) return;
    let boxes: Box[] | undefined;
    const list: Marker[] = [],
      r = Math.min(17, Math.max(11, Math.min(w, h * 1.6) * 0.013)),
      margin = r * 1.83 + 4,
      clusters = new Set<number>();
    const add = (x: number, y: number, icon: string, color: string, group = false) => {
      // 齐次坐标避免相机背面的目标翻转，也能处理 w=0 的侧向目标。
      const q = this.point
        .set(X(x), 0, Z(y), 1)
        .applyMatrix4(camera.matrixWorldInverse)
        .applyMatrix4(camera.projectionMatrix);
      if (Math.abs(q.x) <= q.w && Math.abs(q.y) <= q.w) return;
      const dx = (q.x * w) / 2,
        dy = (-q.y * h) / 2;
      const bearing = Math.atan2(dy, dx);
      const sector = (8 + Math.round((bearing * 4) / Math.PI)) % 8;
      if (group && (clusters.has(sector) || clusters.size >= 3)) return;
      boxes ??= hudBoxes(this.view);
      const depth = Math.abs(q.w);
      const step = (2.7 * r) / (Math.min(w, h) / 2 - margin);
      for (let i = 0; i * step < Math.PI; i++) {
        const ray = bearing + Math.ceil(i / 2) * (i % 2 ? -step : step);
        const a = edgePoint(Math.cos(ray), Math.sin(ray), w, h, margin, boxes);
        if (!a || list.some((b) => Math.hypot(a.x - b.x, a.y - b.y) < 2.57 * r)) continue;
        // 避让其他标记后，箭头从新圆心重新瞄准投影点。
        const angle = Math.atan2(dy - (a.y - h / 2) * depth, dx - (a.x - w / 2) * depth);
        list.push({ ...a, angle, color, icon });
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
        add(T.MathUtils.lerp(e.prevX, e.x, alpha), T.MathUtils.lerp(e.prevY, e.y, alpha), "!", "#ff7076", true);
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
