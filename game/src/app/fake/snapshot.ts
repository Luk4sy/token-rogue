import { forms } from "./formations";
import type {
  BossId, CardIndex, CardView, GameState, ResultView, ShopView, SlotIndex, UiSnapshot, UpgradeView, WeaponId,
} from "../../contract/types";
import { TICKS_PER_SECOND } from "../../contract/types";
import { minimap, moveSpeed } from "./arena";
import { ENEMIES, ITEMS, rerollPrice, UPGRADES, WEAPONS } from "./catalog";
import { NODE_OVERCLOCK_DMG_PCT, NODE_OVERCLOCK_SPD_PCT } from "./dataNode";
import { isBoss } from "./enemies";
import { EMP, effectivePickupRadius, empRadius, empThreshold } from "./pickups";
import { previewReward, previewShardRules } from "./meta";
import { cardPrice, directMergeSlot, mergeTargets, shopBlock } from "./shop";

export const DASH_COOLDOWN_TICKS = 3 * TICKS_PER_SECOND;

function cardView(state: GameState, index: CardIndex): CardView {
  const card = state.shop!.cards[index];
  const text = card.kind === "weapon" ? WEAPONS[card.weaponId] : ITEMS[card.itemId];
  return {
    index,
    ...(card.kind === "weapon" && forms(card.weaponId, card.tier)),
    kind: card.kind,
    id: card.kind === "weapon" ? card.weaponId : card.itemId,
    name: text.name,
    icon: text.icon,
    description: text.description,
    tier: card.kind === "weapon" ? card.tier : null,
    statLines: card.kind === "weapon"
      ? WEAPONS[card.weaponId].statLines(card.tier)
      : ITEMS[card.itemId].statLines.map((l) => ({ ...l })),
    price: cardPrice(card),
    sold: card.sold,
    buyBlock: shopBlock(state, { type: "buy_card", index }),
    mergeIntoSlot: card.sold ? null : directMergeSlot(state, card),
  };
}

function shopView(state: GameState): ShopView {
  return {
    cards: [cardView(state, 0), cardView(state, 1), cardView(state, 2)],
    rerollPrice: rerollPrice(state.shop!.rerollCount),
    rerollBlock: shopBlock(state, { type: "reroll_shop" }),
    canMergeAll: shopBlock(state, { type: "merge_all" }) === null,
    isFinalShop: state.wave.wave === state.config?.lastWave,
  };
}

function upgradeView(state: GameState): UpgradeView {
  return {
    remaining: state.pendingLevelUps,
    options: state.upgradeOptions!.map(({ stat, tier, value }, i) => {
      const { name, icon, suffix } = UPGRADES[stat];
      return { index: i as CardIndex, name, icon, stat, tier, value, valueText: `+${value}${suffix}` };
    }),
  };
}

function resultView(state: GameState, outcome: ResultView["outcome"], rules: typeof previewShardRules): ResultView {
  const { stats } = state;
  const [weaponId, damage] = (Object.entries(stats.damageByWeapon) as [WeaponId, number][])
    .reduce((best, entry) => (entry[1] > best[1] ? entry : best));
  return {
    outcome,
    ...previewReward(state, outcome, rules),
    gptKills: stats.killsByEnemy.gpt_boss ?? 0,
    wallsDestroyed: stats.wallsDestroyed ?? 0,
    waveReached: state.wave.wave,
    secondsPlayed: Math.floor(stats.ticksPlayed / TICKS_PER_SECOND),
    kills: stats.kills,
    goldCollected: stats.goldCollected,
    level: state.level,
    dashCount: stats.dashCount,
    killedBy: outcome === "gameover" && stats.killedBy !== null
      ? { enemyId: stats.killedBy, name: ENEMIES[stats.killedBy].name } : null,
    clearReason: outcome === "victory" ? state.wave.clearReason : null,
    topWeapon: damage > 0 ? { weaponId, name: WEAPONS[weaponId].name, damage } : null,
  };
}

