import { expect, test } from "vitest";
import type { CardIndex, GameEvent, GamePhase, SlotIndex } from "../../contract/types";
import { type Scene, SCENES } from "../params";
import { ITEM_IDS, ITEMS, WEAPON_IDS, WEAPONS } from "./catalog";
import { createFakeEngine } from "./FakeEngine";

const config = { seed: 3, lastWave: 1, shopAfterLastWave: true, levelUpEnabled: false };
const idle = { moveX: 0, moveY: 0, pointer: null, dash: false };

function open(scene: Scene | null) {
  const engine = createFakeEngine(scene);
  const events: GameEvent[] = [];
  const result = engine.dispatch({ type: "start_run", config });
  if (result.ok) events.push(...result.events);
  return {
    engine, events,
    run(ticks: number) { for (let i = 0; i < ticks; i++) events.push(...engine.step(idle)); },
    phase: () => engine.getState().phase,
  };
}
const count = (events: GameEvent[], type: GameEvent["type"]) => events.filter((e) => e.type === type).length;

test("每个场景直达对应阶段，事件里的阶段首尾相接，状态是纯 JSON", () => {
  const expected: Record<Scene, GamePhase> = {
    battle: "playing", stress: "playing", sweep: "playing", shop: "shop", "shop-full": "shop",
    "shop-poor": "shop", victory: "victory", gameover: "gameover",
  };
  for (const scene of SCENES) {
    const s = open(scene);
    expect(s.phase()).toBe(expected[scene]);
    let phase = "title";
    for (const e of s.events) {
      if (e.type !== "phase_changed") continue;
      expect(e.from).toBe(phase);
      phase = e.to;
    }
    expect(phase).toBe(expected[scene]);
    const state = s.engine.getState();
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  }
});

test("战斗场景 60 秒内始终可看，并产生画面和声音要用的事件", () => {
  const s = open("battle");
  let orbOverPlayer = false;
  for (let i = 0; i < 3600; i++) {
    s.run(1);
    expect(s.phase()).toBe("playing");
    const { projectiles, player } = s.engine.getState();
    const orb = projectiles.filter((p) => p.faction === "enemy");
    expect(orb.length).toBe(1);
    if (Math.hypot(orb[0]!.x - player.x, orb[0]!.y - player.y) < 4) orbOverPlayer = true;
  }
  expect(orbOverPlayer).toBe(true);
  for (const type of [
    "spawn_warned", "enemy_spawned", "weapon_fired", "enemy_hit", "enemy_killed", "player_hit",
    "pickup_collected", "level_gained",
  ] as const) expect(count(s.events, type), type).toBeGreaterThan(0);
  expect(s.events.some((e) => e.type === "enemy_hit" && e.crit)).toBe(true);
});

test("压力场景 60 秒内恒为 60 怪、150 弹、100 掉落", () => {
  const s = open("stress");
  for (let i = 0; i < 3600; i++) {
    s.run(1);
    const { enemies, projectiles, pickups, phase } = s.engine.getState();
    expect([enemies.length, projectiles.length, pickups.length, phase]).toEqual([60, 150, 100, "playing"]);
  }
});

test("吸豆：清场、54 tick 内全部入账、进商店", () => {
  const s = open("sweep");
  while (s.phase() === "playing") s.run(1);
  const { enemies, projectiles, spawnMarkers, pickups } = s.engine.getState();
  expect([enemies.length, projectiles.length, spawnMarkers.length]).toEqual([0, 0, 0]);
  expect(pickups.length).toBeGreaterThan(20);
  s.run(53);
  expect(s.phase()).toBe("wave_sweep");
  s.run(1);
  expect(s.phase()).toBe("shop");
  expect(s.engine.getState().pickups.length).toBe(0);
  expect(count(s.events, "wave_cleared")).toBe(1);
});

test("正常一局：站着不动会阵亡，重开后状态干净", () => {
  const s = open(null);
  s.run(1600);
  expect(s.phase()).toBe("gameover");
  expect(s.engine.getUiSnapshot().result?.outcome).toBe("gameover");
  s.engine.dispatch({ type: "start_run", config });
  const state = s.engine.getState();
  expect(state).toMatchObject({ runId: 2, phase: "playing", gold: 0, enemies: [], pickups: [] });
  expect(state.player.hp).toBe(80);
});

test("冲刺：无敌、出事件、进入冷却", () => {
  const s = open(null);
  expect(count([...s.engine.step({ ...idle, dash: true })], "player_dashed")).toBe(1);
  expect(s.engine.getState().player.x).toBeGreaterThan(600);
  expect(s.engine.getUiSnapshot().hud.dashCooldownRatio).toBe(1);
  expect(count([...s.engine.step({ ...idle, dash: true })], "player_dashed")).toBe(0);
});

