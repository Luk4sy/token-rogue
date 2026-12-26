import type {
  GameCommand,
  GameContent,
  GameState,
  RejectReason,
  ShopCardState,
  SlotIndex,
  StatKey,
  Tier,
  WeaponInstance,
} from "../contract/types";
import { change, random, weighted, type Frame } from "./state";
export function deal({ c, s }: Frame, rerollCount = 0) {
  const roll = () => random(s.rng, "shop");
  const weapons = Object.values(c.weapons);
  function weapon(): ShopCardState {
    const weaponId = weapons[Math.floor(roll() * weapons.length)]!.id;
    const tier = (1 +
      weighted(c.waves[s.wave.wave - 1]!.shopTierWeights, roll())) as Tier;
    return { kind: "weapon", weaponId, tier, sold: false };
  }
  const items = Object.values(c.items).filter(
    (i) =>
      !i.effect.critChance || s.player.stats.critChance < c.rules.critChanceCap,
  );
  s.shop = {
    rerollCount,
    cards: [
      weapon(),
      weapon(),
      {
        kind: "item",
        itemId: items[Math.floor(roll() * items.length)]!.id,
        sold: false,
      },
    ],
  };
}
export function price(c: GameContent, card: ShopCardState) {
  const base =
    card.kind === "item"
      ? c.items[card.itemId].basePrice
      : c.weapons[card.weaponId].tiers[card.tier - 1]!.basePrice;
  return Math.round(base * c.hero.shopPriceMul);
}
export function sell(c: GameContent, w: WeaponInstance) {
  return Math.round(
    c.weapons[w.weaponId].tiers[w.tier - 1]!.basePrice *
      c.hero.shopPriceMul *
      c.rules.sellRatio,
  );
}
export function reroll({ c, s }: Frame) {
  return Math.round(
    (c.rules.rerollBasePrice + s.shop!.rerollCount * c.rules.rerollPriceStep) *
      c.hero.shopPriceMul,
  );
}
export function destination(
  s: GameState,
  card: ShopCardState,
): SlotIndex | null {
  if (card.kind === "item") return null;
  const empty = s.weapons.indexOf(null);
  if (empty >= 0) return empty as SlotIndex;
  const slot = s.weapons.findIndex(
    (w) => w?.weaponId === card.weaponId && w.tier === card.tier && w.tier < 4,
  );
  return slot < 0 ? null : (slot as SlotIndex);
}
export function partners(s: GameState, i: number) {
  const w = s.weapons[i];
  const result: SlotIndex[] = [];
  if (w && w.tier < 4)
    s.weapons.forEach((other, j) => {
      if (i !== j && other?.tier === w.tier && other.weaponId === w.weaponId)
        result.push(j as SlotIndex);
    });
  return result;
}
function pair(s: GameState): [SlotIndex, SlotIndex] | null {
  for (let tier = 1; tier < 4; tier++)
    for (const [i, w] of s.weapons.entries()) {
      if (w?.tier !== tier) continue;
      const j = partners(s, i)[0];
      if (j !== undefined) return [i as SlotIndex, j];
    }
  return null;
}
export function reject(f: Frame, a: GameCommand): RejectReason | null {
  const { s, c } = f;
  const phase = s.phase;
  switch (a.type) {
    case "start_run": {
      if (!["title", "paused", "gameover", "victory"].includes(phase))
        return "wrong_phase";
      const { seed, lastWave } = a.config;
      return Number.isInteger(seed) &&
        seed >= 0 &&
        seed <= 0xffffffff &&
        Number.isInteger(lastWave) &&
        lastWave >= 1 &&
        lastWave <= c.waves.length
        ? null
        : "invalid_target";
    }
    case "pause":
      return phase === "playing" ? null : "wrong_phase";
    case "resume":
      return phase === "paused" ? null : "wrong_phase";
    case "choose_upgrade":
      return "wrong_phase";
  }
  if (!s.shop || phase !== "shop") return "wrong_phase";
  switch (a.type) {
    case "buy_card": {
      const card = s.shop.cards[a.index];
      if (!Number.isInteger(a.index) || !card) return "invalid_target";
      if (card.sold) return "already_sold";
      if (card.kind === "weapon" && destination(s, card) === null)
        return "slots_full";
      return price(c, card) > s.gold ? "not_enough_gold" : null;
    }
    case "reroll_shop":
      return reroll(f) > s.gold ? "not_enough_gold" : null;
    case "sell_weapon":
      if (!Number.isInteger(a.slot) || !s.weapons[a.slot])
        return "invalid_target";
      return s.weapons.filter(Boolean).length === 1 ? "last_weapon" : null;
    case "merge_weapons": {
      const x = s.weapons[a.slotA],
        y = s.weapons[a.slotB];
      if (
        !Number.isInteger(a.slotA) ||
        !Number.isInteger(a.slotB) ||
        !x ||
        !y ||
        a.slotA === a.slotB
      )
        return "invalid_target";
      if (x.weaponId !== y.weaponId || x.tier !== y.tier)
        return "not_mergeable";
      return x.tier === 4 ? "max_tier" : null;
    }
    case "merge_all":
      return pair(s) ? null : "not_mergeable";
    case "leave_shop":
      return null;
  }
}
function merge(
  { s, events }: Frame,
  slot: SlotIndex,
  fromSlot: SlotIndex | null,
) {
  const w = s.weapons[slot]!;
  if (fromSlot !== null) s.weapons[fromSlot] = null;
  w.tier = (w.tier + 1) as Tier;
  events.push({
    type: "weapon_merged",
    slot,
    fromSlot,
    weaponId: w.weaponId,
    tier: w.tier,
  });
}
export function transact(f: Frame, a: GameCommand) {
  const { s, c, events } = f;
  function spend(amount: number) {
    s.gold -= amount;
    s.stats.goldSpent += amount;
  }
  switch (a.type) {
    case "buy_card": {
      const card = s.shop!.cards[a.index],
        cost = price(c, card),
        slot = destination(s, card);
      spend(cost);
      card.sold = true;
      events.push({ type: "card_bought", index: a.index, price: cost, slot });
      if (card.kind === "item") {
        s.items[card.itemId]++;
        const delta = c.items[card.itemId].effect;
        for (const k of Object.keys(delta) as StatKey[])
          s.player.stats[k] += delta[k]!;
        s.player.hp += delta.maxHp ?? 0;
      } else if (slot !== null) {
        if (s.weapons[slot]) merge(f, slot, null);
        else
          s.weapons[slot] = {
            weaponId: card.weaponId,
            tier: card.tier,
            cooldownTicks: 0,
          };
      }
      break;
    }
    case "reroll_shop": {
      const cost = reroll(f);
      spend(cost);
      deal(f, s.shop!.rerollCount + 1);
      events.push({ type: "shop_rerolled", price: cost });
      break;
    }
    case "merge_weapons": {
      const { slotA: x, slotB: y } = a;
      merge(f, x < y ? x : y, x < y ? y : x);
      break;
    }
    case "merge_all": {
      let next;
      while ((next = pair(s))) merge(f, ...next);
      break;
    }
    case "sell_weapon": {
      const w = s.weapons[a.slot]!,
        cost = sell(c, w);
      s.gold += cost;
      s.weapons[a.slot] = null;
      events.push({
        type: "weapon_sold",
        slot: a.slot,
        weaponId: w.weaponId,
        tier: w.tier,
        price: cost,
      });
      break;
    }
    case "leave_shop":
      s.shop = null;
      change(f, "victory");
      break;
  }
}