export function buildSnapshot(state: GameState, rules = previewShardRules): UiSnapshot {
  const { player, phase, dataNode } = state;
  const overclockTicks = player.overclockTicks ?? 0;
  const overclockTotal = player.overclockTotal ?? 0;
  const empMax = player.empMax ?? empThreshold(state);
  const empCharge = player.empCharge ?? 0;
  const empCooldownTicks = player.empCooldownTicks ?? 0;
  const empCooldownTotal = player.empCooldownTotal ?? 0;
  const empWaveTriggers = player.empWaveTriggers ?? 0;
  const empWaveCap = player.empWaveCap ?? EMP.waveCap;
  const shieldTicks = player.shieldTicks ?? 0;
  const shieldTotal = player.shieldTotal ?? 0;
  const roundTenth = (ticks: number) => Math.ceil((ticks / TICKS_PER_SECOND) * 10) / 10;
  return {
    runId: state.runId,
    phase,
    hud: {
      minimap: minimap(state),
      hp: player.hp,
      maxHp: player.stats.maxHp,
      level: state.level,
      xp: state.xp,
      xpNeed: state.xpNeed,
      gold: state.gold,
      wave: state.wave.wave,
      lastWave: state.config?.lastWave ?? 8,
      secondsLeft: Math.ceil(state.wave.ticksLeft / TICKS_PER_SECOND),
      dashCooldownRatio: player.dashCooldownTicks / DASH_COOLDOWN_TICKS,
      dataNode: dataNode
        ? {
            id: dataNode.id,
            state: dataNode.state,
            progress: dataNode.progress,
            playerInside: dataNode.playerInside,
            decaying: dataNode.decaying,
            secondsLeft: Math.ceil(dataNode.ttlTicks / TICKS_PER_SECOND),
          }
        : null,
      nodesCaptured: state.stats.nodesCaptured ?? 0,
      overclockSecondsLeft: overclockTicks > 0 ? roundTenth(overclockTicks) : 0,
      overclockDurationSec: overclockTicks > 0 ? overclockTotal / TICKS_PER_SECOND : 0,
      obstacleCount: state.obstacles?.length ?? 0,
      emp: {
        charge: empCharge,
        max: empMax,
        ratio: empMax > 0 ? Math.min(1, empCharge / empMax) : 0,
        cooldownSecondsLeft: empCooldownTicks > 0 ? roundTenth(empCooldownTicks) : 0,
        cooldownDurationSec: empCooldownTicks > 0 ? empCooldownTotal / TICKS_PER_SECOND : 0,
        waveTriggers: empWaveTriggers,
        waveCap: empWaveCap,
        capped: empWaveTriggers >= empWaveCap,
        radius: player.empRadius ?? empRadius(state),
      },
      shieldSecondsLeft: shieldTicks > 0 ? roundTenth(shieldTicks) : 0,
      shieldDurationSec: shieldTicks > 0 ? shieldTotal / TICKS_PER_SECOND : 0,
      combatDropCount: state.combatDrops?.length ?? 0,
      bosses: state.enemies.filter((e) => isBoss(e.enemyId))
        .sort((a, b) => a.bossIndex - b.bossIndex)
        .map(({
          id, enemyId, bossIndex, hp, maxHp, gptPhase, grokEnraged, bossSkill,
          bossPhase, bossPhaseTicks, invulnerable, damageTakenMul,
        }) => ({
          id,
          enemyId: enemyId as BossId,
          index: bossIndex,
          name: ENEMIES[enemyId].name,
          hp,
          maxHp,
          ...(gptPhase ? { gptPhase } : {}),
          ...(grokEnraged ? { grokEnraged: true } : {}),
          activeSkill: state.spawnMarkers.some(m => m.summonerId === id && m.ticksLeft > 0) ? "gpt_summon"
            : state.obstacles?.some(w => w.ownerId === id && (w.detonateTicks ?? 0) > 0) ? "gpt_wall_pulse"
            : bossSkill ?? null,
          bossPhase: bossPhase ?? "normal",
          bossPhaseSecondsLeft: (bossPhaseTicks ?? 0) > 0 ? roundTenth(bossPhaseTicks!) : 0,
          invulnerable: invulnerable ?? false,
          damageTakenMul: damageTakenMul ?? 1,
        })),
    },
    stats: {
      maxHp: player.stats.maxHp,
      damagePct: player.stats.damagePct + (overclockTicks > 0 ? NODE_OVERCLOCK_DMG_PCT : 0),
      attackSpeedPct: player.stats.attackSpeedPct + (overclockTicks > 0 ? NODE_OVERCLOCK_SPD_PCT : 0),
      critChance: Math.min(75, player.stats.critChance),
      moveSpeed: Math.round(moveSpeed(player)),
      pickupRadius: effectivePickupRadius(state),
      empChargeEfficiencyPct: Math.min(EMP.magnetMaxStacks, state.items.big_magnet) * EMP.magnetPct,
    },
    slots: state.weapons.map((weapon, i) => weapon && {
      ...forms(weapon.weaponId, weapon.tier),
      slot: i as SlotIndex,
      weaponId: weapon.weaponId,
      name: WEAPONS[weapon.weaponId].name,
      icon: WEAPONS[weapon.weaponId].icon,
      tier: weapon.tier,
      sellPrice: WEAPONS[weapon.weaponId].sell[weapon.tier - 1]!,
      sellBlock: shopBlock(state, { type: "sell_weapon", slot: i as SlotIndex }),
      mergeWith: mergeTargets(state, i),
    }),
    upgrade: phase === "levelup" ? upgradeView(state) : null,
    shop: phase === "shop" ? shopView(state) : null,
    result: phase === "victory" || phase === "gameover" ? resultView(state, phase, rules) : null,
  };
}
