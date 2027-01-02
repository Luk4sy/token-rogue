/** 线框画面：不依赖美术，按状态画圆和叉。只用于开发预览。 */
import type { EnemyId, GameEvent, StageRenderer } from "../../contract/types";
import { ARENA_HEIGHT, ARENA_WIDTH, VIEW_HEIGHT, VIEW_WIDTH, WALKABLE } from "../../contract/types";
import { followCamera, keepSight, snapCamera } from "./camera";

const ENEMY_COLORS: Record<EnemyId, string> = {
  gpt_boss: "#10b981", popup_bug: "#94a3b8", ad_turret: "#fb923c", fat_slime: "#84cc16", grok_elite: "#ef4444", gemini_twin: "#facc15",
};
const TWIN_COLORS = ["#facc15", "#38bdf8"];
/** 射线、爆破、占满爆发与免疫提示只存在于事件里，线框画面短暂保留 */
const FLASH_MS = 150;
const BURST_MS = 450;
const IMMUNE_MS = 380;
/** 上下给状态栏和血条留空，按 Spec 4.2.1 */
const TOP = 44;
const BOTTOM = 42;
const TIER_COLORS = ["#cbd5e1", "#38bdf8", "#a78bfa", "#fb923c"];

export function createDebugRenderer(): StageRenderer {
  const canvas = document.createElement("canvas");
  canvas.dataset.testid = "debug-stage";
  canvas.style.cssText = "display:block;width:100%;height:100%";
  let flashes: { event: GameEvent; ms: number }[] = [];
  let camera = { x: ARENA_WIDTH / 2, y: ARENA_HEIGHT / 2 };
  const fit = () => {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / VIEW_WIDTH, Math.max(0, rect.height - TOP - BOTTOM) / VIEW_HEIGHT);
    const height = VIEW_HEIGHT * scale;
    return {
      rect, scale,
      left: (rect.width - VIEW_WIDTH * scale) / 2,
      top: Math.max(TOP, Math.min(rect.height - BOTTOM - height, (rect.height - height) / 2)),
    };
  };
  return {
    async mount(host) { host.append(canvas); },
    render({ state, alpha, events, deltaMs }) {
      if (events.some((e) => e.type === "run_started")) flashes = [];
      const { player } = state;
      const hero = {
        x: player.prevX + (player.x - player.prevX) * alpha,
        y: player.prevY + (player.y - player.prevY) * alpha,
      };
      if (events.some((e) => e.type === "run_started" || e.type === "wave_started")) camera = snapCamera(hero);
      else if (state.phase !== "paused") camera = keepSight(followCamera(camera, hero, deltaMs), player);
      if (state.phase !== "paused") flashes = flashes.filter((f) => (f.ms -= deltaMs) > 0);
      for (const event of events) {
        if (event.type === "explosion" || (event.type === "weapon_fired" && event.weaponId === "think_ray")) {
          flashes.push({ event, ms: FLASH_MS });
        } else if (
          event.type === "node_captured" || event.type === "emp_triggered" ||
          (event.type === "combat_drop_collected" && event.kind === "drop_bomb") ||
          event.type === "shield_blocked"
        ) {
          flashes.push({ event, ms: BURST_MS });
        } else if (event.type === "enemy_immune") {
          flashes.push({ event, ms: IMMUNE_MS });
        }
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const { rect, scale, left, top } = fit();
      const ratio = window.devicePixelRatio;
      const width = Math.round(rect.width * ratio);
      const height = Math.round(rect.height * ratio);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#050a14";
      ctx.fillRect(0, 0, width, height);
      ctx.setTransform(scale * ratio, 0, 0, scale * ratio, left * ratio, top * ratio);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
      ctx.clip();
      ctx.translate(VIEW_WIDTH / 2 - camera.x, VIEW_HEIGHT / 2 - camera.y);
      ctx.fillStyle = "#0b1a30";
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      // 每 100px 一格，看得出镜头在动
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#14294a";
      ctx.beginPath();
      for (let x = 100; x < ARENA_WIDTH; x += 100) { ctx.moveTo(x, 0); ctx.lineTo(x, ARENA_HEIGHT); }
      for (let y = 100; y < ARENA_HEIGHT; y += 100) { ctx.moveTo(0, y); ctx.lineTo(ARENA_WIDTH, y); }
      ctx.stroke();
      ctx.strokeStyle = "#2b4a73";
      ctx.strokeRect(WALKABLE.minX, WALKABLE.minY, WALKABLE.maxX - WALKABLE.minX, WALKABLE.maxY - WALKABLE.minY);

      const at = (b: { x: number; y: number; prevX: number; prevY: number }) =>
        [b.prevX + (b.x - b.prevX) * alpha, b.prevY + (b.y - b.prevY) * alpha] as const;
      const circle = (x: number, y: number, r: number, fill: string) => {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
      };
      // 数据节点占点（KOTH）：画在地面网格之上、角色/怪物/弹丸之下（Spec 6.0）
      const node = state.dataNode;
      if (node) {
        const isWarn = node.state === "warning";
        const baseColor = isWarn ? "#22d3ee" : node.playerInside ? "#67e8f9" : "#22d3ee";
        ctx.save();
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
        ctx.fillStyle = node.playerInside ? "rgba(103, 232, 249, 0.14)" : "rgba(34, 211, 238, 0.08)";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = baseColor;
        ctx.setLineDash(isWarn ? [10, 8] : [6, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
        if (!isWarn && node.progress > 0) {
          ctx.beginPath();
          ctx.arc(node.x, node.y, node.radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * node.progress);
          ctx.lineWidth = 5;
          ctx.strokeStyle = node.decaying ? "#fbbf24" : "#67e8f9";
          ctx.stroke();
        }
        ctx.fillStyle = "#e0f2fe";
        ctx.font = "bold 13px sans-serif";
        ctx.textAlign = "center";
        const sec = (node.ttlTicks / 60).toFixed(1);
        const tag = isWarn
          ? `NODE 预告 ${sec}s`
          : `NODE ${Math.round(node.progress * 100)}% ${node.playerInside ? "占领中" : node.decaying ? "衰减中" : node.progress > 0 ? "宽限" : ""} (${sec}s)`;
        ctx.fillText(tag, node.x, node.y - node.radius - 10);
        ctx.restore();
      }
      ctx.save();
      ctx.lineCap = "round";
      for (const wall of state.obstacles ?? []) {
        ctx.beginPath();
        ctx.moveTo(wall.x1, wall.y1);
        ctx.lineTo(wall.x2, wall.y2);
        ctx.lineWidth = wall.radius * 2;
        const charging = (wall.detonateTicks ?? 0) > 0;
        ctx.strokeStyle = charging ? "#ef4444" : wall.hp * 2 <= wall.maxHp ? "#047857" : "#34d399";
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.fillText(charging ? `爆 ${((wall.detonateTicks ?? 0) / 60).toFixed(1)}s` : String(wall.hp), (wall.x1 + wall.x2) / 2, (wall.y1 + wall.y2) / 2);
      }
      for (const e of state.enemies) {
        if (!e.slam) continue;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.slam.radius, 0, Math.PI * 2);
        ctx.strokeStyle = "#ff633e";
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      for (const t of state.telegraphs) {
        const progress = t.ticksTotal > 0 ? 1 - t.ticksLeft / t.ticksTotal : 1;
        if (t.shape === "circle") {
          const r = t.width / 2;
          ctx.beginPath();
          ctx.arc(t.x1, t.y1, r, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(239, 68, 68, 0.16)";
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = "#ef4444";
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(t.x1, t.y1, r * progress, 0, Math.PI * 2);
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#fb923c";
          ctx.stroke();
          continue;
        }
        ctx.beginPath();
        ctx.moveTo(t.x1, t.y1);
        ctx.lineTo(t.x2, t.y2);
        ctx.lineWidth = t.width;
        ctx.strokeStyle = t.kind === "grok_dash" || t.kind === "gpt_audit_beam" ? "#ef444455" : "#facc1555";
        ctx.stroke();
        if (t.kind === "gpt_audit_beam" && typeof t.sweepAngleRad === "number") {
          const start = Math.atan2(t.y2 - t.y1, t.x2 - t.x1);
          const len = Math.hypot(t.x2 - t.x1, t.y2 - t.y1);
          ctx.beginPath();
          ctx.moveTo(t.x1, t.y1);
          ctx.arc(t.x1, t.y1, len, start, start + t.sweepAngleRad, t.sweepAngleRad < 0);
          ctx.closePath();
          ctx.fillStyle = "rgba(249, 115, 22, 0.12)";
          ctx.fill();
        }
        if (t.kind === "gpt_wall") {
          ctx.beginPath();
          ctx.moveTo(t.x1, t.y1);
          ctx.lineTo(t.x1 + (t.x2 - t.x1) * progress, t.y1 + (t.y2 - t.y1) * progress);
          ctx.strokeStyle = "#f59e0b";
          ctx.stroke();
        }
      }
      for (const beam of state.beams ?? []) {
        const bx2 = beam.x + Math.cos(beam.angle) * beam.length;
        const by2 = beam.y + Math.sin(beam.angle) * beam.length;
        ctx.beginPath();
        ctx.moveTo(beam.x, beam.y);
        ctx.lineTo(bx2, by2);
        ctx.lineWidth = beam.width;
        ctx.strokeStyle = "rgba(249, 115, 22, 0.75)";
        ctx.stroke();
        ctx.lineWidth = 6;
        ctx.strokeStyle = "#fef08a";
        ctx.stroke();
      }
      for (const mine of state.starMines ?? []) {
        ctx.beginPath();
        ctx.arc(mine.x, mine.y, mine.radius, 0, Math.PI * 2);
        ctx.fillStyle = "#e879f9";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#fbbf24";
        ctx.stroke();
      }
      ctx.restore();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#ef4444";
      for (const { x, y, enemyId } of state.spawnMarkers) {
        const r = enemyId === "gpt_boss" || enemyId === "grok_elite" || enemyId === "gemini_twin" ? 24 : 12;
        ctx.beginPath();
        ctx.moveTo(x - r, y - r);
        ctx.lineTo(x + r, y + r);
        ctx.moveTo(x + r, y - r);
        ctx.lineTo(x - r, y + r);
        ctx.stroke();
      }
      for (const m of state.weaponMounts ?? []) {
        const dx = m.x - state.player.x, dy = m.y - state.player.y;
        const k = 1 - (m.recoilPx ?? 0) / Math.max(1, Math.hypot(dx, dy));
        const x = hero.x + dx * k, y = hero.y + dy * k;
        if (m.recoilPx) {
          ctx.beginPath(); ctx.moveTo(hero.x, hero.y); ctx.lineTo(x, y);
          ctx.strokeStyle = TIER_COLORS[m.tier - 1]!; ctx.stroke();
        }
        circle(x, y, 9, TIER_COLORS[m.tier - 1]!);
        ctx.save();
        ctx.fillStyle = "#071824";
        ctx.font = "bold 12px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(String(m.slot + 1), x, y + 4);
        ctx.restore();
      }
      for (const t of state.turrets) {
        if (t.ticksLeft < 90 && t.ticksLeft % 16 < 8) continue;
        const color = TIER_COLORS[t.tier - 1]!;
        ctx.strokeStyle = color;
        ctx.strokeRect(t.x - 12, t.y - 12, 24, 24);
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.lineTo(t.x + t.aimX * 20, t.y + t.aimY * 20);
        ctx.stroke();
      }
      for (const p of state.pickups) circle(...at(p), 6, p.kind === "xp" ? "#22d3ee" : "#fbbf24");
      for (const drop of state.combatDrops ?? []) {
        if (drop.ticksLeft <= 120 && drop.ticksLeft % 12 < 6) continue;
        const [dx, dy] = at(drop);
        const color = drop.kind === "drop_heal" ? "#34d399" : drop.kind === "drop_shield" ? "#38bdf8" : "#f59e0b";
        circle(dx, dy, 11, color);
        ctx.fillStyle = "#050a14";
        ctx.font = "bold 11px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(drop.kind === "drop_heal" ? "+" : drop.kind === "drop_shield" ? "盾" : "核", dx, dy + 4);
      }
      for (const p of state.projectiles) {
        if (p.faction !== "player") continue;
        const color = TIER_COLORS[(p.tier ?? 1) - 1]!;
        if (!p.returning) circle(...at(p), p.radius, color);
        else {
          ctx.save(); ctx.strokeStyle = color; ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.arc(...at(p), p.radius, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        }
      }
      for (const e of state.enemies) {
        const [ex, ey] = at(e);
        circle(ex, ey, e.radius, e.enemyId === "gemini_twin" ? TWIN_COLORS[e.bossIndex]! : ENEMY_COLORS[e.enemyId]);
        if (e.gptPhase) {
          ctx.fillStyle = "#fff";
          ctx.textAlign = "center";
          ctx.fillText(`GPT ${e.gptPhase}`, ex, ey - 32);
        }
        if (e.grokEnraged) {
          ctx.beginPath();
          ctx.arc(ex, ey, e.radius + 7, 0, Math.PI * 2);
          ctx.lineWidth = 3;
          ctx.strokeStyle = "#f97316";
          ctx.stroke();
        }
        if (e.action === "move" && e.shotCooldownTicks > 0 && e.shotCooldownTicks <= 18) circle(ex, ey, 6, "#fff");
        if (e.enemyId === "gemini_twin") {
          const bossPhase = e.bossPhase ?? "normal";
          const phaseSec = ((e.bossPhaseTicks ?? 0) / 60).toFixed(1);
          if (bossPhase === "god" || e.invulnerable) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(ex, ey, e.radius + 9, 0, Math.PI * 2);
            ctx.lineWidth = 3;
            ctx.strokeStyle = "#e879f9";
            ctx.stroke();
            ctx.fillStyle = "#fde68a";
            ctx.font = "bold 12px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(`GOD 无敌 ${phaseSec}s`, ex, ey - e.radius - 14);
            ctx.restore();
          } else if (bossPhase === "burnout") {
            ctx.save();
            ctx.beginPath();
            ctx.arc(ex, ey, e.radius + 8, 0, Math.PI * 2);
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 5]);
            ctx.strokeStyle = "#38bdf8";
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = "#7dd3fc";
            ctx.font = "bold 12px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(`歇菜 易伤×${e.damageTakenMul ?? 1.5} ${phaseSec}s`, ex, ey - e.radius - 14);
            ctx.restore();
          } else if (e.phaseCharging) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(ex, ey, e.radius + 6, 0, Math.PI * 2);
            ctx.lineWidth = 2;
            ctx.strokeStyle = "#fbbf24";
            ctx.stroke();
            ctx.fillStyle = "#fde68a";
            ctx.font = "bold 11px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(`蓄能 ${phaseSec}s`, ex, ey - e.radius - 12);
            ctx.restore();
          }
        }
      }
      for (const { event, ms } of flashes) {
        if (event.type === "emp_triggered") {
          const t = 1 - Math.max(0, ms) / BURST_MS;
          ctx.save();
          ctx.strokeStyle = "#67e8f9";
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(event.x, event.y, event.radius * (0.25 + t * 0.75), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          continue;
        }
        if (event.type === "combat_drop_collected" && event.kind === "drop_bomb") {
          const t = 1 - Math.max(0, ms) / BURST_MS;
          ctx.save();
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(event.x, event.y, event.bombRadius * (0.3 + t * 0.7), 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = "#fff1b3";
          ctx.beginPath();
          ctx.arc(event.x, event.y, 160 * (0.3 + t * 0.7), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          continue;
        }
        if (event.type === "shield_blocked") {
          ctx.save();
          ctx.strokeStyle = "#38bdf8";
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(event.x, event.y, 44, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          continue;
        }
        if (event.type === "node_captured") {
          const t = 1 - Math.max(0, ms) / BURST_MS;
          ctx.save();
          ctx.strokeStyle = "#fbbf24";
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(event.x, event.y, event.radius * (0.6 + t * 0.7), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          continue;
        }
        if (event.type === "enemy_immune") {
          ctx.save();
          ctx.fillStyle = "#94a3b8";
          ctx.font = "bold 12px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("免疫", event.x, event.y - 38);
          ctx.restore();
          continue;
        }
        ctx.save();
        ctx.strokeStyle = "#a5f3fc";
        ctx.beginPath();
        if (event.type === "explosion") ctx.arc(event.x, event.y, event.radius, 0, Math.PI * 2);
        if (event.type === "weapon_fired") {
          ctx.strokeStyle = TIER_COLORS[event.tier - 1]!;
          ctx.lineWidth = 1 + event.tier;
          ctx.moveTo(event.x, event.y);
          ctx.lineTo(event.targetX, event.targetY);
          for (const shot of event.volley?.shots ?? []) {
            if (shot.kind !== "ray" || !shot.shotIndex || shot.targetX === undefined || shot.targetY === undefined) continue;
            ctx.stroke();
            ctx.beginPath(); ctx.lineWidth = 1;
            ctx.moveTo(shot.x, shot.y); ctx.lineTo(shot.targetX, shot.targetY);
          }
        }
        ctx.stroke();
        ctx.restore();
      }
      const [px, py] = at(state.player);
      if ((state.player.shieldTicks ?? 0) > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, 38, 0, Math.PI * 2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#38bdf8";
        ctx.stroke();
        ctx.restore();
      }
      if ((state.player.overclockTicks ?? 0) > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, 33, 0, Math.PI * 2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#fbbf24";
        ctx.stroke();
        ctx.restore();
      }
      circle(px, py, 26, state.player.dashTicks > 0 ? "#67e8f9"
        : state.player.invulnTicks > 0 ? "#fff" : "#2563eb");
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, state.player.radius, 0, Math.PI * 2);
      ctx.stroke();
      circle(px, py, 4, "#fff");
      for (const p of state.projectiles) {
        if (p.faction === "enemy") circle(...at(p), p.radius, "#fb7185");
      }
      // 世界方向与镜头分开计算，箭头留在画面内侧。
      for (const e of state.enemies) {
        if (e.enemyId !== "gemini_twin" && e.enemyId !== "grok_elite" && e.enemyId !== "gpt_boss") continue;
        const dx = e.x - camera.x, dy = e.y - camera.y;
        if (Math.abs(dx) <= VIEW_WIDTH / 2 && Math.abs(dy) <= VIEW_HEIGHT / 2) continue;
        const t = Math.min((VIEW_WIDTH / 2 - 24) / Math.abs(dx), (VIEW_HEIGHT / 2 - 24) / Math.abs(dy));
        ctx.save();
        ctx.translate(camera.x + dx * t, camera.y + dy * t);
        ctx.rotate(Math.atan2(dy, dx));
        ctx.fillStyle = e.enemyId === "gemini_twin" ? TWIN_COLORS[e.bossIndex]! : ENEMY_COLORS[e.enemyId];
        ctx.beginPath();
        ctx.moveTo(12, 0);
        ctx.lineTo(-9, -8);
        ctx.lineTo(-9, 8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      // 数据节点在镜头视野外时，在屏幕边缘画青色菱形方向指示
      if (node) {
        const vx = node.x - (camera.x - VIEW_WIDTH / 2);
        const vy = node.y - (camera.y - VIEW_HEIGHT / 2);
        if (vx < 0 || vx > VIEW_WIDTH || vy < 0 || vy > VIEW_HEIGHT) {
          const cx = Math.max(24, Math.min(VIEW_WIDTH - 24, vx)) + (camera.x - VIEW_WIDTH / 2);
          const cy = Math.max(24, Math.min(VIEW_HEIGHT - 24, vy)) + (camera.y - VIEW_HEIGHT / 2);
          ctx.save();
          ctx.fillStyle = "#22d3ee";
          ctx.beginPath();
          ctx.moveTo(cx, cy - 10);
          ctx.lineTo(cx + 10, cy);
          ctx.lineTo(cx, cy + 10);
          ctx.lineTo(cx - 10, cy);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
      ctx.restore();
    },
    toArena(clientX, clientY) {
      const { rect, scale, left, top } = fit();
      if (scale <= 0) return null;
      const x = (clientX - rect.left - left) / scale;
      const y = (clientY - rect.top - top) / scale;
      if (!(x >= 0 && x <= VIEW_WIDTH && y >= 0 && y <= VIEW_HEIGHT)) return null;
      return { x: x + camera.x - VIEW_WIDTH / 2, y: y + camera.y - VIEW_HEIGHT / 2 };
    },
    destroy() { canvas.remove(); },
  };
}