test("商店快照里的 Block 等于实际操作的结果，三种场景覆盖全部拒绝原因和武器", () => {
  const blocks = new Set<string | null>();
  const weapons = new Set<string>();
  for (const scene of ["shop", "shop-full", "shop-poor"] as const) {
    const { shop, slots } = open(scene).engine.getUiSnapshot();
    for (const i of [0, 1, 2] as CardIndex[]) {
      const card = shop!.cards[i];
      const result = open(scene).engine.dispatch({ type: "buy_card", index: i });
      expect(result.ok ? null : result.reason).toBe(card.buyBlock);
      blocks.add(card.buyBlock);
      if (card.kind === "weapon") weapons.add(card.id);
    }
    slots.forEach((slot, i) => {
      if (!slot) return;
      const result = open(scene).engine.dispatch({ type: "sell_weapon", slot: i as SlotIndex });
      expect(result.ok ? null : result.reason).toBe(slot.sellBlock);
      blocks.add(slot.sellBlock);
    });
    const reroll = open(scene).engine.dispatch({ type: "reroll_shop" });
    expect(reroll.ok ? null : reroll.reason).toBe(shop!.rerollBlock);
  }
  expect([...blocks].sort()).toEqual(
    ["already_sold", "last_weapon", "not_enough_gold", "slots_full", null].sort(),
  );
  expect(weapons.size).toBe(4);
});

test("满槽场景：四行数值的卡、直购升阶、一键合并、离开后通关", () => {
  const { engine } = open("shop-full");
  const cards = engine.getUiSnapshot().shop!.cards;
  expect(cards.map((c) => c.statLines.length)).toEqual([4, 4, 2]);
  expect(cards[1].mergeIntoSlot).toBe(4);
  const bought = engine.dispatch({ type: "buy_card", index: 1 });
  expect(bought.ok && bought.events.map((e) => e.type)).toEqual(["card_bought", "weapon_merged"]);
  expect(engine.getState().weapons[4]).toMatchObject({ weaponId: "mini_turret", tier: 2 });
  expect(engine.dispatch({ type: "merge_all" }).ok).toBe(true);
  expect(engine.getState().weapons[0]).toMatchObject({ weaponId: "whale_gun", tier: 2 });
  expect(engine.getState().weapons[1]).toBeNull();
  engine.dispatch({ type: "leave_shop" });
  expect(engine.getUiSnapshot().result?.outcome).toBe("victory");
});

test("无可见变化时快照是同一引用，旧快照不被改动", () => {
  const { engine } = open("shop");
  const before = engine.getUiSnapshot();
  const copy = structuredClone(before);
  expect(engine.getUiSnapshot()).toBe(before);
  engine.dispatch({ type: "buy_card", index: 0 });
  expect(engine.getUiSnapshot()).not.toBe(before);
  expect(before).toEqual(copy);
});

test("商品文字齐全，数字写法符合契约", () => {
  const lines = [
    ...WEAPON_IDS.flatMap((id) => ([1, 2, 3, 4] as const).flatMap((t) => WEAPONS[id].statLines(t))),
    ...ITEM_IDS.flatMap((id) => ITEMS[id].statLines),
  ];
  for (const { label, value } of lines) {
    expect(label && value).toBeTruthy();
    expect(value).not.toMatch(/\.\d*0s|undefined|NaN/);
  }
  expect(WEAPONS.think_ray.statLines(2)[1]!.value).toBe("1s");
  expect(WEAPONS.think_ray.statLines(4).at(-1)).toEqual({ label: "爆破", value: "50%，半径 70" });
});

test("新建的敌人、弹丸、掉落在当 tick 的 prev 等于当前位置", () => {
  const s = open("battle");
  const seen = new Set([...s.engine.getState().enemies, ...s.engine.getState().projectiles,
    ...s.engine.getState().pickups].map((b) => b.id));
  const born = { enemies: 0, projectiles: 0, pickups: 0 };
  for (let i = 0; i < 1200; i++) {
    s.run(1);
    for (const kind of ["enemies", "projectiles", "pickups"] as const) {
      for (const b of s.engine.getState()[kind]) {
        if (seen.has(b.id)) continue;
        seen.add(b.id);
        born[kind]++;
        expect([b.prevX, b.prevY]).toEqual([b.x, b.y]);
      }
    }
  }
  for (const n of Object.values(born)) expect(n).toBeGreaterThan(0);
});
