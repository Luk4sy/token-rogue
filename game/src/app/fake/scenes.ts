import type { GameEvent, GamePhase, ShopCardState, Tier, WeaponId, WeaponSlots } from "../../contract/types";
import { WALKABLE } from "../../contract/types";
import type { Scene } from "../params";
import { addBug, addMarker, addPickup, addProjectile, type Battle, farPoint, xpNeed } from "./battle";

const slots = (...list: ([WeaponId, Tier] | null)[]) =>
  Array.from({ length: 6 }, (_, i) => {
    const entry = list[i];
    return entry ? { weaponId: entry[0], tier: entry[1], cooldownTicks: 5 * i } : null;
  }) as WeaponSlots;
const weapon = (weaponId: WeaponId, tier: Tier, sold = false): ShopCardState =>
  ({ kind: "weapon", weaponId, tier, sold });

/** 把刚开好的一局改成指定场景。返回补齐的事件，使事件流与最终状态对得上。 */
export function setupScene(battle: Battle, scene: Scene): GameEvent[] {
  const { state } = battle;
  const events: GameEvent[] = [];
  const goTo = (...phases: GamePhase[]) => {
    for (const to of phases) {
      if (to === "wave_sweep") events.push({ type: "wave_cleared", wave: 1, reason: "timeout" });
      events.push({ type: "phase_changed", from: state.phase, to });
      state.phase = to;
    }
  };
  const crowd = (bugs: number, pickups: number) => {
    for (let i = 0; i < bugs; i++) addBug(battle, farPoint(battle, 220));
    for (let i = 0; i < pickups; i++) addPickup(battle, farPoint(battle, 130), i % 2 ? "xp" : "gold");
  };
  const progress = () => {
    state.gold = 94;
    state.level = 3;
    state.xp = 11;
    state.xpNeed = xpNeed(3);
    state.stats.ticksPlayed = 1554;
    state.stats.kills = 26;
    state.stats.killsByEnemy.popup_bug = 26;
    state.stats.spawnedByEnemy.popup_bug = 31;
    state.stats.goldCollected = 94;
    state.stats.damageByWeapon.whale_gun = 648;
    state.stats.damageTaken = 24;
    state.stats.dashCount = 4;
    state.wave.ticksLeft = 0;
  };
  const shop = (gold: number, weapons: WeaponSlots, cards: [ShopCardState, ShopCardState, ShopCardState]) => {
    progress();
    state.gold = gold;
    state.weapons = weapons;
    goTo("wave_sweep", "shop");
    state.shop = { cards, rerollCount: 0 };
  };

  switch (scene) {
    case "battle": {
      battle.mode = "battle";
      state.weapons = slots(["whale_gun", 1], ["whale_gun", 2], ["whale_gun", 3], ["whale_gun", 4]);
      state.gold = 37;
      state.xp = 6;
      crowd(10, 14);
      for (let i = 0; i < 4; i++) events.push(addMarker(battle, 20 + i * 9));
      battle.demoOrbId = addProjectile(battle, state.player, 0, true).id;
      break;
    }
    case "stress": {
      battle.mode = "stress";
      state.weapons = slots(...Array.from({ length: 6 }, (_, i): [WeaponId, Tier] =>
        ["whale_gun", (i % 4 + 1) as Tier]));
      crowd(60, 100);
      for (let i = 0; i < 150; i++) {
        const p = {
          x: WALKABLE.minX + battle.random() * (WALKABLE.maxX - WALKABLE.minX),
          y: WALKABLE.minY + battle.random() * (WALKABLE.maxY - WALKABLE.minY),
        };
        addProjectile(battle, p, battle.random() * Math.PI * 2, i % 5 === 0, (i % 4 + 1) as Tier);
      }
      break;
    }
    case "sweep":
      // 留 5 秒战斗：声音要先点一下页面才能解锁
      state.wave.ticksLeft = 300;
      crowd(12, 60);
      break;
    case "shop":
      shop(94, slots(["whale_gun", 1], ["whale_gun", 1], ["boom_whale", 2]), [
        weapon("whale_gun", 1), weapon("mini_turret", 2), { kind: "item", itemId: "token_hp", sold: false },
      ]);
      break;
    case "shop-full":
      // 三张卡依次是：满槽买不了、满槽直购升阶、可以买
      shop(400, slots(
        ["whale_gun", 1], ["whale_gun", 1], ["think_ray", 4], ["boom_whale", 2], ["mini_turret", 1],
        ["boom_whale", 3],
      ), [
        weapon("think_ray", 4), weapon("mini_turret", 1), { kind: "item", itemId: "big_magnet", sold: false },
      ]);
      break;
    case "shop-poor":
      shop(5, slots(["whale_gun", 1]), [
        weapon("whale_gun", 1, true), weapon("boom_whale", 2), { kind: "item", itemId: "light_shoes", sold: false },
      ]);
      break;
    case "victory":
      progress();
      goTo("wave_sweep", "shop", "victory");
      break;
    case "gameover": {
      crowd(9, 12);
      progress();
      state.wave.ticksLeft = 420;
      state.stats.ticksPlayed = 1080;
      state.player.hp = 0;
      const { x, y } = state.player;
      events.push({ type: "player_hit", damage: 8, hp: 0, x, y }, { type: "player_died", x, y });
      goTo("gameover");
      break;
    }
  }
  return events;
}
