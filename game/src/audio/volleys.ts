import { TICKS_PER_SECOND, type GameEvent, type WeaponId, type WeaponVolley } from "../contract/types";

// 局内轮号由部署、武器和塔共用。静音、未解锁或声部不足时也消费一次，不积压补播。
export function createVolleyTracker() {
  let runId: number | undefined;
  const seen = new Set<number>();
  let playing = true;

  return function collect(events: readonly GameEvent[]) {
    const weapons: WeaponVolley[] = [];
    const towers: WeaponVolley[] = [];
    for (const event of events) {
      if (event.type === "run_started") {
        if (runId !== event.runId) seen.clear();
        runId = event.runId;
        playing = true;
      } else if (event.type === "wave_started") {
        playing = true;
      } else if (event.type === "phase_changed") {
        playing = event.to === "playing";
        if (playing) continue;
      } else if (event.type === "wave_cleared" || event.type === "player_died") {
        playing = false;
      } else if (event.type === "weapon_fired" || event.type === "turret_fired") {
        const v = event.volley;
        if (!v || seen.has(v.volleyId)) continue;
        seen.add(v.volleyId);
        if (playing && v.shots.length) (event.type === "turret_fired" ? towers : weapons).push(v);
        continue;
      } else {
        continue;
      }
      // 重开、切波、暂停和清场截断尚未排入声部的旧轮次。
      weapons.length = towers.length = 0;
    }
    return { weapons, towers };
  };
}

// 同武器任意半开 50ms 窗口至多两次主音，部署和塔火共用额度。
// 补步可能先排入未来起音，下一批再插入更早的起音，不能只记最后两次调用时间。
export class VolleyWindow {
  private readonly starts = new Map<WeaponId, number[]>();

  clear() {
    this.starts.clear();
  }

  reserve(weapon: WeaponId, now: number, start: number): boolean {
    // 以微秒比较，避免例如 2.050 - 2.000 在浮点下略小于 50ms。
    const cutoff = Math.round(now * 1e6) - 50_000;
    const times = (this.starts.get(weapon) ?? []).filter(t => t > cutoff);
    times.push(Math.round(start * 1e6));
    times.sort((a, b) => a - b);
    for (let i = 2; i < times.length; i++) {
      if (times[i]! - times[i - 2]! < 50_000) return false;
    }
    this.starts.set(weapon, times);
    return true;
  }
}

// 每轮只占一个主声部。真实弹数或分支改变扫频宽度和尾长，不逐弹加响度。
export function volleyTone(v: WeaponVolley, tower: boolean, gain: number) {
  const level = v.tier - 1;
  const extra = Math.min(4, v.shots.length - 1);
  const pitch = 1 + (v.slot - 2.5) * 0.009;
  function glide(type: OscillatorType, start: number, end: number, duration: number, volume: number) {
    return { type, freqStart: start * pitch, freqEnd: end * pitch, duration, volume: volume * gain };
  }
  if (tower) return glide("sine", 560 + level * 26, 880 + extra * 90, 0.036 + extra * 0.005, 0.033);
  switch (v.weaponId) {
    case "whale_gun":
      return glide("sine", 360 - level * 18, 740 + extra * 54, 0.068 + extra * 0.007, 0.076);
    case "boom_whale":
      return glide("triangle", 210 + level * 14, 420 + extra * 66, 0.098 + extra * 0.012, 0.069);
    case "think_ray":
      return glide("triangle", 1180 + level * 60, 320 - extra * 52, 0.102 + extra * 0.019, 0.07);
    case "mini_turret":
      return glide("square", 460 + level * 32, 345, 0.047, 0.039);
  }
}

// 最多三个补步。保留 tick 间隔，同 tick 多槽只做毫秒级错开。
export function volleyDelay(tick: number, firstTick: number, index: number) {
  return Math.min(2, Math.max(0, tick - firstTick)) / TICKS_PER_SECOND + index * 0.003;
}
