import { AlphaFilter, Container, Graphics, Mesh, MeshPlane, type Sprite } from "pixi.js";
import type { DeepReadonly, EnemyState, EntityId, RenderFrame } from "../contract/types";
import { isMob, type MobAtlas, type MobId } from "./mobAtlas";
import { MobFx, WATERLINE } from "./mobFx";
import { Spring } from "./spring";
import { isEnemyPreFiring, PRE_FIRE_WINDUP_TICKS } from "./visualModel";

const TAU = Math.PI * 2;
/** 出水用时。红叉已经预告过位置，冒头要快。 */
export const RISE_MS = 280;
const LEAVE_MS = 440;
const HIT_FACE_MS = 200;
const FLASH_MS = 95;
/** 近身换表情的距离，离开时多留一点，免得在边上来回闪。 */
const NEAR = 80;
const NEAR_EXIT = 92;
/** 从水面到头顶的高度。 */
const HEIGHT: Record<MobId, number> = { popup_bug: 32, fat_slime: 46, ad_turret: 36 };
/** 走完一个循环经过的距离。 */
const STRIDE: Record<MobId, number> = { popup_bug: 25, fat_slime: 34, ad_turret: 26 };

const smooth = (a: number, b: number, rate: number, ms: number) => b + (a - b) * Math.exp((-rate * ms) / 1000);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const fract = (n: number) => n - Math.floor(n);

/** 一步：脚先贴着地向后划，再抬起来送到前面。away 从 1 到 -1，up 是抬脚高度。 */
export function paddle(phase: number, stance = 0.56) {
  const p = fract(phase);
  if (p < stance) return { away: 1 - (2 * p) / stance, up: 0 };
  const q = (p - stance) / (1 - stance);
  return { away: -Math.cos(Math.PI * q), up: Math.sin(Math.PI * q) };
}

/** 一只杂兵的动作状态。只读快照，不影响引擎。 */
export abstract class Mob {
  readonly view = new Container();
  abstract readonly kind: MobId;
  id: EntityId = -1;
  /** 每只固定的 0 到 1，用来错开相位和快慢。 */
  seed = 0;
  clock = 0;
  gait = 0;
  dirX = 0;
  dirY = 0;
  near = false;
  hitMs = 0;
  jolt = new Spring(33, 0.3);
  pop = new Spring(27, 0.36);
  joltX = 0;
  joltY = 0;
  /** 离场淡出已过的时间，负数表示还在场。 */
  leaving = -1;
  protected x = 0;
  protected y = 0;

  begin(id: EntityId, x: number, y: number) {
    this.id = id;
    this.seed = fract(id * 0.61803399);
    this.clock = 0;
    this.gait = this.seed;
    this.x = x;
    this.y = y;
    this.dirX = this.dirY = this.hitMs = 0;
    this.near = false;
    this.leaving = -1;
    this.jolt = new Spring(33, 0.3);
    this.pop = new Spring(27, 0.36);
  }

  hit(fromX: number, fromY: number) {
    const d = Math.hypot(this.x - fromX, this.y - fromY) || 1;
    this.joltX = (this.x - fromX) / d;
    this.joltY = (this.y - fromY) / d;
    this.hitMs = HIT_FACE_MS;
    // 连续受击时补一脚，不无限叠高。
    this.jolt.kick(1 - 0.65 * Math.min(1, Math.abs(this.jolt.value)));
  }

