import type {
  CardIndex, CardView, GameState, ResultView, ShopView, SlotIndex, UiSnapshot, WeaponId,
} from "../../contract/types";
import { TICKS_PER_SECOND } from "../../contract/types";
import { ITEMS, rerollPrice, WEAPONS } from "./catalog";
import { cardPrice, directMergeSlot, mergeTargets, shopBlock } from "./shop";

export const DASH_COOLDOWN_TICKS = 3 * TICKS_PER_SECOND;

function cardView(state: GameState, index: CardIndex): CardView {
  const card = state.shop!.cards[index];
  const text = card.kind === "weapon" ? WEAPONS[card.weaponId] : ITEMS[card.itemId];
  return {
    index,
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
    isFinalShop: true,
  };
}

function resultView(state: GameState, outcome: ResultView["outcome"]): ResultView {
  const { stats } = state;
  const [weaponId, damage] = (Object.entries(stats.damageByWeapon) as [WeaponId, number][])
    .reduce((best, entry) => (entry[1] > best[1] ? entry : best));
  return {
    outcome,
    waveReached: state.wave.wave,
    secondsPlayed: Math.floor(stats.ticksPlayed / TICKS_PER_SECOND),
    kills: stats.kills,
    goldCollected: stats.goldCollected,
    level: state.level,
    dashCount: stats.dashCount,
    topWeapon: damage > 0 ? { weaponId, name: WEAPONS[weaponId].name, damage } : null,
  };
}

export function buildSnapshot(state: GameState): UiSnapshot {
  const { player, phase } = state;
  return {
    runId: state.runId,
    phase,
    hud: {
      hp: player.hp,
      maxHp: player.stats.maxHp,
      level: state.level,
      xp: state.xp,
      xpNeed: state.xpNeed,
      gold: state.gold,
      wave: state.wave.wave,
      lastWave: state.config?.lastWave ?? 1,
      secondsLeft: Math.ceil(state.wave.ticksLeft / TICKS_PER_SECOND),
      dashCooldownRatio: player.dashCooldownTicks / DASH_COOLDOWN_TICKS,
      bosses: [],
    },
    stats: {
      maxHp: player.stats.maxHp,
      damagePct: player.stats.damagePct,
      attackSpeedPct: player.stats.attackSpeedPct,
      critChance: Math.min(75, player.stats.critChance),
      moveSpeed: Math.round(220 * (1 + player.stats.moveSpeedPct / 100)),
      pickupRadius: player.stats.pickupRadius,
    },
    slots: state.weapons.map((weapon, i) => weapon && {
      slot: i as SlotIndex,
      weaponId: weapon.weaponId,
      name: WEAPONS[weapon.weaponId].name,
      icon: WEAPONS[weapon.weaponId].icon,
      tier: weapon.tier,
      sellPrice: WEAPONS[weapon.weaponId].sell[weapon.tier - 1]!,
      sellBlock: shopBlock(state, { type: "sell_weapon", slot: i as SlotIndex }),
      mergeWith: mergeTargets(state, i),
    }),
    upgrade: null,
    shop: phase === "shop" ? shopView(state) : null,
    result: phase === "victory" || phase === "gameover" ? resultView(state, phase) : null,
  };
}
