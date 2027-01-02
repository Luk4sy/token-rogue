import { eachRay } from "./volley";
import type { EnemyId, EntityId, RenderFrame, Tier, WeaponId } from "../contract/types";
import { ARENA_WIDTH, WEAPON_SLOT_COUNT } from "../contract/types";
import { getTwinColor, isBossEnemy } from "./visualModel";

export const MAX_PARTICLES = 220;
export const MAX_FLOATING_TEXTS = 72;
export const MAX_FADE_GHOSTS = 64;
export const MAX_SHOCKWAVES = 32;
export const MAX_BEAMS = 36;
export const MAX_EXPLOSIONS = 16;

export interface FxParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ageMs: number;
  lifeMs: number;
  size: number;
  color: number;
  shape: "dot" | "diamond";
}

export type FloatingTextKind = "normal" | "crit" | "player_hit" | "immune" | "heal" | "break";

export interface FxFloatingText {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ageMs: number;
  lifeMs: number;
  text: string;
  kind: FloatingTextKind;
}

export interface FxFadeGhost {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  enemyId: EnemyId;
  bossIndex: number;
  ageMs: number;
  lifeMs: number;
}

export interface FxShockwave {
  active: boolean;
  x: number;
  y: number;
  startRadius: number;
  endRadius: number;
  color: number;
  ageMs: number;
  lifeMs: number;
}

export interface FxBeam {
  branch: boolean;
  active: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  tier: Tier;
  ageMs: number;
  lifeMs: number;
}

export interface FxExplosion {
  active: boolean;
  x: number;
  y: number;
  /** 严格采用事件中的 radius */
  radius: number;
  ageMs: number;
  lifeMs: number;
}

interface TrackedEnemy {
  x: number;
  y: number;
  radius: number;
  enemyId: EnemyId;
  bossIndex: number;
}

interface EnemyTextStackEntry {
  count: number;
  lastMs: number;
}

const MAX_DT_MS = 50;
const ENEMY_TEXT_STAGGER_WINDOW_MS = 320;
const ENEMY_TEXT_STAGGER_Y_STEP = 24;
const ENEMY_TEXT_STAGGER_X_OFFSETS = [0, 20, -20, 30, -30] as const;

const CRIT_LINE = 25;

/** 纯表现特效状态（粒子、飘字、闪白、光束、爆破圈、Boss 击杀、波末撤走淡出、震屏），与 Pixi 解耦便于单测 */
export class FxSystem {
  readonly particles: FxParticle[] = [];
  readonly floatingTexts: FxFloatingText[] = [];
  readonly fadeGhosts: FxFadeGhost[] = [];
  readonly shockwaves: FxShockwave[] = [];
  readonly beams: FxBeam[] = [];
  readonly explosions: FxExplosion[] = [];
  readonly enemyFlashMs = new Map<EntityId, number>();
  readonly turretRecoilMs = new Map<EntityId, number>();
  readonly weaponRecoilMs: number[] = Array.from({ length: WEAPON_SLOT_COUNT }, () => 0);

  /** 杂兵击杀用菱形和圆环代替。有杂兵图集时关掉，由碎片和水花表现。 */
  simpleKills = true;
  /** 射线、水爆、炮台落地和受伤用圆环和菱形代替。有对应图集时关掉。 */
  simpleSurge = true;
  /** 跑步时脚边撒圆点。有水环图时关掉。 */
  simpleSteps = true;
  /** 这些武器的命中已由水花零件表现，不再撒圆点。有图集时暴击一律用水刺。 */
  readonly wetHits = new Set<WeaponId>();

  shakeMagnitude = 0;
  /** 女王有自己的动作和特效时，这里不再画她的冲击波和碎片，数字从她头顶冒出。 */
  gptTop: number | null = null;
  queenTop: number | null = null;
  /** 双子同上，按编号各记各的。 */
  twinTops: readonly [number, number] | null = null;
  /** 画面中线的地图坐标，主角受伤的数字往画面里侧偏。 */
  midX = ARENA_WIDTH / 2;
  shakeX = 0;
  shakeY = 0;
  elapsedMs = 0;

