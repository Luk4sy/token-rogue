import { mirrorStep, PUSH_OFF, sampleStep, strideLength, strideScale } from "./gait";
import { Spring } from "./spring";
import type { RenderFrame } from "../contract/types";

export type Pose = "idle" | "run" | "dash" | "hit" | "celebrate" | "death" | "victory";
const toward = (a: number, b: number, rate: number, ms: number) => b + (a - b) * Math.exp((-rate * ms) / 1000);
const TAU = Math.PI * 2;
/** 转身时头先转，身体隔这么久翻过去。 */
const TURN_LEAD = 42;
const TURN = 130;
const HIT = 260;
export const CHEER = 480;
/** 庆祝、阵亡、通关先在侧身上下蹲，压到最低这一刻整套换成正面。 */
export const FACE_FRONT = 50;
/** 升级时若一直在跑，庆祝最多等这么久，过时作罢。 */
const CHEER_WAIT = 2500;

/** 只读快照，不跨帧持有引擎对象。开火是上身通道，独立于步态。 */
export class HeroMotion {
  pose: Pose = "idle";
  age = 0;
  clock = 0;
  /** 步态相位，一圈两步。倒退时往回走，踩地的脚始终钉在地面。 */
  stride = 0;
  /** 随移速变化的步幅倍数。 */
  reach = 1;
  /** 0 站立，1 跑步。 */
  run = 0;
  moving = false;
  /** 站姿里踩在前面的腿，0 远侧，1 近侧。停步时就近落脚，不交叉换腿。 */
  front = 0;
  flip = -1;
  /** 头的朝向，转身时先于身体。 */
  look = -1;
  /** 本帧画面上走过的水平距离。 */
  stepX = 0;
  turn = 0;
  turnAge = 200;

  // 下列弹簧存画面坐标里的横向量，翻身时不跟着镜像，所以前后两帧接得上。
  readonly lean = new Spring(21, 0.5);
  readonly neck = new Spring(27, 0.62);
  readonly hair = new Spring(14, 0.34);
  readonly tail = new Spring(11.5, 0.3);
  readonly skirt = new Spring(19, 0.36);
  readonly curl = new Spring(23, 0.24);
  /** 屈膝下沉的像素。 */
  readonly crouch = new Spring(25, 0.55);
  /** 换正面前后全身压扁的比例，两边接近才看不出换图。 */
  readonly tuck = new Spring(44, 0.75);
  /** 发尾裙摆行进波的相位与强度。 */
  wave = 0;
  flutter = 0;

  blink = false;
  blinkAmount = 0;
  private nextBlink = 2100;

  aim = 0;
  rear = false;
  fromBehind = false;
  shotX = 0;
  shotY = 0;
  shotKind = "";
  shotAngle = 0;
  shotAge = Infinity;
  fire = 0;
  /** 施法手：收肘预备、向前送、出手后的反冲。连发时速度累加，姿势不会跳回起点。 */
  readonly cock = new Spring(46, 0.9);
  readonly thrust = new Spring(24, 0.8);
  readonly recoil = new Spring(28, 0.36);
  private readonly arm = new Spring(30, 0.81);
  private released = true;

  readonly hurt = new Spring(24, 0.42);
  /** 受击后仰的横向方向，画面坐标。 */
  knock = 0;
  knockX = 0;
  knockY = 0;

  slide = 0;
  /** 侧身骨骼向前扑的程度，换成趴滑整图时约 0.65，此时躯干前倾约 55°。 */
  dive = 0;
  /** 正在用趴滑整图。 */
  prone = false;
  /** 趴滑时上身抬起的程度，起扑和收尾为 1，滑行中为 0。 */
  rise = 0;
  private plunge = 0;
  private recover = 1;
  dashX = 0;
  dashY = 0;
  dashFacing = 1;

  private facing = -1;
  private directionAge = 200;
  private turnTarget = -1;
  private initialized = false;
  private runId = -1;
  /** 本帧刚换了新一局，外层据此丢掉自己记的上一帧位置。 */
  fresh = false;
  /** 待播庆祝剩余的等待时间。商店期间不流逝，开波后再播。 */
  private celebrate = 0;
  private lastX = 0;
  private lastY = 0;

  /** 正面整套零件在场。 */
  frontal = false;

  get hurting() {
    return (this.pose === "hit" && this.age < 190) || (this.pose === "death" && !this.frontal);
  }

  /** 把画面坐标的横向量换成「朝前为正」。 */
  ahead(spring: Spring, side = this.flip) {
    return -spring.value * side;
  }

