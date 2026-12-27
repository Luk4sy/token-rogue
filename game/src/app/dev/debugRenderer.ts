/** 线框画面：不依赖美术，按状态画圆和叉。只用于开发预览。 */
import type { EnemyId, GameEvent, StageRenderer } from "../../contract/types";
import { ARENA_HEIGHT, ARENA_WIDTH, VIEW_HEIGHT, VIEW_WIDTH, WALKABLE } from "../../contract/types";
import { followCamera, keepSight, snapCamera } from "./camera";

const ENEMY_COLORS: Record<EnemyId, string> = {
  popup_bug: "#94a3b8", ad_turret: "#fb923c", fat_slime: "#84cc16", grok_elite: "#ef4444", gemini_twin: "#facc15",
};
const TWIN_COLORS = ["#facc15", "#38bdf8"];
/** 射线和爆破只存在于事件里，线框画面留 0.15 秒 */
const FLASH_MS = 150;
/** 上下给状态栏和血条留空，按 Spec 4.2.1 */
const TOP = 44;
const BOTTOM = 42;
const TIER_COLORS = ["#cbd5e1", "#38bdf8", "#a78bfa", "#fb5660"];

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
      flashes = flashes.filter((f) => (f.ms -= deltaMs) > 0);
      for (const event of events) {
        if (event.type === "explosion" || (event.type === "weapon_fired" && event.weaponId === "think_ray")) {
          flashes.push({ event, ms: FLASH_MS });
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
      ctx.lineCap = "round";
      for (const t of state.telegraphs) {
        ctx.beginPath();
        ctx.moveTo(t.x1, t.y1);
        ctx.lineTo(t.x2, t.y2);
        ctx.lineWidth = t.width;
        ctx.strokeStyle = t.kind === "grok_dash" ? "#ef444455" : "#facc1555";
        ctx.stroke();
      }
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#ef4444";
      for (const { x, y, enemyId } of state.spawnMarkers) {
        const r = enemyId === "grok_elite" || enemyId === "gemini_twin" ? 24 : 12;
        ctx.beginPath();
        ctx.moveTo(x - r, y - r);
        ctx.lineTo(x + r, y + r);
        ctx.moveTo(x + r, y - r);
        ctx.lineTo(x - r, y + r);
        ctx.stroke();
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
      for (const p of state.projectiles) {
        if (p.faction === "player") circle(...at(p), p.radius, TIER_COLORS[(p.tier ?? 1) - 1]!);
      }
      for (const e of state.enemies) {
        circle(...at(e), e.radius, e.enemyId === "gemini_twin" ? TWIN_COLORS[e.bossIndex]! : ENEMY_COLORS[e.enemyId]);
        if (e.action === "move" && e.shotCooldownTicks > 0 && e.shotCooldownTicks <= 18) circle(...at(e), 6, "#fff");
      }
      for (const { event } of flashes) {
        ctx.strokeStyle = "#a5f3fc";
        ctx.beginPath();
        if (event.type === "explosion") ctx.arc(event.x, event.y, event.radius, 0, Math.PI * 2);
        if (event.type === "weapon_fired") {
          ctx.moveTo(event.x, event.y);
          ctx.lineTo(event.targetX, event.targetY);
        }
        ctx.stroke();
      }
      const [px, py] = at(state.player);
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