  private lastRunId: number | null = null;
  private footstepTimerMs = 0;
  private particleCursor = 0;
  private textCursor = 0;
  private fadeCursor = 0;
  private shockwaveCursor = 0;
  private beamCursor = 0;
  private explosionCursor = 0;
  private readonly prevEnemies = new Map<EntityId, TrackedEnemy>();
  private readonly enemyTextStack = new Map<EntityId, EnemyTextStackEntry>();

  constructor() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false, x: 0, y: 0, vx: 0, vy: 0, ageMs: 0, lifeMs: 1, size: 4, color: 0xffffff, shape: "dot",
      });
    }
    for (let i = 0; i < MAX_FLOATING_TEXTS; i++) {
      this.floatingTexts.push({
        active: false, x: 0, y: 0, vx: 0, vy: 0, ageMs: 0, lifeMs: 1, text: "", kind: "normal",
      });
    }
    for (let i = 0; i < MAX_FADE_GHOSTS; i++) {
      this.fadeGhosts.push({
        active: false, x: 0, y: 0, radius: 15, enemyId: "popup_bug", bossIndex: 0, ageMs: 0, lifeMs: 1,
      });
    }
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      this.shockwaves.push({
        active: false, x: 0, y: 0, startRadius: 8, endRadius: 36, color: 0xffffff, ageMs: 0, lifeMs: 1,
      });
    }
    for (let i = 0; i < MAX_BEAMS; i++) {
      this.beams.push({
        branch: false, active: false, x1: 0, y1: 0, x2: 0, y2: 0, tier: 1, ageMs: 0, lifeMs: 1,
      });
    }
    for (let i = 0; i < MAX_EXPLOSIONS; i++) {
      this.explosions.push({
        active: false, x: 0, y: 0, radius: 70, ageMs: 0, lifeMs: 1,
      });
    }
  }

  /** 清空全部残留特效，run_started 或切局时调用 */
  reset(): void {
    for (const p of this.particles) p.active = false;
    for (const t of this.floatingTexts) t.active = false;
    for (const f of this.fadeGhosts) f.active = false;
    for (const s of this.shockwaves) s.active = false;
    for (const beam of this.beams) beam.active = false;
    for (const ex of this.explosions) ex.active = false;
    this.enemyFlashMs.clear();
    this.turretRecoilMs.clear();
    this.prevEnemies.clear();
    this.enemyTextStack.clear();
    for (let i = 0; i < this.weaponRecoilMs.length; i++) this.weaponRecoilMs[i] = 0;
    this.shakeMagnitude = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.footstepTimerMs = 0;
  }

  update(frame: RenderFrame, playerX: number, playerY: number, _playerFlipX?: number): void {
    const { state, events } = frame;
    const dtMs = Math.min(Math.max(frame.deltaMs, 0), MAX_DT_MS);
    const dtSec = dtMs / 1000;

    let restarted = this.lastRunId !== null && state.runId !== this.lastRunId;
    for (const ev of events) {
      if (ev.type === "run_started") {
        restarted = true;
        break;
      }
    }
    if (restarted) {
      this.reset();
    }
    this.lastRunId = state.runId;

    const killedIds = new Set<EntityId>();
    for (const ev of events) {
      switch (ev.type) {
        case "run_started":
          this.reset();
          break;
        case "weapon_fired": {
          this.weaponRecoilMs[ev.slot] = 110;
          if (ev.weaponId === "think_ray") {
            eachRay(ev, (from, x, y, branch) => this.spawnBeam(from.x, from.y, x, y, ev.tier, branch));
            // 射线落点小闪光粒子
            for (let i = 0; i < 4 && this.simpleSurge; i++) {
              const angle = Math.random() * Math.PI * 2;
              const speed = 60 + Math.random() * 80;
              this.spawnParticle(
                ev.targetX,
                ev.targetY,
                Math.cos(angle) * speed,
                Math.sin(angle) * speed,
                160 + Math.random() * 80,
                4,
                ev.tier === 4 ? 0xffb535 : ev.tier === 3 ? 0xa78bfa : 0x67e8f9,
                "diamond",
              );
            }
          } else if (ev.weaponId === "mini_turret" && this.simpleSurge) {
            // 炮台放置时的展开青色光圈
            const point = ev.volley?.shots.find(s => s.kind === "deploy") ?? ev;
            this.spawnShockwave(point.x, point.y, 8, 30, 0x38bdf8, 220);
          }
          break;
        }
        case "turret_fired": {
          this.turretRecoilMs.set(ev.turretId, 95);
          break;
        }
        case "explosion": {
          this.spawnExplosion(ev.x, ev.y, ev.radius);
          if (this.simpleSurge) this.spawnShockwave(ev.x, ev.y, Math.max(12, ev.radius * 0.25), ev.radius, 0xffb535, 250);
          for (let i = 0; i < 12 && this.simpleSurge; i++) {
            const angle = (Math.PI * 2 * i) / 12 + (Math.random() - 0.5) * 0.25;
            const speed = 110 + Math.random() * 140;
            this.spawnParticle(
              ev.x,
              ev.y,
              Math.cos(angle) * speed,
              Math.sin(angle) * speed,
              220 + Math.random() * 120,
              4.5,
              i % 2 === 0 ? 0xffb535 : 0xfde047,
              "diamond",
            );
          }
          this.bumpShake(3.2);
          break;
        }
        case "combat_drop_collected":
          if (ev.kind === "drop_heal" && ev.heal)
            this.spawnFloatingText(playerX, playerY - 68, `+${ev.heal}`, "heal");
          break;
        case "node_captured":
          if (ev.heal > 0) this.spawnFloatingText(playerX, playerY - 68, `+${ev.heal}`, "heal");
          break;
        case "enemy_immune":
          this.spawnFloatingText(ev.x, ev.y - (this.drawnTop(ev.enemyId, ev.id) ?? 90) - 12, "免疫", "immune");
          break;
        case "enemy_hit": {
          if (ev.vulnerable) {
            // 引擎已乘过易伤倍率，保留实际伤害与暴击标记。
            for (let i = 0; i < 6; i++) {
              const a = Math.PI * (i + 0.25) / 3;
              this.spawnParticle(ev.x, ev.y, 190 * Math.cos(a), 190 * Math.sin(a), 210, 6, 0x67e8f9, "diamond");
            }
          }
          this.enemyFlashMs.set(ev.id, 95);
          const stagger = this.nextEnemyTextStagger(ev.id);
          const textX = ev.x + stagger.offsetX + (Math.random() - 0.5) * 6;
          let textY = ev.y - (this.drawnTop(ev.enemyId, ev.id) ?? 18) + stagger.offsetY;
          // 暴击数字更大，挤在一起时往上摞，最多摞四层。
          if (ev.crit)
            for (let i = 0; i < 4 && this.critNear(textX, textY); i++) textY -= CRIT_LINE;
          this.spawnFloatingText(
            textX,
            textY,
            ev.crit ? `${ev.damage}!` : `${ev.damage}`,
            ev.crit ? "crit" : ev.vulnerable ? "break" : "normal",
            stagger.driftVx,
          );
          const wet = ev.crit ? this.wetHits.size > 0 : this.wetHits.has(ev.weaponId);
          const count = wet ? 0 : ev.crit ? 6 : 3;
          for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = (ev.crit ? 115 : 80) + Math.random() * 95;
            this.spawnParticle(
              ev.x,
              ev.y,
              Math.cos(angle) * speed,
              Math.sin(angle) * speed,
              ev.crit ? 260 + Math.random() * 120 : 180 + Math.random() * 90,
              ev.crit ? 5.5 : 3.8,
              ev.crit ? (i % 2 === 0 ? 0xfde047 : 0xffffff) : (i % 2 === 0 ? 0x67e8f9 : 0xe0f2fe),
              ev.crit ? "diamond" : "dot",
            );
          }
          break;
        }
        case "enemy_killed": {
          killedIds.add(ev.id);
          const tracked = this.prevEnemies.get(ev.id);
          if (this.drawnTop(ev.enemyId, ev.id) !== null) this.bumpShake(7.5);
          else if (isBossEnemy(ev.enemyId)) {
            // Boss 击杀：明显比杂兵隆重的多层冲击波与金彩碎片，但画在敌弹下层不挡弹幕
            const primary =
              ev.enemyId === "gemini_twin"
                ? getTwinColor(tracked?.bossIndex ?? 0)
                : 0xf43f5e;
            this.spawnShockwave(ev.x, ev.y, 16, 130, primary, 480);
            this.spawnShockwave(ev.x, ev.y, 10, 92, 0xfde047, 360);
            this.spawnShockwave(ev.x, ev.y, 8, 58, 0xffffff, 240);
            for (let i = 0; i < 28; i++) {
              const angle = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.2;
              const speed = 110 + Math.random() * 210;
              this.spawnParticle(
                ev.x,
                ev.y,
                Math.cos(angle) * speed,
                Math.sin(angle) * speed,
                380 + Math.random() * 260,
                5.5 + Math.random() * 3.5,
                i % 3 === 0 ? 0xfde047 : i % 3 === 1 ? primary : 0xffffff,
                "diamond",
              );
            }
            this.bumpShake(7.5);
          } else if (!this.simpleKills) {
            this.bumpShake(2.2);
          } else {
            const killColor =
              ev.enemyId === "fat_slime"
                ? 0x84cc16
                : ev.enemyId === "ad_turret"
                  ? 0xfb923c
                  : 0xfb7185;
            const ringEnd = ev.enemyId === "fat_slime" ? 54 : 42;
            this.spawnShockwave(ev.x, ev.y, 10, ringEnd, killColor, 240);
            for (let i = 0; i < 9; i++) {
              const angle = (Math.PI * 2 * i) / 9 + (Math.random() - 0.5) * 0.4;
              const speed = 90 + Math.random() * 140;
              this.spawnParticle(
                ev.x,
                ev.y,
                Math.cos(angle) * speed,
                Math.sin(angle) * speed,
                260 + Math.random() * 160,
                4.5 + Math.random() * 3,
                i % 3 === 0 ? 0xfde047 : i % 3 === 1 ? killColor : 0x38bdf8,
                "diamond",
              );
            }
            this.bumpShake(2.2);
          }
          break;
        }
        case "boss_dashed": {
          const boss = state.enemies.find((e) => e.id === ev.id);
          if (boss && this.drawnTop(ev.enemyId, ev.id) === null) {
            const color = ev.enemyId === "gemini_twin" ? getTwinColor(boss.bossIndex) : 0xef4444;
            this.spawnShockwave(boss.x, boss.y, 18, 66, color, 260);
          }
          this.bumpShake(3.0);
          break;
        }
        case "player_dashed": {
          this.spawnShockwave(ev.x, ev.y, 12, 46, 0x67e8f9, 220);
          const backAngle = Math.atan2(-ev.dirY, -ev.dirX);
          for (let i = 0; i < 8; i++) {
            const spread = (Math.random() - 0.5) * 1.1;
            const speed = 70 + Math.random() * 110;
            this.spawnParticle(
              ev.x,
              ev.y,
              Math.cos(backAngle + spread) * speed,
              Math.sin(backAngle + spread) * speed,
              185 + Math.random() * 60,
              4 + Math.random() * 3,
              i % 2 === 0 ? 0x67e8f9 : 0xe0f2fe,
              "dot",
            );
          }
          this.bumpShake(2.0);
          break;
        }
        case "player_hit": {
          this.spawnFloatingText(ev.x + (ev.x < this.midX ? 47 : -47), ev.y - 48, `-${ev.damage}`, "player_hit");
          if (this.simpleSurge) this.spawnShockwave(ev.x, ev.y, 14, 58, 0xfb7185, 260);
          for (let i = 0; i < 10 && this.simpleSurge; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 100 + Math.random() * 130;
            this.spawnParticle(
              ev.x,
              ev.y,
              Math.cos(angle) * speed,
              Math.sin(angle) * speed,
              240 + Math.random() * 140,
              5,
              i % 2 === 0 ? 0xfb7185 : 0xffffff,
              "diamond",
            );
          }
          this.bumpShake(6.5);
          break;
        }
        case "player_died": {
          this.spawnShockwave(ev.x, ev.y, 14, 96, 0xf43f5e, 460);
          for (let i = 0; i < 22; i++) {
            const angle = (Math.PI * 2 * i) / 22 + (Math.random() - 0.5) * 0.25;
            const speed = 80 + Math.random() * 180;
            this.spawnParticle(
              ev.x,
              ev.y,
              Math.cos(angle) * speed,
              Math.sin(angle) * speed,
              420 + Math.random() * 240,
              5 + Math.random() * 3.5,
              i % 3 === 0 ? 0xfb7185 : i % 3 === 1 ? 0x38bdf8 : 0xffffff,
              "diamond",
            );
          }
          this.bumpShake(8.0);
          break;
        }
        case "pickup_collected": {
          const color = ev.kind === "xp" ? 0x22d3ee : 0xfbbf24;
          for (let i = 0; i < 3; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 45 + Math.random() * 65;
            this.spawnParticle(
              ev.x,
              ev.y,
              Math.cos(angle) * speed,
              Math.sin(angle) * speed,
              180 + Math.random() * 90,
              3.5,
              color,
              "diamond",
            );
          }
          break;
        }
        case "wave_cleared": {
          this.spawnShockwave(playerX, playerY, 24, 150, 0x38bdf8, 420);
          break;
        }
        default:
          break;
      }
    }

    // 远离回收同样没有击杀事件，只有清波才生成淡出残影。
    const sweep = state.phase === "wave_sweep" || events.some(e => e.type === "wave_cleared");
    if (!restarted && sweep && this.prevEnemies.size > 0) {
      const aliveIds = new Set<EntityId>();
      for (const e of state.enemies) aliveIds.add(e.id);
      for (const [id, prev] of this.prevEnemies) {
        if (!aliveIds.has(id) && !killedIds.has(id)) {
          this.spawnFadeGhost(prev.x, prev.y, prev.radius, prev.enemyId, prev.bossIndex);
        }
      }
    }
    this.prevEnemies.clear();
    for (const e of state.enemies) {
      this.prevEnemies.set(e.id, {
        x: e.x,
        y: e.y,
        radius: e.radius,
        enemyId: e.enemyId,
        bossIndex: e.bossIndex,
      });
    }

    if (state.phase === "paused") {
      return;
    }

    this.elapsedMs += dtMs;

    // 持续态特效：奔跑脚底水花
    const isActivePhase = state.phase === "playing" || state.phase === "wave_sweep";
    if (isActivePhase) {
      if (this.simpleSteps && !state.player.dashTicks) {
        if (state.player.moving) {
          this.footstepTimerMs -= dtMs;
          if (this.footstepTimerMs <= 0) {
            this.footstepTimerMs = 75;
            this.spawnParticle(
              playerX + (Math.random() - 0.5) * 16,
              playerY + 33,
              -state.player.facingX * 28 + (Math.random() - 0.5) * 24,
              -12 - Math.random() * 18,
              240 + Math.random() * 80,
              3.2,
              0x7dd3fc,
              "dot",
            );
          }
        }
      }
    }

    // 衰减受击闪白、炮台与武器后坐力，清理过期飘字堆叠计数
    for (const [id, remaining] of this.enemyFlashMs) {
      const next = remaining - dtMs;
      if (next <= 0) this.enemyFlashMs.delete(id);
      else this.enemyFlashMs.set(id, next);
    }
    for (const [id, remaining] of this.turretRecoilMs) {
      const next = remaining - dtMs;
      if (next <= 0) this.turretRecoilMs.delete(id);
      else this.turretRecoilMs.set(id, next);
    }
    for (const [id, entry] of this.enemyTextStack) {
      if (this.elapsedMs - entry.lastMs > ENEMY_TEXT_STAGGER_WINDOW_MS) {
        this.enemyTextStack.delete(id);
      }
    }
    for (let i = 0; i < this.weaponRecoilMs.length; i++) {
      const v = this.weaponRecoilMs[i] ?? 0;
      this.weaponRecoilMs[i] = v > dtMs ? v - dtMs : 0;
    }

    // 步进对象池
    const drag = Math.pow(0.06, dtSec);
    for (const p of this.particles) {
      if (!p.active) continue;
      p.ageMs += dtMs;
      if (p.ageMs >= p.lifeMs) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.vx *= drag;
      p.vy *= drag;
    }

    for (const t of this.floatingTexts) {
      if (!t.active) continue;
      t.ageMs += dtMs;
      if (t.ageMs >= t.lifeMs) {
        t.active = false;
        continue;
      }
      t.x += t.vx * dtSec;
      t.y += t.vy * dtSec;
      t.vy *= Math.pow(0.2, dtSec);
    }

    for (const f of this.fadeGhosts) {
      if (!f.active) continue;
      f.ageMs += dtMs;
      if (f.ageMs >= f.lifeMs) f.active = false;
    }

    for (const s of this.shockwaves) {
      if (!s.active) continue;
      s.ageMs += dtMs;
      if (s.ageMs >= s.lifeMs) s.active = false;
    }

    for (const beam of this.beams) {
      if (!beam.active) continue;
      beam.ageMs += dtMs;
      if (beam.ageMs >= beam.lifeMs) beam.active = false;
    }

    for (const ex of this.explosions) {
      if (!ex.active) continue;
      ex.ageMs += dtMs;
      if (ex.ageMs >= ex.lifeMs) ex.active = false;
    }

    // 衰减震屏
    if (this.shakeMagnitude > 0) {
      this.shakeMagnitude *= Math.pow(0.0005, dtSec);
      if (this.shakeMagnitude < 0.15) {
        this.shakeMagnitude = 0;
        this.shakeX = 0;
        this.shakeY = 0;
      } else {
        const angle = Math.random() * Math.PI * 2;
        this.shakeX = Math.cos(angle) * this.shakeMagnitude;
        this.shakeY = Math.sin(angle) * this.shakeMagnitude;
      }
    }
  }

  hasResidualEffects(): boolean {
    if (this.shakeMagnitude > 0 || this.shakeX !== 0 || this.shakeY !== 0) return true;
    if (this.enemyFlashMs.size > 0 || this.turretRecoilMs.size > 0) return true;
    if (this.particles.some((p) => p.active)) return true;
    if (this.floatingTexts.some((t) => t.active)) return true;
    if (this.fadeGhosts.some((f) => f.active)) return true;
    if (this.shockwaves.some((s) => s.active)) return true;
    if (this.beams.some((b) => b.active)) return true;
    if (this.explosions.some((ex) => ex.active)) return true;
    return false;
  }

  /** 有自己图集的 Boss 头顶离圆心多高，其他怪返回 null。 */
  private drawnTop(enemyId: EnemyId, id: EntityId) {
    if (enemyId === "gpt_boss") return this.gptTop;
    if (enemyId === "grok_elite") return this.queenTop;
    if (enemyId !== "gemini_twin" || !this.twinTops) return null;
    return this.twinTops[this.prevEnemies.get(id)?.bossIndex === 1 ? 1 : 0];
  }

  private critNear(x: number, y: number) {
    return this.floatingTexts.some(
      (t) => t.active && t.kind === "crit" && Math.abs(t.x - x) < 44 && Math.abs(t.y - y) < CRIT_LINE - 1,
    );
  }

  bumpShake(magnitude: number): void {
    if (magnitude > this.shakeMagnitude) {
      this.shakeMagnitude = Math.min(8, magnitude);
    }
  }

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    lifeMs: number,
    size: number,
    color: number,
    shape: "dot" | "diamond",
  ): void {
    const slot = this.particles[this.particleCursor]!;
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.ageMs = 0;
    slot.lifeMs = lifeMs;
    slot.size = size;
    slot.color = color;
    slot.shape = shape;
  }

  private nextEnemyTextStagger(enemyId: EntityId): {
    offsetX: number;
    offsetY: number;
    driftVx: number;
  } {
    const existing = this.enemyTextStack.get(enemyId);
    const index =
      existing && this.elapsedMs - existing.lastMs <= ENEMY_TEXT_STAGGER_WINDOW_MS
        ? existing.count
        : 0;
    this.enemyTextStack.set(enemyId, { count: index + 1, lastMs: this.elapsedMs });

    const slot = index % ENEMY_TEXT_STAGGER_X_OFFSETS.length;
    const offsetX = ENEMY_TEXT_STAGGER_X_OFFSETS[slot] ?? 0;
    const offsetY = -slot * ENEMY_TEXT_STAGGER_Y_STEP;
    const driftVx = offsetX === 0 ? 0 : Math.sign(offsetX) * 16;
    return { offsetX, offsetY, driftVx };
  }

  private spawnFloatingText(
    x: number,
    y: number,
    text: string,
    kind: FloatingTextKind,
    extraVx = 0,
  ): void {
    const slot = this.floatingTexts[this.textCursor]!;
    this.textCursor = (this.textCursor + 1) % MAX_FLOATING_TEXTS;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = extraVx + (Math.random() - 0.5) * (kind === "crit" ? 20 : 10);
    slot.vy = kind === "crit" ? -72 : kind === "player_hit" ? -64 : -52;
    slot.ageMs = 0;
    slot.lifeMs = kind === "crit" ? 620 : kind === "player_hit" ? 680 : 480;
    slot.text = text;
    slot.kind = kind;
  }

  private spawnFadeGhost(
    x: number,
    y: number,
    radius: number,
    enemyId: EnemyId,
    bossIndex: number,
  ): void {
    const slot = this.fadeGhosts[this.fadeCursor]!;
    this.fadeCursor = (this.fadeCursor + 1) % MAX_FADE_GHOSTS;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.radius = radius;
    slot.enemyId = enemyId;
    slot.bossIndex = bossIndex;
    slot.ageMs = 0;
    slot.lifeMs = 440;
  }

  private spawnShockwave(
    x: number,
    y: number,
    startRadius: number,
    endRadius: number,
    color: number,
    lifeMs: number,
  ): void {
    const slot = this.shockwaves[this.shockwaveCursor]!;
    this.shockwaveCursor = (this.shockwaveCursor + 1) % MAX_SHOCKWAVES;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.startRadius = startRadius;
    slot.endRadius = endRadius;
    slot.color = color;
    slot.ageMs = 0;
    slot.lifeMs = lifeMs;
  }

  private spawnBeam(x1: number, y1: number, x2: number, y2: number, tier: Tier, branch: boolean): void {
    const slot = this.beams[this.beamCursor]!;
    this.beamCursor = (this.beamCursor + 1) % MAX_BEAMS;
    slot.active = true;
    slot.branch = branch;
    slot.x1 = x1;
    slot.y1 = y1;
    slot.x2 = x2;
    slot.y2 = y2;
    slot.tier = tier;
    slot.ageMs = 0;
    slot.lifeMs = 185;
  }

  private spawnExplosion(x: number, y: number, radius: number): void {
    const slot = this.explosions[this.explosionCursor]!;
    this.explosionCursor = (this.explosionCursor + 1) % MAX_EXPLOSIONS;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.radius = radius;
    slot.ageMs = 0;
    slot.lifeMs = 260;
  }
}
