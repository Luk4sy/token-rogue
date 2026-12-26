import type {
  CardIndex, GameCommand, GameEvent, GameState, RejectReason, ShopCardState, SlotIndex, StatKey,
  Tier, WeaponInstance,
} from "../../contract/types";
import { ITEM_IDS, ITEMS, rerollPrice, WEAPON_IDS, WEAPONS } from "./catalog";

export type ShopCommand = Extract<GameCommand, {
  type: "buy_card" | "reroll_shop" | "merge_weapons" | "merge_all" | "sell_weapon";
}>;
type Random = () => number;

const pick = <T>(list: readonly T[], random: Random) => list[Math.floor(random() * list.length)]!;

export function rollCards(random: Random): [ShopCardState, ShopCardState, ShopCardState] {
  const weapon = (): ShopCardState => ({
    kind: "weapon", weaponId: pick(WEAPON_IDS, random), tier: random() < 0.85 ? 1 : 2, sold: false,
  });
  return [weapon(), weapon(), { kind: "item", itemId: pick(ITEM_IDS, random), sold: false }];
}

export const cardPrice = (card: ShopCardState) =>
  card.kind === "item" ? ITEMS[card.itemId].price : WEAPONS[card.weaponId].price[card.tier - 1]!;

const same = (a: WeaponInstance | null | undefined, b: WeaponInstance | null | undefined) =>
  !!a && !!b && a.weaponId === b.weaponId && a.tier === b.tier && a.tier < 4;

export function mergeTargets(state: GameState, slot: number): SlotIndex[] {
  return state.weapons.flatMap((w, i) =>
    i !== slot && same(w, state.weapons[slot]) ? [i as SlotIndex] : []);
}

/** 满槽直购升阶时的目标槽 */
export function directMergeSlot(state: GameState, card: ShopCardState): SlotIndex | null {
  if (card.kind !== "weapon" || card.tier === 4 || state.weapons.includes(null)) return null;
  const slot = state.weapons.findIndex((w) => w?.weaponId === card.weaponId && w.tier === card.tier);
  return slot < 0 ? null : slot as SlotIndex;
}

export function shopBlock(state: GameState, command: ShopCommand): RejectReason | null {
  const shop = state.shop;
  if (state.phase !== "shop" || !shop) return "wrong_phase";
  switch (command.type) {
    case "buy_card": {
      const card = shop.cards[command.index];
      if (!card) return "invalid_target";
      if (card.sold) return "already_sold";
      if (card.kind === "weapon" && !state.weapons.includes(null) &&
        directMergeSlot(state, card) === null) return "slots_full";
      return state.gold < cardPrice(card) ? "not_enough_gold" : null;
    }
    case "reroll_shop":
      return state.gold < rerollPrice(shop.rerollCount) ? "not_enough_gold" : null;
    case "merge_weapons": {
      const a = state.weapons[command.slotA];
      const b = state.weapons[command.slotB];
      if (!a || !b || command.slotA === command.slotB) return "invalid_target";
      if (a.weaponId === b.weaponId && a.tier === 4 && b.tier === 4) return "max_tier";
      return same(a, b) ? null : "not_mergeable";
    }
    case "merge_all":
      return state.weapons.some((_, i) => mergeTargets(state, i).length > 0) ? null : "not_mergeable";
    case "sell_weapon":
      if (!state.weapons[command.slot]) return "invalid_target";
      return state.weapons.filter(Boolean).length === 1 ? "last_weapon" : null;
  }
}

/** 调用前须先确认 shopBlock 为 null */
export function runShopCommand(state: GameState, command: ShopCommand, random: Random): GameEvent[] {
  const shop = state.shop!;
  const events: GameEvent[] = [];
  const spend = (price: number) => {
    state.gold -= price;
    state.stats.goldSpent += price;
  };
  const upgrade = (slot: SlotIndex, fromSlot: SlotIndex | null) => {
    const weapon = state.weapons[slot]!;
    weapon.tier = (weapon.tier + 1) as Tier;
    if (fromSlot !== null) state.weapons[fromSlot] = null;
    events.push({ type: "weapon_merged", weaponId: weapon.weaponId, tier: weapon.tier, slot, fromSlot });
  };
  switch (command.type) {
    case "buy_card": {
      const card = shop.cards[command.index as CardIndex];
      const price = cardPrice(card);
      const target = directMergeSlot(state, card);
      let slot: SlotIndex | null = null;
      spend(price);
      card.sold = true;
      if (card.kind === "weapon") {
        slot = target ?? state.weapons.indexOf(null) as SlotIndex;
        if (target === null) {
          state.weapons[slot] = { weaponId: card.weaponId, tier: card.tier, cooldownTicks: 0 };
        }
      } else {
        state.items[card.itemId]++;
        const effect = ITEMS[card.itemId].effect;
        for (const key of Object.keys(effect) as StatKey[]) state.player.stats[key] += effect[key]!;
        state.player.hp += effect.maxHp ?? 0;
      }
      events.push({ type: "card_bought", index: command.index, price, slot });
      if (target !== null) upgrade(target, null);
      break;
    }
    case "reroll_shop": {
      const price = rerollPrice(shop.rerollCount);
      spend(price);
      shop.rerollCount++;
      shop.cards = rollCards(random);
      events.push({ type: "shop_rerolled", price });
      break;
    }
    case "merge_weapons":
      upgrade(
        Math.min(command.slotA, command.slotB) as SlotIndex,
        Math.max(command.slotA, command.slotB) as SlotIndex,
      );
      break;
    case "merge_all":
      for (let tier = 1; tier < 4; tier++) {
        for (let i = 0; i < state.weapons.length; i++) {
          if (state.weapons[i]?.tier !== tier) continue;
          const other = mergeTargets(state, i)[0];
          if (other !== undefined) upgrade(i as SlotIndex, other);
        }
      }
      break;
    case "sell_weapon": {
      const { weaponId, tier } = state.weapons[command.slot]!;
      const price = WEAPONS[weaponId].sell[tier - 1]!;
      state.weapons[command.slot] = null;
      state.gold += price;
      events.push({ type: "weapon_sold", weaponId, tier, slot: command.slot, price });
      break;
    }
  }
  return events;
}
