import { strideLength } from "./gait";
import type { RenderFrame } from "../contract/types";

export type Pose = "idle" | "run" | "dash" | "hit" | "celebrate" | "death" | "victory";
const toward = (a: number, b: number, rate: number, ms: number) => b + (a - b) * Math.exp((-rate * ms) / 1000);

// 半隐式积分，慢帧分步，恢复前台不补算后台时长。
class Spring {
  value = 0;
  speed = 0;
  follow(target: number, ms: number, frequency: number, damping = 0.82) {
    const steps = Math.ceil(ms / 8);
    const dt = ms / 1000 / Math.max(1, steps);
    for (let i = 0; i < steps; i++) {
      this.speed += ((target - this.value) * frequency ** 2 - this.speed * frequency * damping) * dt;
      this.value += this.speed * dt;
    }
  }
}

/** 只读快照，不跨帧持有引擎对象。开火是上身通道，独立于步态。 */
export class HeroMotion {
  pose: Pose = "idle";
  age = 0;
  clock = 0;
  stride = 0;
  run = 0;
  flip = -1;
  hair = new Spring();
  tail = new Spring();
  skirt = new Spring();
  curl = new Spring();
  turn = 0;
  hit = 0;
  blink = false;
  blinkAmount = 0;
  private nextBlink = 2100;
  private facing = -1;
  turnAge = 200;
  private initialized = false;
  aim = 0;
  rear = false;
  fromBehind = false;
  shotX = 0;
  shotY = 0;
  shotKind = "";
  shotAngle = 0;
  fire = 0;
  private reach = new Spring();
  shotAge = Infinity;
  knockX = 0;
  knockY = 0;
  slide = 0;
  dashX = 0;
  dashY = 0;
  dashFacing = 1;
  lean = new Spring();
  dive = 0;
  private directionAge = 200;
  private turnTarget = -1;
  launch = 0;
  private moving = false;
  private runId = -1;
  private celebrate = false;
  private target = 0;