  update({ state, events, deltaMs }: RenderFrame, x = state.player.x, y = state.player.y) {
    const p = state.player;
    let start = events.length - 1;
    while (start >= 0 && events[start]?.type !== "run_started") start--;
    if (this.runId !== state.runId || start >= 0) {
      Object.assign(this, new HeroMotion());
      this.fresh = true;
      this.runId = state.runId;
      this.lastX = x;
      this.lastY = y;
    } else this.fresh = false;
    if (state.phase === "paused") return;
    const dt = Math.max(0, Math.min(deltaMs, 50));
    this.clock += dt;
    this.age += dt;
    this.shotAge += dt;
    let hit = false;
    for (let i = start + 1; i < events.length; i++) {
      const e = events[i]!;
      if (e.type === "level_gained" || e.type === "weapon_merged") this.celebrate = CHEER_WAIT;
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
        this.released = false;
        // 手已经伸着时只轻轻一缩，连发像连续推掌。
        this.cock.kick(0.85 - 0.55 * this.fire);
        this.thrust.kick(1);
      }
    }

    // 画面实际走过的距离，已含引擎两步之间的插值。瞬移不计步。
    let dx = x - this.lastX,
      dy = y - this.lastY;
    this.lastX = x;
    this.lastY = y;
    if (Math.hypot(dx, dy) > 60) dx = dy = 0;
    this.stepX = dx;
    const speed = Math.hypot(p.x - p.prevX, p.y - p.prevY) * 60;

    if (state.phase === "playing") this.celebrate = Math.max(0, this.celebrate - dt);
    const before = this.frontal,
      previous = this.pose;
    const next = this.choose(state, hit, speed);
    if (next !== this.pose || (hit && next === "hit")) this.age = 0;
    this.pose = next;
    this.frontal =
      (next === "celebrate" || next === "death" || next === "victory") && this.age >= FACE_FRONT;
    if (next !== previous && (next === "celebrate" || next === "victory")) this.crouch.kick(8);
    // 正面落地后换回侧身，接着把余下的压缩弹完。
    if (before && !this.frontal) {
      this.crouch.kick(4);
      this.tuck.value = 0.09;
    }
    this.tuck.follow((next === "celebrate" || next === "victory") && !this.frontal ? 0.12 : 0, dt);
    if (next === "death" && next !== previous) {
      if (previous !== "hit") this.knock = this.flip;
      this.hurt.kick(1.2);
    }
    if (hit && next !== "death") {
      // 上下方向的击退也要看得出后仰。
      this.knock = Math.abs(this.knockX) > 0.35 ? this.knockX : 0.7 * this.flip;
      this.hurt.kick(1);
      this.crouch.kick(3);
      this.hair.speed -= this.knock * 16;
      this.tail.speed -= this.knock * 12;
    }

    this.steer(p, dt);
    const moving = next === "run" || (next === "hit" && p.moving && speed > 20);
    if (moving !== this.moving) {
      this.moving = moving;
      this.crouch.kick(moving ? 3 : 4.6);
      // 站姿的后脚就是第一步的蹬地脚，不用先并拢再迈。
      if (moving && this.run < 0.35) this.stride = PUSH_OFF + (this.front ? 0.5 : 0);
      if (!moving && this.run >= 0.35)
        this.front = Number(sampleStep(this.stride).x < sampleStep(this.stride + 0.5).x);
    }
    this.run = Math.max(0, Math.min(1, this.run + (moving ? dt / 120 : -dt / 235)));
    const away = moving && dx * this.flip > Math.abs(dy) * 0.4;
    if (moving) {
      this.reach = toward(this.reach, strideScale(speed), 14, dt);
      const step = Math.min(Math.hypot(dx, dy), (460 * dt) / 1000);
      this.stride += ((away ? -1 : 1) * step) / (strideLength * this.reach);
    }

    // 趴滑时头发尾巴照样被风带着，换回跑姿才接得上。
    const heading = -this.turnTarget * Number(moving || next === "dash") * (away && this.turnAge > TURN ? 0.25 : 1);
    this.lean.follow(heading, dt);
    this.neck.follow(heading, dt);
    this.hair.follow(heading, dt);
    this.tail.follow(heading, dt);
    this.skirt.follow(heading, dt);
    this.curl.follow(heading, dt);
    this.crouch.follow(0, dt);
    this.hurt.follow(0, dt);
    this.flutter = toward(this.flutter, moving ? 1 : 0, moving ? 14 : 4.5, dt);
    const beat = (Math.min(speed, 460) / strideLength / this.reach) * 2 * TAU;
    this.wave = (this.wave + ((2.3 + (moving ? beat - 2.3 : 3.5 * this.flutter)) * dt) / 1000) % (TAU * 100);

