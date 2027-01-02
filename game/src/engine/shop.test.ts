import { test, expect } from "vitest";
import { gameContent } from "../data";
import { createEngine } from "./index";
import { speed } from "./state";
import type {
  CardIndex,
  GameCommand,
  GameContent,
  GameEngine,
  GameState,
  ItemId,
  RejectReason,
  SlotIndex,
  Tier,
  WeaponId,
} from "../contract/types";
const config = {
  seed: 12,
  lastWave: 1,
  levelUpEnabled: false,
  shopAfterLastWave: true,
};
const start = { type: "start_run", config } as const;
const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
const buy = { type: "buy_card", index: 0 } as const;
const item = { type: "buy_card", index: 2 } as const;
const reroll = { type: "reroll_shop" } as const;
const merge = { type: "merge_weapons", slotA: 1, slotB: 0 } as const;
const all = { type: "merge_all" } as const;
const sell = { type: "sell_weapon", slot: 0 } as const;
const leave = { type: "leave_shop" } as const;
function ok(g: GameEngine, a: GameCommand) {
  const r = g.dispatch(a);
  if (!r.ok) throw Error(a.type + " " + r.reason);
  return r.events;
}
function denied(g: GameEngine, a: GameCommand, reason: RejectReason) {
  const before = structuredClone(g.getState());
  expect(g.dispatch(a)).toEqual({ ok: false, reason });
  expect(g.getState()).toStrictEqual(before);
}
function weapon(weaponId: WeaponId = "whale_gun", tier: Tier = 1) {
  return { weaponId, tier, cooldownTicks: 0 };
}
// 测试专用布置：强制出现第 1 波不会抽到的品阶、卡片和余额，不增加生产接口。
function store(c: GameContent = gameContent) {
  const g = createEngine(c);
  ok(g, start);
  (g.getState() as GameState).wave.ticksLeft = 1;
  for (let i = 0; i < 55; i++) g.step(idle);
  const s = g.getState() as GameState;
  expect(s.phase).toBe("shop");
  s.gold = 1000;
  const cards = s.shop!.cards;
  function stock(
    weaponId: WeaponId = "whale_gun",
    tier: Tier = 1,
    itemId: ItemId = "compute_dmg",
  ) {
    cards[0] = { kind: "weapon", weaponId, tier, sold: false };
    cards[2] = { kind: "item", itemId, sold: false };
  }
  stock();
  return { g, s, stock };
}
const catalog: [WeaponId, number[], number[]][] = [
  ["whale_gun", [28, 48, 84, 140], [14, 24, 42, 70]],
  ["think_ray", [34, 58, 98, 164], [17, 29, 49, 82]],
  ["boom_whale", [32, 54, 94, 156], [16, 27, 47, 78]],
  ["mini_turret", [35, 60, 102, 172], [18, 30, 51, 86]],
];
test("10 全部武器实付价与卖价，连续刷新", () => {
  for (const [id, prices, sales] of catalog)
    for (const tier of [1, 2, 3, 4] as const) {
      const { g, s, stock } = store();
      stock(id, tier);
      expect(g.getUiSnapshot().shop!.cards[0].price).toBe(prices[tier - 1]);
      ok(g, buy);
      expect(s.gold).toBe(1000 - prices[tier - 1]!);
      expect(g.getUiSnapshot().slots[2]!.sellPrice).toBe(sales[tier - 1]);
      ok(g, { ...sell, slot: 2 });
      expect(s.gold).toBe(1000 - prices[tier - 1]! + sales[tier - 1]!);
    }
  const { g, s } = store();
  for (const cost of [8, 11, 14, 18]) {
    const before = s.gold;
    expect(g.getUiSnapshot().shop!.rerollPrice).toBe(cost);
    ok(g, reroll);
    expect(before - s.gold).toBe(cost);
  }
});
test("11 满槽直购最低编号升阶，不连锁，拒绝无匹配与红武", () => {
  const { g, s, stock } = store();
  s.weapons = [
    weapon("whale_gun", 2),
    weapon(),
    weapon(),
    weapon(),
    weapon(),
    weapon(),
  ];
  expect(g.getUiSnapshot().shop!.cards[0].mergeIntoSlot).toBe(1);
  expect(ok(g, buy)).toEqual([
    { type: "card_bought", index: 0, price: 28, slot: 1 },
    {
      type: "weapon_merged",
      slot: 1,
      fromSlot: null,
      weaponId: "whale_gun",
      tier: 2,
    },
  ]);
  expect(s.weapons.map((w) => w?.tier)).toEqual([2, 2, 1, 1, 1, 1]);
  stock("think_ray");
  denied(g, buy, "slots_full");
  stock("whale_gun", 4);
  s.weapons[0] = weapon("whale_gun", 4);
  denied(g, buy, "slots_full");
});
test("12 红武不能越阶", () => {
  const { g, s } = store();
  s.weapons[0] = weapon("whale_gun", 4);
  s.weapons[1] = weapon("whale_gun", 4);
  denied(g, merge, "max_tier");
  denied(g, all, "not_mergeable");
});
test("13 最后一把禁卖，手动合并留在小编号", () => {
  const { g, s } = store();
  ok(g, merge);
  expect(s.weapons[0]?.tier).toBe(2);
  expect(s.weapons[1]).toBeNull();
  denied(g, sell, "last_weapon");
});
test("14 全部灰盒拒绝路径不改状态和随机流", () => {
  const title = createEngine(gameContent);
  for (const a of [
    buy,
    item,
    merge,
    all,
    sell,
    leave,
    reroll,
    { type: "pause" },
    { type: "resume" },
    { type: "choose_upgrade", index: 0 },
  ] as const)
    denied(title, a, "wrong_phase");
  for (const seed of [-1, 0.1, 2 ** 32, NaN])
    denied(title, { ...start, config: { ...config, seed } }, "invalid_target");
  for (const lastWave of [0, 1.1, gameContent.waves.length + 1])
    denied(
      title,
      { ...start, config: { ...config, lastWave } },
      "invalid_target",
    );
  const { g, s } = store();
  denied(g, { ...buy, index: 3 as CardIndex }, "invalid_target");
  for (const slot of [2, 6] as SlotIndex[]) {
    denied(g, { ...sell, slot }, "invalid_target");
    denied(g, { ...merge, slotA: slot }, "invalid_target");
  }
  denied(g, { ...merge, slotA: 0 }, "invalid_target");
  s.weapons[1] = weapon("think_ray");
  denied(g, merge, "not_mergeable");
  denied(g, all, "not_mergeable");
  ok(g, buy);
  s.gold = 0;
  denied(g, buy, "already_sold");
  denied(g, item, "not_enough_gold");
  denied(g, reroll, "not_enough_gold");
});
test("15 跑鞋按基础值线性叠加", () => {
  const { g, s, stock } = store();
  for (const n of [250.8, 281.6]) {
    stock("whale_gun", 1, "light_shoes");
    ok(g, item);
    expect(speed(gameContent, s.player.stats)).toBeCloseTo(n, 6);
  }
});
test("17 暂停、失败、通关重开，战斗、吸豆和商店拒绝重开", () => {
  function restart(g: GameEngine, c: GameContent) {
    const old = g.getState();
    const newRun = { ...start, config: { ...config, seed: 900 } };
    const other = createEngine(c);
    ok(other, newRun);
    ok(g, newRun);
    expect(g.getState()).not.toBe(old);
    expect(g.getState()).toEqual({ ...other.getState(), runId: old.runId + 1 });
  }
  const game = createEngine(gameContent);
  ok(game, start);
  game.step(idle);
  denied(game, start, "wrong_phase");
  ok(game, { type: "pause" });
  restart(game, gameContent);
  // 隔离状态机断言，不让固定走位的存活率影响重开测试。
  (game.getState() as GameState).wave.ticksLeft = 1;
  game.step(idle);
  expect(game.getState().phase).toBe("wave_sweep");
  denied(game, start, "wrong_phase");
  const c = structuredClone(gameContent);
  c.hero.startingWeapons = [];
  c.hero.baseStats.maxHp = 1;
  const dead = createEngine(c);
  ok(dead, start);
  for (let i = 0; i < 1500; i++) dead.step(idle);
  expect(dead.getState().phase).toBe("gameover");
  restart(dead, c);
  const { g } = store();
  denied(g, start, "wrong_phase");
  ok(g, buy);
  ok(g, merge);
  ok(g, leave);
  expect(g.getState().phase).toBe("victory");
  restart(g, gameContent);
});
test("18 快照复用、历史独立和三种 Block", () => {
  const game = createEngine(gameContent);
  ok(game, start);
  game.step(idle);
  const first = game.getUiSnapshot();
  game.step(idle);
  expect(game.getUiSnapshot()).toBe(first);
  game.step({ ...idle, moveX: 1 });
  expect(game.getUiSnapshot().hud.minimap!.player.x).toBeGreaterThan(
    first.hud.minimap!.player.x,
  );
  const { g, s } = store();
  const old = g.getUiSnapshot(),
    copy = structuredClone(old);
  expect(g.getUiSnapshot()).toBe(old);
  expect(old.shop!.cards[0].buyBlock).toBeNull();
  ok(g, buy);
  ok(g, merge);
  expect(old).toEqual(copy);
  expect(g.getUiSnapshot().shop!.cards[0].buyBlock).toBe("already_sold");
  denied(g, buy, "already_sold");
  expect(g.getUiSnapshot().slots[2]!.sellBlock).toBeNull();
  ok(g, { ...sell, slot: 2 });
  s.gold = 0;
  const snap = g.getUiSnapshot();
  denied(g, sell, snap.slots[0]!.sellBlock!);
  denied(g, item, snap.shop!.cards[2].buyBlock!);
  denied(g, reroll, snap.shop!.rerollBlock!);
  expect(snap.shop!.rerollBlock).toBe("not_enough_gold");
  expect(g.getUiSnapshot()).toBe(snap);
});
test("一键从低阶合并，买入补最小空槽", () => {
  const { g, s } = store();
  s.weapons = [weapon(), weapon(), weapon(), weapon(), null, null];
  expect(ok(g, all)).toHaveLength(3);
  expect(s.weapons.map((w) => w?.tier ?? 0)).toEqual([3, 0, 0, 0, 0, 0]);
  ok(g, buy);
  expect(s.weapons[1]?.tier).toBe(1);
});
test("21 十六种武器卡和六种道具的数值行", () => {
  const rows = (g: GameEngine, index: 0 | 2) =>
    g
      .getUiSnapshot()
      .shop!.cards[index].statLines.map((l) => l.label + " " + l.value);
  for (const tier of [1, 2, 3, 4] as const) {
    const i = tier - 1;
    const expected: Record<WeaponId, string[]> = {
      whale_gun: [
        "伤害 " + ["18", "16 × 2", "18 × 3", "17 × 5"][i],
        "冷却 " + [0.78, 0.68, 0.56, 0.44][i] + "s",
        "最多命中 " + [1, 2, 3, 5][i] + " 个",
      ],
      think_ray: [
        "伤害 " + [28, 48, 78, 120][i],
        "冷却 " + [1.15, 1, 0.85, 0.68][i] + "s",
        "额外暴击 +" + [15, 22, 30, 40][i] + "%",
        ...(tier === 2 ? ["分叉 1 × 15%"] : tier === 3 ? ["分叉 2 × 25%"] : []),
        ...(tier === 4 ? ["爆破 50%，半径 70"] : []),
      ],
      boom_whale: [
        "每程伤害 " + [20, 18, 21, 27][i] + " × " + tier,
        "冷却 " + [1.25, 1.12, 0.96, 0.8][i] + "s",
        "命中 不限",
      ],
      mini_turret: [
        "伤害 " + ["12", "21", "17 × 2", "19 × 3"][i],
        "射击间隔 " + [0.65, 0.55, 0.45, 0.35][i] + "s",
        "放置间隔 " + [4.2, 3.8, 3.4, 3][i] + "s",
        "存在 " + [8, 9, 10, 12][i] + "s",
      ],
    };
    for (const [id] of catalog) {
      const { g, stock } = store();
      stock(id, tier);
      expect(rows(g, 0)).toEqual(expected[id]);
      const card = g.getUiSnapshot().shop!.cards[0];
      expect(card.form!.description).toContain("s");
      expect(card.form!.description).not.toContain("×0");
      expect(!!card.nextForm).toBe(tier < 4);
      ok(g, item);
      expect(rows(g, 0)).toEqual(expected[id]);
    }
  }
  const expected: Record<ItemId, string[]> = {
    token_hp: ["最大血量 +20"],
    compute_dmg: ["伤害 +18%"],
    infer_spd: ["攻速 +16%"],
    crit_hit: ["暴击率 +12%"],
    light_shoes: ["移速 +14%"],
    big_magnet: ["吸豆范围 +45", "金币掉落 +15%", "充能效率 +15%"],
  };
  for (const id of Object.keys(expected) as ItemId[]) {
    const { g, stock, s } = store();
    stock("whale_gun", 1, id);
    expect(rows(g, 2)).toEqual(expected[id]);
    ok(g, item);
    expect(s.items[id]).toBe(1);
  }
  const c = structuredClone(gameContent);
  c.weapons.whale_gun.tiers[0].damage = 123;
  c.items.compute_dmg.effect.damagePct = 27;
  const { g } = store(c);
  expect(rows(g, 0)[0]).toBe("伤害 123");
  expect(rows(g, 2)).toEqual(["伤害 +27%"]);
});

