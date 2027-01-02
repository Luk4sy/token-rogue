import { Graphics } from "pixi.js";
import {
  WEAPON_SLOT_COUNT,
  type DeepReadonly,
  type GameEvent,
  type RenderFrame,
  type ShotRef,
  type Tier,
  type WeaponMount,
} from "../contract/types";
import { TIER_COLORS } from "./visualModel";

export const shotKey = ({ slot, volleyId, shotIndex }: ShotRef) => `${slot}:${volleyId}:${shotIndex}`;
type Fired = DeepReadonly<Extract<GameEvent, { type: "weapon_fired" }>>;
type Point = { x: number; y: number };

/** 分支以契约中的命中点为起点，不能从主角重画，也不自行补目标。 */
export function eachRay(event: Fired, draw: (from: Point, x: number, y: number, branch: boolean) => void) {
  if (!event.volley) return draw(event, event.targetX, event.targetY, false);
  for (const shot of event.volley.shots) {
    if (shot.kind !== "ray") continue;
    const branch = shot.shotIndex !== 0;
    if (branch && (shot.targetX == null || shot.targetY == null)) continue;
    draw(shot, shot.targetX ?? event.targetX, shot.targetY ?? event.targetY, branch);
  }
}

type Flash = { slot: number; tier: Tier; age: number; x: number; y: number; angle: number };
export class Mounts {
  readonly links = new Graphics();
  readonly poses = Array.from({ length: WEAPON_SLOT_COUNT }, () => ({
    x: 0,
    y: 0,
    angle: 0,
    kick: 0,
    mount: undefined as WeaponMount | undefined,
  }));
  private flashes: Flash[] = [];
  private runId = -1;

  update({ state, events, deltaMs }: RenderFrame, x: number, y: number) {
    const dt = state.phase === "paused" ? 0 : Math.max(0, Math.min(deltaMs, 50));
    const reset = () => {
      this.flashes.length = 0;
      for (const pose of this.poses) pose.kick = pose.angle = 0;
    };
    if (state.runId !== this.runId) reset();
    this.runId = state.runId;
    for (const pose of this.poses) {
      pose.mount = undefined;
      pose.kick = Math.max(0, pose.kick - dt / 110);
    }
    for (const f of this.flashes) f.age += dt;
    this.flashes = this.flashes.filter((f) => f.age < 85);
    for (const e of events) {
      if (e.type === "run_started" || e.type === "wave_started") reset();
      if (e.type !== "weapon_fired") continue;
      const pose = this.poses[e.slot]!;
      pose.kick = 1;
      pose.angle = Math.atan2(e.targetY - e.y, e.targetX - e.x);
      for (const s of e.volley?.shots ?? []) {
        if (s.kind === "deploy" || (s.kind === "ray" && s.shotIndex !== 0)) continue;
        const angle =
          s.kind === "projectile"
            ? Math.atan2(s.vy, s.vx)
            : Math.atan2((s.targetY ?? e.targetY) - s.y, (s.targetX ?? e.targetX) - s.x);
        if (s.shotIndex === 0) pose.angle = angle;
        this.flashes.push({ slot: e.slot, tier: e.tier, age: 0, x: s.x, y: s.y, angle });
      }
    }
    // 旧快照以 tick 恢复环绕相位。新快照即使乱序或有空槽，也只按真实 slot 认领。
    const count = state.weapons.filter(Boolean).length;
    let order = 0;
    for (let i = 0; i < WEAPON_SLOT_COUNT; i++) {
      const weapon = state.weapons[i];
      if (!weapon) continue;
      const angle = -Math.PI / 2 + (state.tick * Math.PI) / 180 + (order++ * 2 * Math.PI) / count;
      const mount = state.weaponMounts?.find((m) => m.slot === i) ?? {
        slot: i as WeaponMount["slot"],
        weaponId: weapon.weaponId,
        tier: weapon.tier,
        x: state.player.x + Math.cos(angle) * 42,
        y: state.player.y + Math.sin(angle) * 42,
      };
      const pose = this.poses[i]!;
      pose.mount = mount;
      const dx = mount.x - state.player.x,
        dy = mount.y - state.player.y;
      const recoil = Math.max(mount.recoilPx ?? 0, 4 * pose.kick);
      const scale = 1 - recoil / (Math.hypot(dx, dy) || 1);
      pose.x = x + dx * scale;
      pose.y = y + dy * scale;
      if (!pose.kick) {
        const target = weapon.lastTargetId == null ? null : state.enemies.find((e) => e.id === weapon.lastTargetId);
        pose.angle = target ? Math.atan2(target.y - pose.y, target.x - pose.x) : Math.atan2(dy, dx);
      }
    }
    const g = this.links.clear();
    for (const f of this.flashes) {
      const p = this.poses[f.slot]!;
      if (!p.mount) continue;
      const alpha = 1 - f.age / 85;
      const color = TIER_COLORS[f.tier - 1]!;
      // 仅连接挂点和实际原点，不生成额外飞行实体。
      g.moveTo(p.x, p.y)
        .lineTo(f.x, f.y)
        .stroke({ color, width: 2, alpha: alpha * 0.55 });
      g.moveTo(p.x, p.y)
        .lineTo(p.x + 17 * Math.cos(f.angle), p.y + 17 * Math.sin(f.angle))
        .stroke({ color: 0xf0faff, width: 3 * alpha, alpha, cap: "round" });
    }
  }
}