  update(e: DeepReadonly<EnemyState>, x: number, y: number, dt: number, alpha: number, playerX: number, playerY: number) {
    const dx = x - this.x,
      dy = y - this.y,
      step = Math.hypot(dx, dy);
    this.x = x;
    this.y = y;
    this.clock += dt;
    this.hitMs = Math.max(0, this.hitMs - dt);
    if (step < 60) this.gait += (step / STRIDE[this.kind]) * (0.94 + 0.12 * this.seed);
    const pace = dt ? Math.min(1, step / dt / 0.03) : 0;
    if (dt) {
      this.dirX = smooth(this.dirX, step ? (dx / step) * pace : 0, 11, dt);
      this.dirY = smooth(this.dirY, step ? (dy / step) * pace : 0, 11, dt);
    }
    const gap = Math.hypot(playerX - x, playerY - y);
    const near = gap <= (this.near ? NEAR_EXIT : NEAR);
    if (near !== this.near) {
      this.near = near;
      this.pop.kick(near ? 1 : 0.5);
    }
    this.jolt.follow(0, dt);
    this.pop.follow(0, dt);
    this.view.position.set(x, y + this.sunk);
    this.view.scale.set(e.radius / { popup_bug: 15, fat_slime: 24, ad_turret: 18 }[this.kind]);
    this.pose(e, dt, alpha, Math.atan2(playerY - y, playerX - x));
  }

  /** 水面在场地里的高度。 */
  get waterline() {
    return this.y + WATERLINE[this.kind];
  }

  get rising() {
    return this.clock < RISE_MS;
  }

  /** 出水时还沉在水面下多少，冒过头一点再落回。 */
  private get sunk() {
    if (!this.rising) return 0;
    const q = this.clock / RISE_MS - 1;
    return HEIGHT[this.kind] * -(2.5 * q ** 3 + 1.5 * q ** 2);
  }

  protected get flash() {
    return Math.max(0, 1 - (HIT_FACE_MS - this.hitMs) / FLASH_MS) * Number(this.hitMs > 0);
  }

  protected abstract pose(e: DeepReadonly<EnemyState>, dt: number, alpha: number, aim: number): void;
}

type Limb = { node: Sprite; x: number; y: number; angle: number; side: number; footX: number; footY: number };

function limbs(atlas: MobAtlas, pose: string, part: string): Limb[] {
  const foot = atlas.joint(part, "foot");
  return atlas
    .pose(pose)
    .filter((p) => p.part === part)
    .map(({ x, y, angle, side }) => {
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      return {
        node: atlas.sprite(part), x, y, angle, side,
        footX: foot.x * side * cos - foot.y * sin,
        footY: foot.x * side * sin + foot.y * cos,
      };
    });
}

/** 把脚移到指定偏移处：整条腿绕根部转，长短略微伸缩。 */
function reach({ node, x, y, angle, side, footX, footY }: Limb, dx: number, dy: number) {
  const turn = wrap(Math.atan2(footY + dy, footX + dx) - Math.atan2(footY, footX));
  const long = Math.min(1.35, Math.max(0.72, Math.hypot(footX + dx, footY + dy) / Math.hypot(footX, footY)));
  node.position.set(x, y);
  node.rotation = angle + turn;
  node.scale.set(0.25 * side * long, 0.25 * long);
}

/** 受击提亮：同一张图叠加发白，轮廓不变。 */
function glowOf(atlas: MobAtlas, part: string) {
  const glow = atlas.sprite(part);
  glow.blendMode = "add";
  glow.visible = false;
  return glow;
}
function shine(glow: Container, amount: number) {
  glow.visible = amount > 0;
  glow.alpha = 0.85 * amount;
}

/** 弹窗虫：六条腿分两组交替划水，窗口左右晃。 */
export class Bug extends Mob {
  readonly kind = "popup_bug";
  readonly legs: Limb[];
  readonly body: Sprite;
  private readonly glow: Sprite;

  constructor(private atlas: MobAtlas) {
    super();
    this.legs = limbs(atlas, "bug_move", "bug_leg");
    this.body = atlas.sprite("bug_move");
    this.glow = glowOf(atlas, "bug_hit");
    this.view.addChild(...this.legs.map((l) => l.node), this.body, this.glow);
  }