  update({ state, events, deltaMs }: RenderFrame) {
    const p = state.player;
    let start = events.length - 1;
    while (start >= 0 && events[start]?.type !== "run_started") start--;
    if (this.runId !== state.runId || start >= 0) {
      Object.assign(this, new HeroMotion());
      this.runId = state.runId;
    }
    if (state.phase === "paused") return;
    const dt = Math.max(0, Math.min(deltaMs, 50));
    this.clock += dt;
    this.age += dt;
    this.shotAge += dt;
    let hit = false;
    for (let i = start + 1; i < events.length; i++) {
      const e = events[i]!;
      if (e.type === "level_gained" || e.type === "weapon_merged") this.celebrate = true;
      if (e.type === "player_hit") {
        hit = true;
        this.knockX = p.knockbackDirX;
        this.knockY = p.knockbackDirY;
      }
      if (e.type === "weapon_fired" && e.weaponId !== "mini_turret" && this.shotAge >= 110) {
        this.shotAngle = Math.atan2(e.targetY - e.y, e.targetX - e.x);
        this.fromBehind = Math.cos(this.shotAngle) * this.flip > 0.12;
        this.shotX = e.x;
        this.shotY = e.y;
        this.shotKind = e.weaponId;
        this.shotAge = 0;
      }
    }
    const face = p.dashTicks ? p.dashDirX : p.facingX;
    if (Math.abs(face) > 0.12) this.facing = face > 0 ? -1 : 1;
    // 目标在背后时整体转向，施法手不横穿躯干。短暂锁定，避免摇杆抖动反复翻面。
    if (!p.dashTicks && this.shotAge < 270 && Math.abs(Math.cos(this.shotAngle)) > 0.36)
      this.facing = Math.cos(this.shotAngle) > 0 ? -1 : 1;
    this.directionAge += dt;
    if (!this.initialized || p.dashTicks) {
      this.flip = this.turnTarget = this.facing;
      this.initialized = true;
      this.turnAge = 200;
    }
    if (this.flip !== this.facing && this.directionAge >= 130 && this.turnAge >= 110) {
      this.turnTarget = this.facing;
      this.turnAge = 0;
    }
    this.turnAge += dt;
    if (this.turnAge >= 50 && this.flip !== this.turnTarget) {
      this.flip = this.turnTarget;
      this.directionAge = 0;
    }
    this.turn = Math.sin(Math.min(1, this.turnAge / 110) * Math.PI);
    this.blink = this.turnAge > 200 && this.clock >= this.nextBlink;
    if (this.clock > this.nextBlink + 105) this.nextBlink = this.clock + 1750 + Math.random() * 2600;
    const finalSweep = state.phase === "wave_sweep" && state.wave.wave === state.config?.lastWave;
    let next: Pose;
    if (state.phase === "gameover") next = "death";
    else if (state.phase === "victory" || (finalSweep && !p.moving)) next = "victory";
    else if (p.dashTicks > 0) next = "dash";
    else if (finalSweep) next = "run";
    else if (hit || (this.pose === "hit" && this.age < 260)) next = "hit";
    else if (state.phase === "playing" && this.celebrate) {
      next = "celebrate";
      this.celebrate = false;
      this.age = 0;
    } else if (this.pose === "celebrate" && this.age < 520) next = "celebrate";
    else next = p.moving ? "run" : "idle";
    if (next !== this.pose || (hit && next === "hit")) this.age = 0;
    this.pose = next;
    const moving = next === "run" || (next === "hit" && p.moving);
    if (moving !== this.moving) {
      this.moving = moving;
      this.launch = moving ? 1 : -0.65;
    }
    this.launch *= Math.exp(-dt / 84);
    this.run = Math.max(0, Math.min(1, this.run + (moving ? dt / 132 : -dt / 164)));
    this.lean.follow(this.run - 0.6 * this.turn + 0.3 * this.launch, dt, 19);
    const speedPx = Math.hypot(p.x - p.prevX, p.y - p.prevY) * 60;
    if (moving) this.stride += (Math.min(speedPx, 460) * dt) / 1000 / strideLength;
    if (next === "dash") {
      this.dashX = p.dashDirX;
      this.dashY = p.dashDirY;
      this.dashFacing = this.flip;
      this.slide = 1;
      this.dive = Math.min(1, (this.age + dt) / 60);
    } else {
      this.slide = Math.max(0, this.slide - dt / 190);
      this.dive = Math.max(0, this.dive - dt / 100);
      if (next !== "idle" && next !== "run") this.dive = 0;
    }
    this.hit = toward(this.hit, next === "hit" && this.age < 115 ? 1 : 0, next === "hit" ? 25 : 32, dt);
    const bounce = Math.sin(this.stride * 4 * Math.PI) * this.run;
    const sway = Math.sin(this.clock * 0.003);
    const speed = this.run * (1 - this.turn * 2.8);
    this.hair.follow(speed + bounce * 0.6 + sway * 0.22, dt, 20);
    this.tail.follow(speed * 0.6 + Math.sin(this.stride * 2 * Math.PI) * this.run * 0.85 + sway * 0.45, dt, 15);
    this.skirt.follow(speed * 0.5 + bounce * 0.56, dt, 27);
    this.curl.follow(this.hair.value + bounce * 0.28 + sway * 0.44, dt, 24);
    if (next !== "run" && next !== "idle") {
      this.shotAge = Infinity;
    }
    this.blinkAmount = toward(
      this.blinkAmount,
      this.blink && next === "idle" && this.shotAge > 280 ? 1 : 0,
      52,
      dt,
    );
    const dx = -Math.cos(this.shotAngle) * this.flip;
    this.rear = dx < -0.12;
    this.target = Math.max(-1.3, Math.min(0.48, Math.atan2(-Math.sin(this.shotAngle), Math.abs(dx))));
    this.aim = toward(this.aim, this.target, 21, dt);
    this.reach.follow(this.shotAge < 180 && !this.rear ? 1 : 0, dt, this.shotAge < 180 ? 31 : 22, 1.62);
    this.fire = Math.min(1, Math.max(0, this.reach.value));
  }
}