test("四武器各阶卡槽共用形态规则，满阶无预览，商品和槽位不共享对象", () => {
  for (const [id] of catalog)
    for (const tier of [1, 2, 3, 4] as const) {
      const { s, g, stock } = store();
      stock(id, tier);
      s.weapons[0] = weapon(id, tier);
      const v = g.getUiSnapshot(),
        slot = v.slots[0]!,
        card = v.shop!.cards[0];
      expect(card.form).toEqual(slot.form);
      expect(card.form).not.toBe(slot.form);
      expect(card.form!.description).toContain(
        gameContent.weapons[id].tiers[tier - 1]!.cooldownSec + "s",
      );
      expect(card.nextForm).toEqual(slot.nextForm);
      expect(!!card.nextForm).toBe(tier < 4);
      expect(v.shop!.cards[2].form).toBeUndefined();
    }
  const { s, g } = store();
  s.weapons = [
    weapon("whale_gun", 2),
    weapon(),
    weapon(),
    weapon(),
    weapon(),
    weapon(),
  ];
  ok(g, all);
  expect(
    g
      .getUiSnapshot()
      .slots.filter((w) => w)
      .map((w) => w!.tier),
  ).toEqual([3, 2, 1]);
  expect(g.getUiSnapshot().slots[0]!.form!.projectileCount).toBe(3);
});