  protected pose() {
    const { jolt, pop, dirX, dirY, gait } = this;
    const moving = Math.min(1, Math.hypot(dirX, dirY));
    const idle = this.clock * 0.0011 + this.seed;
    this.legs.forEach((leg, i) => {
      // 左上、左下和右中一组，其余一组，始终有三条腿撑着。
      const group = ((i % 3) + (i > 2 ? 1 : 0)) % 2;
      const stroke = paddle(gait + group / 2 + (i % 3) * 0.05);
      const drift = Math.sin(TAU * (idle + group / 2)) * (1 - moving);
      reach(
        leg,
        dirX * stroke.away * 4.6 - this.joltX * jolt.value * 2.5,
        dirY * stroke.away * 4.6 + drift * 1.6 - stroke.up * 2.6 * moving - jolt.value * 2 * leg.side * this.joltX,
      );
    });
    const sway = Math.sin(TAU * gait) * moving + 0.35 * Math.sin(TAU * idle);
    this.body.position.set(
      sway * 1.5 + this.joltX * jolt.value * 5.5,
      -1 - 0.8 * (1 - Math.cos(2 * TAU * gait)) * moving + this.joltY * jolt.value * 4,
    );
    this.body.rotation = 0.085 * sway + 0.08 * dirX + jolt.value * 0.42 * (this.joltX < 0 ? -1 : 1);
    this.body.scale.set(0.25 * (1 + 0.1 * pop.value + 0.03 * sway), 0.25 * (1 + 0.16 * pop.value - 0.03 * sway));
    const face = this.hitMs > 0 ? "bug_hit" : this.near ? "bug_near" : "bug_move";
    this.body.texture = this.atlas.textures[face]!;
    this.glow.position.copyFrom(this.body.position);
    this.glow.rotation = this.body.rotation;
    this.glow.scale.copyFrom(this.body.scale);
    shine(this.glow, this.flash);
  }
}

const COLUMNS = 9;
const ROWS = 7;

/** 胖史莱姆：一鼓一瘪往前挪。网格的底边始终贴地，只有上面变形。 */
export class Slime extends Mob {
  readonly kind = "fat_slime";
  readonly faces: Record<"slime_move" | "slime_near" | "slime_hit", MeshPlane>;
  private readonly rest = new Map<MeshPlane, Float32Array>();
  private readonly glow: Mesh;

  constructor(atlas: MobAtlas) {
    super();
    const make = (name: string) => {
      const texture = atlas.textures[name]!;
      const mesh = new MeshPlane({ texture, verticesX: COLUMNS, verticesY: ROWS });
      const base = mesh.geometry.positions.slice();
      for (let i = 0; i < base.length; i += 2) {
        base[i] = (base[i]! - texture.width / 2) / 4;
        base[i + 1] = WATERLINE.fat_slime - (texture.height - base[i + 1]!) / 4;
      }
      this.rest.set(mesh, base);
      return mesh;
    };
    this.faces = { slime_move: make("slime_move"), slime_near: make("slime_near"), slime_hit: make("slime_hit") };
    this.glow = new Mesh({ geometry: this.faces.slime_hit.geometry, texture: atlas.textures.slime_hit! });
    this.glow.blendMode = "add";
    this.glow.visible = false;
    this.view.addChild(...Object.values(this.faces), this.glow);
  }