    if (next === "dash") {
      this.dashX = p.dashDirX;
      this.dashY = p.dashDirY;
      this.dashFacing = this.flip;
      this.slide = 1;
    } else this.slide = Math.max(0, this.slide - dt / 190);
    this.glide(next, p.dashTicks, dt);
    this.shoot(next, dt);
  }

  /** 扑下、压平、抬身、收腿四段首尾相接，换整图只发生在两边姿势最接近的时刻。 */
  private glide(next: Pose, dashTicks: number, dt: number) {
    if (next === "dash") {
      this.recover = 0;
      this.plunge = Math.min(1, this.plunge + dt / 60);
      if (!this.prone && this.plunge >= 0.65) {
        this.prone = true;
        this.rise = 1;
      } else if (this.prone) this.rise = this.lift(dashTicks <= 2, dt);
      const q = Math.min(1, this.plunge / 0.65);
      this.dive = 0.65 * (1 - (1 - q) ** 1.4);
      return;
    }
    this.plunge = 0;
    if (next !== "idle" && next !== "run") {
      this.prone = false;
      this.recover = 1;
    }
    if (this.prone) {
      this.rise = this.lift(true, dt);
      if (this.rise < 1) return;
      this.prone = false;
    } else this.recover = Math.min(1, this.recover + dt / 125);
    this.dive = 0.65 * (1 - this.recover * this.recover * (3 - 2 * this.recover));
  }

  private lift(up: boolean, dt: number) {
    return Math.max(0, Math.min(1, this.rise + (up ? dt : -dt) / 58));
  }

  private choose(state: RenderFrame["state"], hit: boolean, speed: number): Pose {
    const p = state.player;
    // 顶着墙走不动时站稳，不把腿停在半空。
    const running = p.moving && speed > 20;
    const finalSweep = state.phase === "wave_sweep" && state.wave.wave === state.config?.lastWave;
    if (state.phase === "gameover") return "death";
    if (state.phase === "victory" || (finalSweep && !p.moving)) return "victory";
    if (p.dashTicks > 0) return "dash";
    if (!finalSweep) {
      if (hit || (this.pose === "hit" && this.age < HIT)) return "hit";
      if (state.phase === "playing" && this.celebrate > 0 && !running) {
        this.celebrate = 0;
        this.age = 0;
        return "celebrate";
      }
      if (this.pose === "celebrate" && this.age < CHEER && !running) return "celebrate";
    }
    return running ? "run" : "idle";
  }

  private steer(p: RenderFrame["state"]["player"], dt: number) {
    const face = p.dashTicks ? p.dashDirX : p.facingX;
    if (Math.abs(face) > 0.12) this.facing = face > 0 ? -1 : 1;
    // 目标在背后时整体转向，施法手不横穿躯干。短暂锁定，避免摇杆抖动反复翻面。
    if (!p.dashTicks && this.shotAge < 270 && Math.abs(Math.cos(this.shotAngle)) > 0.36)
      this.facing = Math.cos(this.shotAngle) > 0 ? -1 : 1;
    this.directionAge += dt;
    if (!this.initialized || p.dashTicks) {
      this.flip = this.look = this.turnTarget = this.facing;
      this.initialized = true;
      this.turnAge = 200;
    }
    this.turnAge += dt;
    if (this.flip !== this.facing && this.directionAge >= 130 && this.turnAge >= TURN) {
      // 按键当帧头就转过去，屈膝蓄力，身体随后翻。
      this.look = this.turnTarget = this.facing;
      this.turnAge = 0;
      this.crouch.kick(3.6);
    }
    if (this.turnAge >= TURN_LEAD && this.flip !== this.turnTarget) {
      this.flip = this.turnTarget;
      this.directionAge = 0;
      this.stride = mirrorStep(this.stride);
      this.front = 1 - this.front;
    }
    this.turn = Math.sin(Math.min(1, this.turnAge / TURN) * Math.PI);
  }

  private shoot(next: Pose, dt: number) {
    this.blink = this.turnAge > 200 && this.clock >= this.nextBlink;
    if (this.clock > this.nextBlink + 105) this.nextBlink = this.clock + 1750 + Math.random() * 2600;
    if (next !== "run" && next !== "idle") this.shotAge = Infinity;
    const blinking = this.blink && next === "idle" && this.shotAge > 280;
    this.blinkAmount = toward(this.blinkAmount, blinking ? 1 : 0, 52, dt);
    const dx = -Math.cos(this.shotAngle) * this.flip;
    this.rear = dx < -0.12;
    const target = Math.max(-1.3, Math.min(1.05, Math.atan2(-Math.sin(this.shotAngle), Math.abs(dx))));
    this.aim = toward(this.aim, target, 21, dt);
    if (!this.released && this.shotAge >= 50) {
      // 出手那一刻反冲沿肩、躯干传到头发。
      this.released = true;
      if (this.shotAge < 200) {
        this.recoil.kick(1);
        this.hair.speed -= this.flip * 5;
        this.skirt.speed -= this.flip * 5;
      }
    }
    this.cock.follow(0, dt);
    this.thrust.follow(0, dt);
    this.recoil.follow(0, dt);
    this.arm.follow(this.shotAge < 190 && !this.rear ? 1 : 0, dt);
    this.fire = Math.min(1, Math.max(0, this.arm.value));
  }
}
