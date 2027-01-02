import { mounts } from "./formation";
import { prune } from "./targeting";
import { recycle } from "./arena";
import { advanceSkills } from "./skills";
import { agePower, clearPower } from "./pickup";
import { finishGptMotion } from "./gpt";
import { ageWalls, clearWalls } from "./obstacle";
import { advanceNode } from "./dataNode";
import { isBoss } from "./boss";
import type { CreateEngine, GameEvent, UiSnapshot } from "../contract/types";
import { change, fresh, ticks, type Frame } from "./state";
import { chase, hurt, move, spawn } from "./movement";
import { enemyFire, fire, shoot, collect } from "./combat";
import { advanceRewards, reject, transact } from "./shop";
import { snapshot } from "./snapshot";

function finishTick(f: Frame, cleared: boolean) {
  const { s, c, events } = f;
  if (cleared || !s.wave.ticksLeft) {
    if (!s.player.hp) {
      s.stats.killedBy = null;
      const hit = events.find((e) => e.type === "player_hit");
      if (hit) hit.hp = 1;
      s.player.hp = 1;
    }
    clearPower(f);
    s.enemies = [];
    s.projectiles = [];
    s.spawnMarkers = [];
    s.turrets = [];
    clearWalls(f, "wave_sweep");
    s.telegraphs = [];
    s.dataNode = null;
    s.player.overclockTicks = s.player.overclockTotal = 0;
    for (const q of s.pickups) q.attracted = true;
    s.wave.clearReason = cleared ? "bosses_dead" : "timeout";
    s.wave.sweepTicksLeft = ticks(c.rules.sweepSec);
    events.push({
      type: "wave_cleared",
      wave: s.wave.wave,
      reason: s.wave.clearReason,
    });
    change(f, "wave_sweep");
  } else if (!s.player.hp) {
    events.push({ type: "player_died", x: s.player.x, y: s.player.y });
    change(f, "gameover");
  }
}

export const createEngine: CreateEngine = (c) => {
  let s = fresh(c);
  // 仅选点全拒时重试，换波或重开后旧波引用自动失效。
  let retryWave: typeof s.wave | undefined;
  let cache: UiSnapshot | undefined,
    key = "",
    dirty = true;
  return {
    getState: () => s,
    getUiSnapshot() {
      if (!cache || dirty) {
        const next = snapshot({ s, c, events: [] });
        const serialized = JSON.stringify(next);
        if (!cache || key !== serialized) {
          cache = next;
          key = serialized;
        }
        dirty = false;
      }
      return cache;
    },
    dispatch(a) {
      const events: GameEvent[] = [];
      const f = { s, c, events };
      const reason = reject(f, a);
      if (reason) return { ok: false, reason };
      dirty = true;
      switch (a.type) {
        case "start_run": {
          const from = s.phase;
          s = fresh(c, s.runId + 1, a.config);
          s.phase = from;
          events.push({ type: "run_started", runId: s.runId });
          change({ s, c, events }, "playing");
          events.push({ type: "wave_started", wave: s.wave.wave });
          break;
        }
        case "pause":
          change(f, "paused");
          break;
        case "resume":
          change(f, "playing");
          break;
        default:
          transact(f, a);
      }
      mounts(s, c);
      return { ok: true, events };
    },
    step(input) {
      if (s.phase !== "playing" && s.phase !== "wave_sweep") return [];
      dirty = true;
      const events: GameEvent[] = [];
      const f = { s, c, events };
      s.tick++;
      const firstNewId = s.nextEntityId;
      if (s.phase === "playing") {
        s.stats.ticksPlayed++;
        s.wave.ticksLeft--;
        if (s.player.overclockTicks && --s.player.overclockTicks === 0)
          s.player.overclockTotal = 0;
        agePower(f);
        ageWalls(f);
        move(f, input);
        if (c.arenaMap) recycle(s, c.arenaMap);
        retryWave = advanceNode(f, retryWave === s.wave);
        spawn(f);
        advanceSkills(f);
        chase(f, firstNewId);
        enemyFire(f, firstNewId, "boss");
        if (s.wave.bossesSpawned) finishGptMotion(f);
        fire(f);
        shoot(f);
        const cleared = () =>
          c.waves[s.wave.wave - 1]!.clearOnBossesDead &&
          s.wave.bossesExpected > 0 &&
          s.wave.bossesSpawned === s.wave.bossesExpected &&
          !s.enemies.some((e) => isBoss(e.enemyId));
        hurt(f, cleared() || s.wave.ticksLeft === 0);
        collect(f);
        // 炮台只按拾取击退后的最终位置结算一次，新弹从下一帧开始移动。
        enemyFire(f, firstNewId, "ad_turret");
        finishTick(f, cleared());
      } else {
        move(f, input);
        collect(f);
        if (--s.wave.sweepTicksLeft === 0) {
          if (
            s.wave.wave === s.config!.lastWave &&
            !s.config!.shopAfterLastWave
          ) {
            s.pendingLevelUps = 0;
            change(f, "victory");
          } else advanceRewards(f);
        }
      }
      prune(s);
      mounts(s, c);
      // 新实体在出生帧不做插值。
      for (const group of [
        s.enemies,
        s.projectiles,
        s.pickups,
        s.combatDrops ?? [],
      ]) {
        for (let i = group.length - 1; i >= 0; i--) {
          const body = group[i]!;
          if (body.id < firstNewId) break;
          body.prevX = body.x;
          body.prevY = body.y;
        }
      }
      return events;
    },
  };
};
