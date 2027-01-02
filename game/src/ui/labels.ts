import type {
  BossId,
  BossSkillId,
  BossPhase,
  HudView,
  DeepReadonly,
  RejectReason,
  StatsView,
  Tier,
  UpgradeTier,
} from "../contract/types";

export interface TierMeta {
  readonly label: string;
  readonly color: string;
  readonly bg: string;
}

export const TIER_META: Record<Tier, TierMeta> = {
  1: { label: "白 Lv.1", color: "#cbd5e1", bg: "rgba(203, 213, 225, 0.14)" },
  2: { label: "蓝 Lv.2", color: "#38bdf8", bg: "rgba(56, 189, 248, 0.16)" },
  3: { label: "紫 Lv.3", color: "#a78bfa", bg: "rgba(167, 139, 250, 0.18)" },
  4: { label: "橙 Lv.4", color: "#ffb454", bg: "rgba(245, 158, 11, 0.18)" },
};

export const UPGRADE_TIER_META: Record<UpgradeTier, TierMeta> = {
  1: { label: "普通", color: "#cbd5e1", bg: "rgba(203, 213, 225, 0.14)" },
  2: { label: "精良", color: "#38bdf8", bg: "rgba(56, 189, 248, 0.16)" },
  3: { label: "史诗", color: "#a78bfa", bg: "rgba(167, 139, 250, 0.18)" },
};

export const REJECT_LABEL: Record<RejectReason, string> = {
  wrong_phase: "当前阶段不可操作",
  invalid_target: "目标无效",
  not_enough_gold: "金币不足",
  already_sold: "已售出",
  slots_full: "槽位已满",
  not_mergeable: "无可合并武器",
  max_tier: "已达最高阶",
  last_weapon: "至少保留 1 把武器",
};

/** 八波主线。单波预览会重编号，旧五波快照单独兼容。 */
export const WAVE_BANNER_TEXT: Record<number, string> = {
  1: "弹窗虫来了，动起来",
  2: "广告炮台会吐红球",
  3: "胖史莱姆皮厚，别被堵住",
  4: "Grok 女王来砸场，看红线躲开",
  5: "占领节点，攒金币升武器",
  6: "黑心双子来了，成神时躲开",
  7: "混战来袭，留好冲刺",
  8: "合规总裁 GPT 来了，冲刺可穿墙",
};

export function waveBannerText(hud: DeepReadonly<HudView>): string {
  if (hud.lastWave === 1) return "单波挑战，注意走位";
  if (hud.wave === 5 && hud.lastWave === 5 && hud.obstacleCount == null) {
    return "黑心双子来了，打倒或撑住";
  }
  return WAVE_BANNER_TEXT[hud.wave] ?? "";
}

/** v0.2.0 Gemini 双子切态横幅文案（1.2s 顶部安全区轻量淡出） */
export const BOSS_PHASE_ALERT_TEXT = {
  god: "Gemini 成神暴走！注意躲避！",
  burnout: "Gemini 算力过载歇菜！全火力输出！",
};

/** v0.2.0 数据节点（KOTH）激活与占满提示文案 */
export const NODE_ALERT_TEXT = {
  warning: "数据节点定位中！准备进圈占领",
  active: "数据节点已激活！进圈占领",
  captured: "占领成功！算力超频开启",
} as const;

export const BOSS_SKILLS: Record<BossSkillId, { name: string; hint: string }> = {
  grok_dash: { name: "直线冲锋", hint: "侧移躲开" },
  grok_dash2: { name: "折返连冲", hint: "再次侧移" },
  grok_slam: { name: "战斧重砸", hint: "退出红圈" },
  grok_wave: { name: "三连飞斧", hint: "穿过弹缝" },
  twin_swap: { name: "星雷换位", hint: "绕开连线" },
  twin_meteor: { name: "陨星点名", hint: "避开落点" },
  gpt_wall: { name: "免责墙", hint: "冲刺穿墙" },
  gpt_wall_pulse: { name: "条款引爆", hint: "打碎红边墙" },
  gpt_audit_beam: { name: "审查扫射", hint: "冲刺穿光束" },
  gpt_summon: { name: "护卫召唤", hint: "小心包围" },
};

export function formatPhaseSeconds(seconds?: number): string {
  return seconds == null ? "" : `${Math.max(0, seconds).toFixed(1)}s`;
}

export function resolveBossPhase(boss: DeepReadonly<HudView["bosses"][number]>): BossPhase {
  if (boss.enemyId !== "gemini_twin") return "normal";
  if (boss.bossPhase) return boss.bossPhase;
  if (boss.invulnerable) return "god";
  return (boss.damageTakenMul ?? 1) > 1 ? "burnout" : "normal";
}

/** Boss 血条配色：双子 0 号金 #fbbf24，1 号紫粉 #e879f9，与画面一致 */
export function bossBarColor(enemyId: BossId, index: number): string {
  if (enemyId === "gpt_boss") return "#10b981";
  if (enemyId === "gemini_twin") {
    return index === 0 ? "#fbbf24" : "#e879f9";
  }
  return "#fb5660";
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, seconds);
  if (safe < 60) return `${safe} 秒`;
  const m = Math.floor(safe / 60);
  const s = safe - m * 60;
  return `${m} 分 ${String(s).padStart(2, "0")} 秒`;
}

export interface PlayerStatRow {
  readonly label: string;
  readonly value: string;
}

export function buildStatRows(stats: DeepReadonly<StatsView>, emp?: DeepReadonly<HudView["emp"]>): readonly PlayerStatRow[] {
  const efficiency = stats.empChargeEfficiencyPct;
  const signedPct = (n: number) => `${n >= 0 ? "+" : ""}${n}%`;
  return [
    { label: "最大血量", value: `${stats.maxHp}` },
    { label: "伤害加成", value: signedPct(stats.damagePct) },
    { label: "攻速加成", value: signedPct(stats.attackSpeedPct) },
    { label: "暴击率", value: `${stats.critChance}%` },
    { label: "移动速度", value: `${stats.moveSpeed} px/s` },
    { label: "吸豆范围", value: `${stats.pickupRadius} px` },
    ...(emp ? [{ label: "脉冲半径", value: `${emp.radius} px` }] : []),
    ...(efficiency == null ? [] : [{
      label: "充能效率",
      value: efficiency === 0 ? "0%" : signedPct(efficiency),
    }]),
  ];
}