  protected pose() {
    const { jolt, pop, dirX, dirY, gait } = this;
    const face = this.hitMs > 0 ? "slime_hit" : this.near ? "slime_near" : "slime_move";
    for (const [name, mesh] of Object.entries(this.faces)) mesh.visible = name === face;
    const mesh = this.faces[face],
      rest = this.rest.get(mesh)!,
      v = mesh.geometry.positions;
    const moving = Math.min(1, Math.hypot(dirX, dirY));
    const turn = TAU * gait,
      breath = this.clock * 0.0034 + this.seed * TAU;
    const swell = 0.15 * Math.sin(turn) * moving + 0.035 * Math.sin(breath);
    // 肚子比头顶晚一拍才鼓，像装着水。
    const belly = 0.15 * Math.sin(turn - 0.9) * moving + 0.035 * Math.sin(breath - 0.6);
    const tall = 1 + swell + 0.13 * pop.value - 0.2 * jolt.value;
    const ground = WATERLINE.fat_slime,
      half = 24;
    for (let i = 0; i < v.length; i += 2) {
      const x = rest[i]!,
        y = rest[i + 1]!;
      const up = Math.max(0, (ground - y) / 44),
        side = x / half;
      const wide = 1 - 0.85 * belly * (1 - 0.55 * up) - 0.1 * pop.value * (1 - up) + 0.2 * jolt.value * (1 - 0.5 * up);
      const lag = up ** 1.5;
      const dent = jolt.value * 6 * up * Math.exp(-((side + this.joltX * 0.6) ** 2) / 0.18);
      v[i] =
        x * wide -
        dirX * lag * (3.2 + 3.6 * Math.cos(turn)) +
        dirX * (1 - up) * 1.8 * Math.sin(turn) +
        lag * 1.2 * Math.sin(breath * 1.7 - up * 2) +
        this.joltX * lag * jolt.value * 9;
      v[i + 1] = ground - (ground - y) * tall + dent - dirY * lag * 2.2 * Math.cos(turn);
    }
    mesh.geometry.getBuffer("aPosition").update();
    shine(this.glow, this.flash);
  }
}

/** 喇叭炮台：三条腿轮流挪，喇叭跟着目标转。 */
export class Turret extends Mob {
  readonly kind = "ad_turret";
  readonly legs: Limb[];
  readonly base: Sprite;
  readonly horn: Sprite;
  private readonly glow: Sprite;
  readonly recoil = new Spring(30, 0.34);
  private readonly mount: { x: number; y: number };
  private readonly rest: { x: number; y: number };
  private readonly muzzle: number;
  /** 喇叭朝向，弧度。 */
  aim = 0;
  private firedMs = 0;

  constructor(private atlas: MobAtlas) {
    super();
    this.legs = limbs(atlas, "turret_move", "strut");
    this.base = atlas.sprite("base");
    this.horn = atlas.sprite("horn");
    this.glow = glowOf(atlas, "horn");
    const pose = atlas.pose("turret_move");
    this.mount = pose.find((p) => p.part === "horn")!;
    this.rest = pose.find((p) => p.part === "base")!;
    this.muzzle = atlas.joint("horn", "muzzle").x;
    this.view.addChild(...this.legs.map((l) => l.node), this.base, this.horn, this.glow);
  }

  begin(id: EntityId, x: number, y: number) {
    super.begin(id, x, y);
    this.aim = NaN;
    this.firedMs = 0;
    this.recoil.value = this.recoil.speed = 0;
  }

  /** 沿真实弹道方向开火，返回喇叭口的位置。 */
  fire(angle: number) {
    this.aim = angle;
    this.firedMs = 90;
    this.recoil.kick(1);
    return {
      x: this.x + this.mount.x + Math.cos(angle) * this.muzzle,
      y: this.y + this.mount.y + Math.sin(angle) * this.muzzle,
    };
  }

