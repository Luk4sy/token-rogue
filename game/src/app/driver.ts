import type {
  CommandResult, DeepReadonly, GameCommand, GameEngine, GameEvent, GamePhase, InputFrame,
  RenderFrame, UiSnapshot,
} from "../contract/types";
import { TICKS_PER_SECOND } from "../contract/types";

export const STEP_MS = 1000 / TICKS_PER_SECOND;
export const MAX_STEPS_PER_FRAME = 3;
const SNAPSHOT_MS = 1000 / 15;

export interface DriverOptions {
  engine: GameEngine;
  takeInput(): InputFrame;
  /** 每个动画帧恰好一次，带上自上一帧以来的全部事件 */
  onFrame(frame: RenderFrame): void;
  onPhaseChange?(phase: GamePhase): void;
}

/** 固定步长驱动。自己不碰 requestAnimationFrame，由外层每帧调用 frame(now)。 */
export class GameDriver {
  private readonly options: DriverOptions;
  private lastNow: number | null = null;
  private accumulator = 0;
  private sinceSnapshot = 0;
  private hidden = false;
  /** 刚从静止阶段恢复：下一帧的间隔含有静止时间，不能算进战斗 */
  private resync = false;
  private pending: GameEvent[] = [];
  private phase: GamePhase;
  private snapshot: DeepReadonly<UiSnapshot>;
  private readonly subscribers = new Set<() => void>();

  constructor(options: DriverOptions) {
    this.options = options;
    this.phase = options.engine.getState().phase;
    this.snapshot = options.engine.getUiSnapshot();
  }

  readonly getSnapshot = () => this.snapshot;
  readonly subscribe = (listener: () => void) => {
    this.subscribers.add(listener);
    return () => { this.subscribers.delete(listener); };
  };

  readonly dispatch = (command: GameCommand): CommandResult => {
    const result = this.options.engine.dispatch(command);
    if (result.ok) {
      if (command.type === "start_run") {
        // 同一显示帧内重开时，旧局尚未交给表现层的事件不能进入新局命名空间。
        this.accumulator = 0;
        this.pending = [];
      }
      this.pending.push(...result.events);
      this.checkPhase();
      this.refreshSnapshot();
    }
    return result;
  };

  togglePause(): void {
    if (this.phase === "playing") this.dispatch({ type: "pause" });
    else if (this.phase === "paused") this.dispatch({ type: "resume" });
  }

  /** 隐藏时暂停；波末吸豆不能暂停，只停止推进，回来后继续 */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.lastNow = null;
    if (hidden && this.phase === "playing") this.dispatch({ type: "pause" });
  }

  frame(now: number): void {
    // dispatch 已同步刷新，仍保留它的事件供本帧画面和声音消费。
    const firstStepEvent = this.pending.length;
    const deltaMs = this.lastNow === null ? 0 : Math.max(0, now - this.lastNow);
    this.lastNow = now;
    if (!this.hidden) this.advance(this.resync ? 0 : deltaMs);
    this.resync = false;

    this.sinceSnapshot += deltaMs;
    const state = this.options.engine.getState();
    // 护卫落地或预警撤销时没有独立的技能结束事件，短暂重叠的墙充能须当帧接替。
    const summonEnded = this.snapshot.hud.bosses.some(b => b.activeSkill === "gpt_summon" &&
      !state.spawnMarkers.some(m => m.summonerId === b.id && m.ticksLeft > 0));
    // 阶段回调逐步执行，快照只在补步结束后读取一次，避免发布中间态。
    if (summonEnded || this.sinceSnapshot >= SNAPSHOT_MS || this.snapshot.phase !== this.phase ||
        this.pending.some((e, i) => i >= firstStepEvent &&
          (e.type === "boss_phase_changed" || e.type === "gpt_phase_changed" || e.type === "grok_enraged" ||
            e.type === "boss_skill_warned" || e.type === "boss_skill_triggered" ||
            e.type === "emp_triggered" || e.type === "combat_drop_collected" || e.type === "shield_blocked" ||
            e.type === "obstacle_spawned" || e.type === "obstacle_charge_started" || e.type === "obstacle_broken" ||
            e.type.startsWith("node_")))) {
      this.refreshSnapshot();
    }

    const events = this.pending;
    this.pending = [];
    this.options.onFrame({
      state,
      events,
      alpha: Math.min(1, this.accumulator / STEP_MS),
      deltaMs,
    });
  }

  private get advancing() {
    return this.phase === "playing" || this.phase === "wave_sweep";
  }

  private advance(deltaMs: number): void {
    if (!this.advancing) return;
    this.accumulator += deltaMs;
    // 1e-6 容忍浮点误差，否则 60Hz 下会偶尔少走一步
    const due = Math.floor(this.accumulator / STEP_MS + 1e-6);
    this.accumulator = Math.max(0, this.accumulator - due * STEP_MS);
    for (let i = 0; i < Math.min(due, MAX_STEPS_PER_FRAME) && this.advancing; i++) {
      this.pending.push(...this.options.engine.step(this.options.takeInput()));
      this.checkPhase();
    }
  }

  private checkPhase(): void {
    const phase = this.options.engine.getState().phase;
    if (phase === this.phase) return;
    const wasAdvancing = this.advancing;
    this.phase = phase;
    if (!wasAdvancing && this.advancing) this.resync = true;
    this.options.onPhaseChange?.(phase);
  }

  private refreshSnapshot(): void {
    this.sinceSnapshot = 0;
    const next = this.options.engine.getUiSnapshot();
    if (next === this.snapshot) return;
    this.snapshot = next;
    for (const listener of this.subscribers) listener();
  }
}
