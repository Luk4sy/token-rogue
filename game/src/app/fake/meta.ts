import type { GameState, MetaUpgrades, ResultView, ShardRules } from "../../contract/types";

// 仅供假引擎在正式表尚未交付时预览，取自第 2 批设计案 §3.3。
export const previewUpgrades: MetaUpgrades = {
  meta_hp: { name: "机柜装甲", prices: [25, 55, 100, 165, 245], perRank: { metaBonuses: { maxHp: 8 } } },
  meta_dmg: { name: "显卡超频", prices: [30, 65, 120, 195, 290], perRank: { metaBonuses: { damagePct: 6 } } },
  meta_spd: { name: "推理加速", prices: [30, 65, 120, 195, 290], perRank: { metaBonuses: { attackSpeedPct: 5 } } },
  meta_move: { name: "低延迟走位", prices: [25, 60, 115, 190], perRank: { metaBonuses: { moveSpeedPct: 4 } } },
  meta_gold: { name: "初始算力预算", prices: [30, 70, 130, 210], perRank: { metaStartGold: 12 } },
  meta_greed: { name: "蒸馏回流", prices: [40, 110, 230], perRank: { metaBonuses: { goldDropPct: 8 }, metaShardBonusPct: 15 } },
};

export const previewShardRules: ShardRules = {
  perWave: 10, killsPerShard: 15, perNode: 12, perGrok: 25, perGemini: 25, perGpt: 60, victory: 60,
};

export function previewReward(state: GameState, outcome: ResultView["outcome"], rules: ShardRules) {
  const { stats, config } = state;
  const base = {
    waves: state.wave.wave * rules.perWave,
    kills: Math.floor(stats.kills / rules.killsPerShard),
    nodes: (stats.nodesCaptured ?? 0) * rules.perNode,
    grok: stats.killsByEnemy.grok_elite * rules.perGrok,
    gemini: stats.killsByEnemy.gemini_twin * rules.perGemini,
    gpt: (stats.killsByEnemy.gpt_boss ?? 0) * rules.perGpt,
    victory: outcome === "victory" ? rules.victory : 0,
  };
  const sum = Object.values(base).reduce((a, b) => a + b, 0);
  const shardsEarned = Math.round(sum * (100 + (config?.metaShardBonusPct ?? 0)) / 100);
  return { shardsEarned, shardBreakdown: { ...base, bonus: shardsEarned - sum } };
}