  protected pose(e: DeepReadonly<EnemyState>, dt: number, alpha: number, target: number) {
    const { jolt, recoil, dirX, dirY, gait } = this;
    recoil.follow(0, dt);
    this.firedMs = Math.max(0, this.firedMs - dt);
    const charging = isEnemyPreFiring(e);
    const charge = charging ? Math.min(1, Math.max(0, 1 - (e.shotCooldownTicks + 1 - alpha) / PRE_FIRE_WINDUP_TICKS)) : 0;
    // 平时慢慢跟，蓄力时跟紧，出手方向才和红球一致。
    if (Number.isNaN(this.aim)) this.aim = target;
    else if (!this.firedMs) this.aim += wrap(target - this.aim) * (1 - Math.exp((-(charging ? 26 : 9) * dt) / 1000));
    const moving = Math.min(1, Math.hypot(dirX, dirY));
    this.legs.forEach((leg, i) => {
      const stroke = paddle(gait + i / 3, 0.67);
      const outward = Math.sign(leg.footX) * (1.4 * charge + 1.6 * Math.max(0, recoil.value));
      reach(
        leg,
        dirX * stroke.away * 3.4 + outward - this.joltX * jolt.value * 1.5,
        dirY * stroke.away * 3 - stroke.up * 3 * moving,
      );
    });
    const cos = Math.cos(this.aim),
      sin = Math.sin(this.aim);
    const bob = Math.sin(TAU * gait * 3) * 0.5 * moving + 0.35 * Math.sin(this.clock * 0.004 + this.seed * TAU);
    const pushX = -cos * recoil.value * 1.6 + this.joltX * jolt.value * 2.4,
      pushY = -sin * recoil.value * 1.2 + this.joltY * jolt.value * 2;
    this.base.position.set(this.rest.x + pushX, this.rest.y + bob + pushY + charge * 0.8);
    this.base.rotation = 0.04 * Math.sin(TAU * gait) * moving + jolt.value * 0.16 * (this.joltX < 0 ? -1 : 1);
    const back = 2.6 * charge + 6.5 * recoil.value;
    const shake = charge * 0.55 * Math.sin(this.clock * 0.11);
    this.horn.position.set(
      this.mount.x + pushX - cos * back - sin * shake,
      this.mount.y + bob + pushY - sin * back + cos * shake,
    );
    this.horn.rotation = this.aim - jolt.value * 0.55 * (this.joltX < 0 ? -1 : 1);
    this.horn.scale.set(
      0.25 * (1 - 0.13 * charge - 0.12 * recoil.value),
      0.25 * (1 + 0.07 * charge + 0.13 * recoil.value),
    );
    this.horn.texture = this.atlas.textures[charging || this.firedMs > 0 ? "horn_lit" : "horn"]!;
    this.glow.position.copyFrom(this.horn.position);
    this.glow.rotation = this.horn.rotation;
    this.glow.scale.copyFrom(this.horn.scale);
    // 蓄力越满越亮，受击也借这一层提亮。
    shine(this.glow, Math.max(this.flash, 0.4 * charge * charge));
  }
}

/** 场上全部杂兵：按编号认领，离场归还复用，对象数量只取决于同屏峰值。 */
export class Mobs {
  /** 从后往前：离场淡出、正在出水、站在场上。 */
  readonly view = new Container();
  readonly fx: MobFx;
  readonly live = new Map<EntityId, Mob>();
  private readonly gone: Mob[] = [];
  private readonly spare: Record<MobId, Mob[]> = { popup_bug: [], fat_slime: [], ad_turret: [] };
  private readonly field = new Container();
  private readonly rising = new Container();
  private readonly surface = new Graphics();
  private readonly fading = new Container();
  private readonly fade = new AlphaFilter({ alpha: 1, resolution: "inherit", antialias: "inherit" });
  private runId = -1;

  constructor(private atlas: MobAtlas) {
    this.fx = new MobFx(atlas);
    // 整层一起淡，零件交叠处不会透出底下的腿。
    this.fading.filters = [this.fade];
    this.fading.visible = this.rising.visible = false;
    this.rising.mask = this.surface;
    this.view.addChild(this.fading, this.surface, this.rising, this.field);
  }

  destroy() {
    this.fade.destroy();
  }

  /** 已建对象数，用来核对反复重开时不增长。 */
  get size() {
    return this.live.size + this.gone.length + Object.values(this.spare).reduce((n, list) => n + list.length, 0);
  }

  private take(id: EntityId, kind: MobId, x: number, y: number) {
    const mob =
      this.spare[kind].pop() ??
      (kind === "popup_bug" ? new Bug(this.atlas) : kind === "fat_slime" ? new Slime(this.atlas) : new Turret(this.atlas));
    mob.begin(id, x, y);
    mob.view.visible = true;
    this.rising.addChild(mob.view);
    this.live.set(id, mob);
    return mob;
  }

  private release(mob: Mob) {
    mob.view.visible = false;
    this.field.addChild(mob.view);
    this.spare[mob.kind].push(mob);
  }

  private clear() {
    for (const mob of [...this.live.values(), ...this.gone]) this.release(mob);
    this.live.clear();
    this.gone.length = 0;
    this.fx.reset();
  }

