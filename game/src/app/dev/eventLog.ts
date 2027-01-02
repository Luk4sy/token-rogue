import type { GameEvent } from "../../contract/types";

const LOG_LINES = 7;
export type EventLog = ReturnType<typeof createEventLog>;

/** 开发面板的事件记录。自带订阅：静止阶段快照可能不变，不能靠快照通知来刷新。 */
export function createEventLog() {
  const lines: { type: string; count: number }[] = [];
  const subscribers = new Set<() => void>();
  let text = "";
  return {
    add(events: readonly GameEvent[]) {
      if (!events.length) return;
      for (const event of events) {
        // 带上是谁或切态/里程碑信息，便于美术、UI、音效对照验证
        const detail =
          (event.type === "weapon_fired" || event.type === "turret_fired") && event.volley
            ? `S${event.volley.slot + 1} #${event.volley.volleyId} ${event.volley.weaponId} [${event.volley.shots.length}] →${event.volley.targetId ?? "部署"}` :
          event.type === "emp_triggered" ? `R${event.radius} (${event.waveTriggers}/${event.waveCap})` :
          event.type === "combat_drop_spawned" || event.type === "combat_drop_collected" ? event.kind :
          event.type === "combat_drop_expired" ? `${event.kind} ${event.reason}` :
          event.type === "shield_blocked" ? `挡 ${event.blockedDamage}` :
          event.type === "grok_enraged" ? "Grok 狂暴" :
          event.type === "boss_skill_warned" || event.type === "boss_skill_triggered" ? event.skill :
          event.type === "obstacle_broken" ? event.reason :
          event.type === "gpt_phase_changed" ? "GPT 1→2" :
          event.type === "gpt_wall_warned" ? event.formation :
          event.type === "boss_phase_changed"
            ? `${event.enemyId} ${event.from}->${event.to}`
            : event.type === "node_progress"
              ? `${event.milestone}%`
              : "enemyId" in event
                ? event.enemyId
                : "weaponId" in event
                  ? event.weaponId
                  : "";
        const type = detail ? `${event.type} ${detail}` : event.type;
        const last = lines.at(-1);
        if (last?.type === type) last.count++;
        else lines.push({ type, count: 1 });
      }
      lines.splice(0, lines.length - LOG_LINES);
      text = lines.map(({ type, count }) => `${type} ×${count}`).join("\n");
      for (const notify of subscribers) notify();
    },
    getText: () => text,
    subscribe(listener: () => void) {
      subscribers.add(listener);
      return () => { subscribers.delete(listener); };
    },
  };
}