  update({ state, events, alpha, deltaMs }: RenderFrame, playerX: number, playerY: number) {
    let start = events.length - 1;
    while (start >= 0 && events[start]!.type !== "run_started") start--;
    if (state.runId !== this.runId || start >= 0) {
      this.clear();
      this.runId = state.runId;
    }
    const dt = state.phase === "paused" ? 0 : Math.min(50, Math.max(0, deltaMs));
    this.fx.update(dt);

    for (const event of events.slice(start + 1)) {
      if (event.type !== "enemy_killed" || !isMob(event.enemyId)) continue;
      const mob = this.live.get(event.id);
      this.fx.kill(event.enemyId, event.x, event.y, fract(event.id * 0.61803399), mob instanceof Turret ? mob.aim || 0 : 0);
      if (mob) this.release(mob);
      this.live.delete(event.id);
    }

    const present = new Set<EntityId>();
    for (const e of state.enemies) {
      if (!isMob(e.enemyId)) continue;
      present.add(e.id);
      const x = e.prevX + (e.x - e.prevX) * alpha,
        y = e.prevY + (e.y - e.prevY) * alpha;
      let mob = this.live.get(e.id);
      if (!mob) {
        mob = this.take(e.id, e.enemyId, x, y);
        this.fx.emerge(e.enemyId, x, y);
      }
      for (let i = start + 1; i < events.length; i++) {
        const event = events[i]!;
        if (event.type === "enemy_hit" && event.id === e.id) mob.hit(playerX, playerY);
        if (event.type === "enemy_fired" && event.id === e.id && mob instanceof Turret) {
          const angle = shotAngle(state, event.x, event.y) ?? Math.atan2(playerY - event.y, playerX - event.x);
          const mouth = mob.fire(angle);
          this.fx.shout(mouth.x, mouth.y, angle);
        }
      }
      const wasRising = mob.view.parent === this.rising;
      mob.update(e, x, y, dt, alpha, playerX, playerY);
      if (wasRising && !mob.rising) this.field.addChild(mob.view);
    }

    // v7 远离回收不播放离场特效，只有清波才进入淡出层。
    const sweep = state.phase === "wave_sweep" || events.some(e => e.type === "wave_cleared");
    for (const [id, mob] of this.live) {
      if (present.has(id)) continue;
      this.live.delete(id);
      if (!sweep) {
        this.release(mob);
        continue;
      }
      mob.leaving = 0;
      this.gone.push(mob);
      this.fading.addChild(mob.view);
    }
    for (let i = this.gone.length - 1; i >= 0; i--) {
      const mob = this.gone[i]!;
      mob.leaving += dt;
      if (mob.leaving >= LEAVE_MS) {
        this.gone.splice(i, 1);
        this.release(mob);
      }
    }
    this.fading.visible = this.gone.length > 0;
    if (this.gone.length) this.fade.alpha = 0.8 * (1 - this.gone[0]!.leaving / LEAVE_MS);

    this.surface.clear();
    this.rising.visible = this.rising.children.length > 0;
    for (const mob of this.live.values()) {
      if (mob.view.parent !== this.rising) continue;
      this.surface.rect(mob.view.x - 40, mob.waterline - 90, 80, 90).fill(0xffffff);
    }
  }
}

/** 找出刚从这里飞出的红球，取它的真实方向。 */
export function shotAngle(state: RenderFrame["state"], x: number, y: number) {
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const { faction, kind, sourceEnemy, vx, vy, x: px, y: py } = state.projectiles[i]!;
    if (faction !== "enemy" || kind !== "enemy_orb" || (sourceEnemy && sourceEnemy !== "ad_turret")) continue;
    const speed = vx * vx + vy * vy;
    const t = ((px - x) * vx + (py - y) * vy) / (speed || 1);
    if (t < -0.001 || t > 0.12 || Math.hypot(px - x - vx * t, py - y - vy * t) > 0.5) continue;
    return Math.atan2(vy, vx);
  }
  return null;
}
