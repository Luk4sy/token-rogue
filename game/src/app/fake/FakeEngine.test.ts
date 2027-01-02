import { expect, test } from "vitest";
import type { CardIndex, GameEvent, GamePhase, GameState, InputFrame, RunConfig, SlotIndex } from "../../contract/types";
import { WALKABLE } from "../../contract/types";
import { type Scene, SCENES } from "../params";
import type { Battle } from "./battle";
import { farthestPoint, inSight, walkableSight } from "./geometry";
import { ITEM_IDS, ITEMS, WEAPON_IDS, WEAPONS } from "./catalog";
import { createFakeEngine } from "./FakeEngine";
import { gameContent } from "../../data";

const config: RunConfig = { seed: 3, lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true };
const idle: InputFrame = { moveX: 0, moveY: 0, pointer: null, dash: false };

function open(scene: Scene | null) {
  const engine = createFakeEngine(scene);
  const events: GameEvent[] = [];
  const result = engine.dispatch({ type: "start_run", config });
  if (result.ok) events.push(...result.events);
  return {
    engine, events,
    run(ticks: number, input = idle) { for (let i = 0; i < ticks; i++) events.push(...engine.step(input)); },
    do(command: Parameters<typeof engine.dispatch>[0]) {
      const r = engine.dispatch(command);
      expect(r.ok).toBe(true);
      if (r.ok) events.push(...r.events);
    },
    phase: () => engine.getState().phase,
  };
}
const count = (events: GameEvent[], type: GameEvent["type"]) => events.filter((e) => e.type === type).length;

test("预览里的道具价格与正式内容表一致", () => {
  for (const item of Object.values(gameContent.items)) {
    expect(ITEMS[item.id].price).toBe(Math.round(item.basePrice * gameContent.hero.shopPriceMul));
  }
});

test("每个场景直达对应阶段，事件里的阶段首尾相接，状态是纯 JSON", () => {
  const expected: Record<Scene, GamePhase> = {
    "volley-blue": "playing", "volley-six": "playing", "volley-orange": "playing", "volley-booms": "playing",
    "volley-rays": "playing", "volley-towers": "playing", "volley-mixed": "playing", "volley-boss": "playing",
    "volley-guns-4": "playing", "volley-rays-4": "playing", "volley-towers-4": "playing", "volley-booms-4": "playing",
    battle: "playing", mobs: "playing", weapons: "playing", "weapons-red": "playing", bullets: "playing",
    "big-map": "playing", "pickup-emp": "playing", gpt: "playing", "gpt-rage": "playing", grok: "playing", "grok-rage": "playing", gemini: "playing", "gemini-cycle": "playing", "boss-away": "playing", koth: "playing",
    stress: "playing", sweep: "playing", levelup: "levelup",
    shop: "shop", "shop-full": "shop", "shop-blue": "shop", "shop-poor": "shop", victory: "victory",
    "victory-timeout": "victory", gameover: "gameover", "gameover-boss": "gameover",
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

test("压力场景 60 秒内同屏数量恒在上限：60 杂兵、双子、10 炮台、150 弹、200 掉落", () => {
  const s = open("stress");
  for (let i = 0; i < 3600; i++) {
    s.run(1);
    const { enemies, turrets, projectiles, pickups, phase } = s.engine.getState();
    if (
      enemies.length !== 62 ||
      turrets.length !== 10 ||
      projectiles.length !== 150 ||
      pickups.length !== 200 ||
      phase !== "playing"
    ) {
      expect([enemies.length, turrets.length, projectiles.length, pickups.length, phase], `tick ${i}`)
        .toEqual([62, 10, 150, 200, "playing"]);
    }
  }
  const { enemies, turrets, projectiles, pickups, phase } = s.engine.getState();
  expect([enemies.length, turrets.length, projectiles.length, pickups.length, phase])
    .toEqual([62, 10, 150, 200, "playing"]);
}, 15_000);

test("吸豆：清场、54 tick 内全部入账、有升级先去升级", () => {
  const s = open("sweep");
  while (s.phase() === "playing") s.run(1);
  const { enemies, projectiles, spawnMarkers, pickups } = s.engine.getState();
  expect([enemies.length, projectiles.length, spawnMarkers.length]).toEqual([0, 0, 0]);
  expect(pickups.length).toBeGreaterThan(20);
  s.run(53);
  expect(s.phase()).toBe("wave_sweep");
  s.run(1);
  expect(s.phase()).toBe("levelup");
  expect(s.engine.getState().pickups.length).toBe(0);
  expect(count(s.events, "wave_cleared")).toBe(1);
});

test("正常一局：站着不动会阵亡，重开后状态干净", () => {
  const s = open(null);
  s.run(1600);
  // 死因要和最后一次受伤对得上
  expect(s.engine.getUiSnapshot().result?.killedBy).toEqual({ enemyId: "popup_bug", name: "弹窗虫" });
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
  expect(s.engine.getState().player.x).toBeGreaterThan(1500);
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

test("满槽场景：四行数值的卡、直购升阶、一键合并、离开后进第 5 波", () => {
  const { engine } = open("shop-full");
  const cards = engine.getUiSnapshot().shop!.cards;
  expect(cards.map((c) => c.statLines.length)).toEqual([4, 4, 3]);
  expect(cards[1].mergeIntoSlot).toBe(4);
  const bought = engine.dispatch({ type: "buy_card", index: 1 });
  expect(bought.ok && bought.events.map((e) => e.type)).toEqual(["card_bought", "weapon_merged"]);
  expect(engine.getState().weapons[4]).toMatchObject({ weaponId: "mini_turret", tier: 2 });
  expect(engine.dispatch({ type: "merge_all" }).ok).toBe(true);
  expect(engine.getState().weapons[0]).toMatchObject({ weaponId: "whale_gun", tier: 2 });
  expect(engine.getState().weapons[1]).toBeNull();
  const left = engine.dispatch({ type: "leave_shop" });
  expect(left.ok && left.events.map((e) => e.type)).toEqual(["phase_changed", "wave_started"]);
  expect(engine.getState()).toMatchObject({ phase: "playing", wave: { wave: 5, clearReason: null } });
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

const has = (events: GameEvent[], match: Partial<Record<string, unknown>>) =>
  events.some((e) => Object.entries(match).every(([k, v]) => (e as unknown as Record<string, unknown>)[k] === v));

test("三种杂兵都会出场、开火；四种武器都会开火命中，红阶射线带爆破", () => {
  const mobs = open("mobs");
  mobs.run(1200);
  for (const enemyId of ["popup_bug", "ad_turret", "fat_slime"]) {
    expect(has(mobs.events, { type: "enemy_spawned", enemyId }), enemyId).toBe(true);
  }
  expect(has(mobs.events, { type: "enemy_fired", enemyId: "ad_turret" })).toBe(true);
  for (const scene of ["weapons", "weapons-red"] as const) {
    const s = open(scene);
    let returning = false;
    let turrets = 0;
    for (let i = 0; i < 1200; i++) {
      s.run(1);
      const state = s.engine.getState();
      returning ||= state.projectiles.some((b) => b.kind === "boomerang" && b.returning);
      turrets = Math.max(turrets, state.turrets.length);
    }
    expect(returning).toBe(true);
    expect(turrets).toBeGreaterThan(1);
    for (const weaponId of ["think_ray", "boom_whale", "mini_turret"]) {
      expect(has(s.events, { type: "weapon_fired", weaponId }), weaponId).toBe(true);
      expect(has(s.events, { type: "enemy_hit", weaponId }), weaponId).toBe(true);
    }
    expect(count(s.events, "turret_fired")).toBeGreaterThan(0);
    expect(count(s.events, "explosion") > 0).toBe(scene === "weapons-red");
    // 命中带的品阶必须是场上这种武器真有的品阶
    const owned = new Set(s.engine.getState().weapons.map((w) => w && `${w.weaponId}:${w.tier}`));
    const hits = s.events.flatMap((e) => (e.type === "enemy_hit" ? [`${e.weaponId}:${e.tier}`] : []));
    expect(hits.filter((key) => !owned.has(key))).toEqual([]);
  }
});

test("弹幕场景：稳定后敌弹密集，同时有不少友方弹丸", () => {
  const s = open("bullets");
  s.run(600);
  let enemy = 0;
  let friendly = 0;
  for (let i = 0; i < 1200; i++) {
    s.run(1);
    const { projectiles } = s.engine.getState();
    const n = projectiles.filter((b) => b.faction === "enemy").length;
    enemy += n / 1200;
    friendly = Math.max(friendly, projectiles.length - n);
  }
  expect(enemy).toBeGreaterThan(30);
  expect(friendly).toBeGreaterThan(12);
});

test("Grok：四个动作循环，冲锋走在红线里且不出界，被打死爆 10 枚金币后重新出场", () => {
  const s = open("grok");
  const actions = new Set<string>();
  let line: { x1: number; y1: number; x2: number; y2: number } | null = null;
  let dashes = 0;
  for (let i = 0; i < 3600; i++) {
    s.run(1);
    const { enemies, telegraphs } = s.engine.getState();
    const boss = enemies.find((e) => e.enemyId === "grok_elite");
    if (telegraphs[0]) line = { ...telegraphs[0] };
    expect(telegraphs.length).toBe(boss?.action === "aim" ? 1 : 0);
    if (!boss) continue;
    actions.add(boss.action);
    expect(boss.x).toBeGreaterThanOrEqual(WALKABLE.minX - 1e-6);
    expect(boss.y).toBeLessThanOrEqual(WALKABLE.maxY + 1e-6);
    if (boss.action === "rest" && boss.actionTicks === 42 && line) {
      expect(Math.hypot(boss.x - line.x2, boss.y - line.y2)).toBeLessThan(0.01);
      dashes++;
    }
  }
  expect(dashes).toBeGreaterThan(1);
  expect([...actions].sort()).toEqual(["aim", "dash", "move", "rest"]);
  expect(has(s.events, { type: "enemy_killed", enemyId: "grok_elite" })).toBe(true);
  expect(s.events.filter((e) => e.type === "enemy_spawned" && e.enemyId === "grok_elite").length).toBeGreaterThan(1);
});

test("双子：扇形星弹、一条换位预警线、换到对方的位置；死一只后不再换位，另一只编号不变", () => {
  const s = open("gemini");
  let ends: number[] | null = null;
  let swaps = 0;
  let solo = false;
  for (let i = 0; i < 4800; i++) {
    const before = s.events.length;
    s.run(1);
    const { enemies, telegraphs } = s.engine.getState();
    const twins = enemies.filter((e) => e.enemyId === "gemini_twin");
    const { bosses } = s.engine.getUiSnapshot().hud;
    expect(bosses.map((b) => b.index)).toEqual(twins.map((e) => e.bossIndex).sort());
    const [a, b] = twins;
    const swapTelegraphs = telegraphs.filter((t) => t.kind === "gemini_swap");
    if (swapTelegraphs[0]) {
      expect(swapTelegraphs.length).toBe(1);
      const t = swapTelegraphs[0];
      ends = [t.x1, t.y1, t.x2, t.y2];
      expect(ends).toEqual([a!.x, a!.y, b!.x, b!.y]);
    }
    const now = s.events.slice(before);
    if (now.some((e) => e.type === "boss_dashed")) expect(now.filter((e) => e.type === "boss_dashed").length).toBe(2);
    if (a && b && a.action === "dash" && a.actionTicks === 1 && ends) {
      // 最后一个冲刺帧已经到达终点，下一帧恢复走位。
      const pos = s.engine.getState().enemies.filter((e) => e.enemyId === "gemini_twin");
      if (pos.length === 2) {
        [pos[1]!.x, pos[1]!.y, pos[0]!.x, pos[0]!.y].forEach((v, k) => expect(v).toBeCloseTo(ends![k]!, 3));
        swaps++;
      }
    }
    if (twins.length === 1 && telegraphs.length === 0) solo = true;
  }
  expect(swaps).toBeGreaterThan(0);
  expect(solo).toBe(true);
  expect(has(s.events, { type: "enemy_fired", enemyId: "gemini_twin" })).toBe(true);
});

test.each(["gemini", "gemini-cycle"] as const)("%s 两只双子出生血量为 v6 回调后的 3600", scene => {
  const s = open(scene);
  // 假引擎允许落地当帧受击，移除武器以只检查出生值。
  (s.engine.getState() as GameState).weapons.fill(null);
  s.run(48);
  expect(s.engine.getUiSnapshot().hud.bosses.map(b => [b.hp, b.maxHp])).toEqual([[3600, 3600], [3600, 3600]]);
});

test("双子同一 tick 落地：先发起预警的是 0 号", () => {
  const s = open("gemini");
  let checked = 0;
  for (let i = 0; i < 4800; i++) {
    const before = s.events.length;
    s.run(1);
    const landed = s.events.slice(before).flatMap((e) =>
      e.type === "enemy_spawned" && e.enemyId === "gemini_twin" ? [e] : []);
    if (landed.length !== 2) continue;
    const warned = s.events.flatMap((e) =>
      e.type === "spawn_warned" && e.enemyId === "gemini_twin" ? [e] : []).slice(-2);
    // 没有改点时，落地位置就是预警位置，按它把预警和出场对上
    warned.forEach((w, index) => {
      const enemy = landed.find((e) => e.x === w.x && e.y === w.y);
      if (!enemy) return;
      expect(s.engine.getState().enemies.find((e) => e.id === enemy.id)?.bossIndex).toBe(index);
      checked++;
    });
  }
  expect(checked).toBeGreaterThanOrEqual(2);
});

test("升级场景：选三次、每次文字齐全，选完进商店，再进下一波", () => {
  const s = open("levelup");
  for (const remaining of [3, 2, 1]) {
    const { upgrade, stats } = s.engine.getUiSnapshot();
    expect(upgrade!.remaining).toBe(remaining);
    expect(new Set(upgrade!.options.map((o) => o.stat)).size).toBe(3);
    for (const o of upgrade!.options) {
      const percent = o.stat !== "maxHp" && o.stat !== "pickupRadius";
      expect(o.valueText).toBe(`+${o.value}${percent ? "%" : ""}`);
    }
    s.do({ type: "choose_upgrade", index: 0 });
    expect(s.engine.getUiSnapshot().stats).not.toEqual(stats);
  }
  expect(s.engine.getUiSnapshot()).toMatchObject({ phase: "shop", upgrade: null, shop: { isFinalShop: false } });
  s.do({ type: "leave_shop" });
  expect(s.engine.getUiSnapshot().hud).toMatchObject({ wave: 4, lastWave: 5 });
});

test("两种通关、两种阵亡的结算信息", () => {
  const result = (scene: Scene) => open(scene).engine.getUiSnapshot().result;
  expect(result("victory")).toMatchObject({ clearReason: "bosses_dead", killedBy: null });
  expect(result("victory-timeout")).toMatchObject({ clearReason: "timeout", killedBy: null });
  expect(result("gameover")).toMatchObject({ clearReason: null, killedBy: { name: "弹窗虫" } });
  expect(result("gameover-boss")).toMatchObject({ clearReason: null, killedBy: { name: "黑心双子 Gemini" } });
});

test("从标题能连续走完 5 波，最后直接通关，不进商店", () => {
  const s = open(null);
  const circle = (i: number): InputFrame => ({ ...idle, moveX: Math.sin(i / 40), moveY: Math.cos(i / 40), dash: i % 180 === 0 });
  let retries = 0;
  for (let i = 0; i < 40000 && s.phase() !== "victory"; i++) {
    const phase = s.phase();
    if (phase === "levelup") s.do({ type: "choose_upgrade", index: 0 });
    else if (phase === "shop") {
      s.engine.dispatch({ type: "buy_card", index: 0 });
      s.engine.dispatch({ type: "merge_all" });
      s.do({ type: "leave_shop" });
    } else if (phase === "gameover") {
      // 假引擎不保证难度，死了就换种子再来
      s.do({ type: "start_run", config: { ...config, seed: 100 + ++retries } });
    } else s.run(1, circle(i));
  }
  expect(s.phase()).toBe("victory");
  const lastRun = s.events.slice(s.events.map((e) => e.type).lastIndexOf("run_started"));
  expect(lastRun.flatMap((e) => (e.type === "wave_started" ? [e.wave] : []))).toEqual([1, 2, 3, 4, 5]);
  expect(lastRun.at(-1)).toEqual({ type: "phase_changed", from: "wave_sweep", to: "victory" });
});

test("大地图：贴着墙角时，红叉只在视野框内；从框外不开火、不瞄准、不换位", () => {
  const corner: InputFrame = { ...idle, moveX: -1, moveY: -1 };
  for (const scene of ["mobs", "grok", "gemini", "boss-away"] as const) {
    const s = open(scene);
    for (let i = 0; i < 3600; i++) {
      const known = new Map(s.engine.getState().enemies.map((e) => [e.id, { x: e.x, y: e.y }]));
      const events = s.engine.step(i < 900 ? corner : idle);
      const { player, enemies } = s.engine.getState();
      for (const e of events) {
        if (e.type === "spawn_warned" || e.type === "spawn_relocated") expect(inSight(player, e)).toBe(true);
        if (e.type === "enemy_fired") expect(inSight(player, e), `${scene} 开火`).toBe(true);
        if (e.type === "dash_warned") {
          for (const b of enemies) {
            if (b.enemyId === e.enemyId) expect(inSight(player, known.get(b.id)!), `${scene} 预警`).toBe(true);
          }
        }
      }
    }
  }
});

test("大地图：Boss 掉队时按 253px/s 追上，回到 480px 内恢复原速", () => {
  const s = open("boss-away");
  let far = 0;
  let back = 0;
  for (let i = 0; i < 479; i++) {
    const dashing = s.engine.getState().enemies.some((e) => e.action === "dash");
    s.run(1);
    if (dashing) continue;
    const { player, enemies } = s.engine.getState();
    for (const e of enemies) {
      const before = Math.hypot(e.prevX - player.x, e.prevY - player.y);
      const step = Math.hypot(e.x - e.prevX, e.y - e.prevY) * 60;
      if (e.action !== "move") continue;
      if (before > 481) { far++; expect(step).toBeCloseTo(253, 3); }
      else if (before < 479) { back++; expect(step).toBeLessThan(100); }
    }
  }
  expect(far).toBeGreaterThan(60);
  expect(back).toBeGreaterThan(0);
});

test("压力场景：玩家边走边冲，150 弹、62 敌、10 炮台、200 掉落都留在视野框附近", () => {
  const s = open("stress");
  let sightChecks = 0;
  for (let i = 0; i < 900; i++) {
    const a = Math.floor(i / 150) * 2;
    s.run(1, { ...idle, moveX: Math.cos(a), moveY: Math.sin(a), dash: i % 200 === 0 });
    const { player, projectiles, enemies, turrets, pickups } = s.engine.getState();
    if (
      projectiles.length !== 150 ||
      enemies.length !== 62 ||
      turrets.length !== 10 ||
      pickups.length !== 200
    ) {
      expect([projectiles.length, enemies.length, turrets.length, pickups.length], `tick ${i}`)
        .toEqual([150, 62, 10, 200]);
    }
    for (const b of projectiles) {
      sightChecks++;
      if (!inSight(player, b)) expect(inSight(player, b), `tick ${i} projectile ${b.id}`).toBe(true);
    }
    for (const b of turrets) {
      sightChecks++;
      if (!inSight(player, b)) expect(inSight(player, b), `tick ${i} turret ${b.id}`).toBe(true);
    }
    for (const b of pickups) {
      sightChecks++;
      if (!inSight(player, b)) expect(inSight(player, b), `tick ${i} pickup ${b.id}`).toBe(true);
    }
    for (const e of enemies) {
      if (e.action !== "move") continue;
      sightChecks++;
      if (!inSight(player, e)) expect(inSight(player, e), `tick ${i} enemy ${e.id}`).toBe(true);
    }
  }
  const { projectiles, enemies, turrets, pickups } = s.engine.getState();
  expect([projectiles.length, enemies.length, turrets.length, pickups.length]).toEqual([150, 62, 10, 200]);
  expect(sightChecks).toBeGreaterThanOrEqual(900 * (150 + 10 + 200));
}, 15_000);

test("换点和 Boss 出场：正好 8 个候选里最远的，第二只双子避开第一只", () => {
  const { engine } = open("mobs");
  const state = engine.getState() as GameState;
  const draw = [0.5, 0.5, 0.9, 0.9, 0.1, 0.5, 0.99, 0.99, 0.2, 0.2, 0.8, 0.1, 0.05, 0.9, 0.9, 0.05, 0.01, 0.01, 0, 0];
  const pick = (other?: { x: number; y: number }) => {
    let i = 0;
    const p = farthestPoint({ state, random: () => draw[i++]! } as Battle, other);
    return { p, used: i };
  };
  const box = walkableSight(state.player);
  const at = (u: number, v: number) => ({
    x: box.minX + u * (box.maxX - box.minX), y: box.minY + v * (box.maxY - box.minY),
  });
  // 第一个点就在玩家身上，不算候选；第 9 个候选 (0, 0) 更远，但不该抽到
  expect(pick()).toEqual({ p: at(0.99, 0.99), used: 18 });
  expect(pick(at(0.99, 0.99)).p).toEqual(at(0.01, 0.01));
});

test("boss-away：多个种子下，换位线的两端始终对着两只双子，不会中途被送走", () => {
  for (let seed = 0; seed < 8; seed++) {
    const engine = createFakeEngine("boss-away");
    engine.dispatch({ type: "start_run", config: { ...config, seed } });
    let sent = 0;
    for (let i = 0; i < 3000; i++) {
      engine.step(idle);
      const { enemies, telegraphs } = engine.getState();
      const [a, b] = enemies;
      if (a!.x > 1700 && a!.y < 80) sent++;
      for (const t of telegraphs) {
        if (t.kind !== "gemini_swap") continue;
        expect([t.x1, t.y1, t.x2, t.y2]).toEqual([a!.x, a!.y, b!.x, b!.y]);
      }
    }
    expect(sent).toBeGreaterThan(3);
  }
});

test("大地图：开火倒计时不足 18 时离框退回 18，回到框内再亮满 18 tick 才开火", () => {
  const { engine } = open("mobs");
  const state = engine.getState() as GameState;
  const turret = state.enemies.find((e) => e.enemyId === "ad_turret")!;
  // 只留这一只，玩家不动也打不死它
  Object.assign(state, { enemies: [turret], weapons: [null, null, null, null, null, null] });
  state.wave.nextSpawnTicks = 1e6;
  const { player } = state;
  const step = () => engine.step(idle).some((e) => e.type === "enemy_fired");
  turret.shotCooldownTicks = 5;
  turret.x = player.x + 700;
  turret.y = player.y;
  for (let i = 0; i < 3; i++) expect(step()).toBe(false);
  expect(turret.shotCooldownTicks).toBe(18);
  turret.x = player.x + 400;
  for (let i = 0; i < 17; i++) expect(step()).toBe(false);
  expect(step()).toBe(true);
});

test("v3 KOTH 场景：预告 → 激活 → 占点里程碑 → 出圈宽限与慢衰减 → 占满 4 项奖励与 6s 超频", () => {
  const s = open("koth");
  expect(has(s.events, { type: "node_warned" })).toBe(true);
  expect(s.engine.getState().dataNode).toMatchObject({ state: "warning", radius: 115, progress: 0 });
  expect(s.engine.getState().player.hp).toBe(50);

  // 1.5s（90 tick）后激活
  s.run(90);
  expect(has(s.events, { type: "node_spawned" })).toBe(true);
  const activeNode = s.engine.getState().dataNode!;
  expect(activeNode).toMatchObject({ state: "active", progress: 0, playerInside: false, ttlTicks: 1320 });
  expect(s.engine.getUiSnapshot().hud.dataNode).toMatchObject({ state: "active", progress: 0, secondsLeft: 22 });

  // 走入圈内占到 50%（150 tick），确认触发 25 / 50 里程碑
  const toNode: InputFrame = { ...idle, pointer: { x: activeNode.x, y: activeNode.y } };
  while ((s.engine.getState().dataNode?.progressTicks ?? 0) < 150) s.run(1, toNode);
  expect(has(s.events, { type: "node_progress", milestone: 25 })).toBe(true);
  expect(has(s.events, { type: "node_progress", milestone: 50 })).toBe(true);
  expect(s.engine.getState().dataNode!.playerInside).toBe(true);

  // 立刻离开圈外：先触发 node_left，1.0s（60 tick）宽限期内进度冻结不衰减
  const state = s.engine.getState() as GameState;
  state.player.x = state.player.prevX = activeNode.x + 220;
  const beforeLeave = state.dataNode!.progressTicks;
  s.run(1, idle);
  expect(has(s.events, { type: "node_left" })).toBe(true);
  s.run(58, idle);
  expect(state.dataNode).toMatchObject({ graceTicks: 1, decaying: false });
  s.run(1, idle);
  expect(s.engine.getState().dataNode!.progressTicks).toBe(beforeLeave);
  expect(state.dataNode).toMatchObject({ graceTicks: 0, decaying: true });
  expect(s.engine.getUiSnapshot().hud.dataNode?.decaying).toBe(true);

  // 再离圈 40 tick：按 25% 速率衰减 10 tick 进度
  s.run(40, idle);
  expect(s.engine.getState().dataNode!.decaying).toBe(true);
  expect(s.engine.getState().dataNode!.progressTicks).toBeCloseTo(beforeLeave - 10, 5);

  // 回到圈内占满：触发 75 里程碑 + node_captured + 回血 + 6s 超频 + 8 金币 3 经验豆
  state.player.x = state.player.prevX = activeNode.x;
  state.player.y = state.player.prevY = activeNode.y;
  // 隔离随机冷却液，保证占满时有缺血可恢复。
  state.player.hp = 50;
  state.player.invulnTicks = 200;
  state.weapons.fill(null);
  state.combatDrops = [];
  const hpBefore = state.player.hp;
  const dmgBefore = s.engine.getUiSnapshot().stats.damagePct;
  const spdBefore = s.engine.getUiSnapshot().stats.attackSpeedPct;
  const pickupsBefore = state.pickups.length;
  for (let i = 0; i < 200 && s.engine.getState().dataNode !== null; i++) s.run(1, idle);

  const captured = s.events.find((e) => e.type === "node_captured");
  expect(captured).toBeDefined();
  expect(captured!.type === "node_captured" && captured!.gold).toBe(25);
  expect(captured!.type === "node_captured" && captured!.heal).toBeGreaterThan(0);
  expect(captured!.type === "node_captured" && captured!.overclockSec).toBe(6);
  expect(has(s.events, { type: "node_progress", milestone: 75 })).toBe(true);
  expect(s.engine.getState().dataNode).toBeNull();
  expect(s.engine.getState().player.hp).toBeGreaterThan(hpBefore);
  expect(s.engine.getState().player.overclockTicks).toBe(360);
  expect(s.engine.getUiSnapshot().hud.overclockSecondsLeft).toBe(6);
  expect(s.engine.getUiSnapshot().hud.nodesCaptured).toBe(1);
  expect(s.engine.getUiSnapshot().stats.damagePct).toBe(dmgBefore + 25);
  expect(s.engine.getUiSnapshot().stats.attackSpeedPct).toBe(spdBefore + 25);
  expect(state.pickups.length).toBeGreaterThanOrEqual(pickupsBefore);

  // 超频 360 tick 后归零，且 koth 场景 3 秒后自动刷新下一个节点
  s.run(360, idle);
  expect(s.engine.getState().player.overclockTicks).toBe(0);
  expect(s.engine.getUiSnapshot().hud.overclockSecondsLeft).toBe(0);
  expect(s.engine.getState().dataNode).not.toBeNull();
});

test("节点预告中进圈，激活当帧显示圈内但尚未累计进度", () => {
  const s = open("koth");
  const state = s.engine.getState() as GameState;
  state.player.x = state.dataNode!.x;
  s.run(89);
  expect.soft(state.dataNode).toMatchObject({ state: "warning", playerInside: true });
  s.run(1);
  expect(s.engine.getUiSnapshot().hud.dataNode).toMatchObject({ state: "active", playerInside: true, progress: 0 });
});

test.each([[0, 28, 7500], [7500, 29, 5000]])("二波加金百分之十五，初始余数 %i", (carry, gold, left) => {
  const s = open("koth");
  const state = s.engine.getState() as GameState;
  state.player.x = state.dataNode!.x;
  state.player.stats.goldDropPct = 15;
  // 隔离节点金币结转，避免周围杂兵的真实掉落也进入同一余数。
  state.enemies = [];
  state.wave.nextSpawnTicks = 10000;
  state.goldCarry = carry;
  s.run(390);
  expect(s.events.find(e => e.type === "node_captured")).toMatchObject({ gold });
  expect(state.goldCarry).toBe(left);
});

test("双子落地保留完整首段、星弹和换位计时", () => {
  const s = open("gemini-cycle");
  s.run(48);
  const pair = s.engine.getState().enemies.filter(e => e.enemyId === "gemini_twin");
  expect(pair.map(e => [e.bossPhaseTicks, e.shotCooldownTicks, e.swapCooldownTicks]))
    .toEqual([[240, 132, 390], [240, 264, 390]]);
});

test("双子成神前两轮星弹相隔 90 tick，回常规同帧预警换位", () => {
  const s = open("gemini-cycle");
  const shots: number[] = [];
  for (let tick = 1; tick <= 978; tick++) {
    const events = s.engine.step(idle);
    if (events.some(e => e.type === "enemy_fired" && e.enemyId === "gemini_twin")) shots.push(tick);
    if (tick === 978) {
      expect.soft(events.map(e => e.type)).toEqual(expect.arrayContaining(["boss_phase_changed", "dash_warned"]));
      expect.soft(s.engine.getState().telegraphs[0]?.kind).toBe("gemini_swap");
    }
  }
  expect(shots.slice(0, 3)).toEqual([180, 312, 402]);
});

test("双子连续两次换位首帧即位移，恢复开火不累积延迟", () => {
  const s = open("gemini-cycle");
  const volleys: number[] = [];
  const swaps: number[] = [];
  s.run(48);
  for (let tick = 1; tick <= 1020; tick++) {
    const events = s.engine.step(idle);
    for (const event of events) {
      if (event.type === "enemy_fired" && event.enemyId === "gemini_twin") volleys.push(tick);
      if (event.type !== "boss_dashed") continue;
      const e = s.engine.getState().enemies.find(e => e.id === event.id)!;
      swaps.push(tick);
      expect.soft(Math.hypot(e.x - e.prevX, e.y - e.prevY)).toBeCloseTo(e.dashSpeed / 60, 6);
    }
  }
  // 第 1 次为成神期星雷换位（0.95s = 57 tick 前摇，比旧 54 tick 多暂停开火 3 tick），第 2 次为常规换位（54 tick）
  expect(swaps).toEqual([447, 447, 984, 984]);
  expect(volleys).toEqual([132, 264, 354, 360, 534, 1017]);
});

test("v3 KOTH 节点超时未占满发出 node_expired 并清除", () => {
  const s = open("koth");
  // 站原地不动（节点在 +280px 处），1.5s 预告 + 22s 激活后应超时消失
  s.run(90 + 1320, idle);
  expect(has(s.events, { type: "node_expired" })).toBe(true);
  expect(s.engine.getState().dataNode).toBeNull();
});

test("v3 双子三态循环：normal 聚能 → god 无敌限频免疫/7星弹 → burnout 歇菜停火易伤×1.5 → normal", () => {
  const s = open("gemini-cycle");
  const phasesSeen = new Set<string>();
  let sawCharging = false;
  let godImmuneEvents = 0;
  let godHitEvents = 0;
  let godHpDropped = false;
  let maxGodStarVolley = 0;
  let burnoutFired = false;
  let burnoutVulnerableHits = 0;

  for (let i = 0; i < 1200; i++) {
    const beforeLen = s.events.length;
    const beforeProj = s.engine.getState().projectiles.filter((p) => p.kind === "enemy_star").length;
    const beforeHp = new Map(
      s.engine.getState().enemies.filter((e) => e.enemyId === "gemini_twin").map((e) => [e.id, e.hp]),
    );
    s.run(1, idle);
    const now = s.events.slice(beforeLen);
    const twins = s.engine.getState().enemies.filter((e) => e.enemyId === "gemini_twin");
    if (twins.length === 0) continue;
    const phase = twins[0]!.bossPhase!;
    phasesSeen.add(phase);
    if (twins[0]!.phaseCharging) sawCharging = true;

    // 两只存活双子形态与计时完全同步
    if (twins.length === 2) {
      expect(twins[1]!.bossPhase).toBe(twins[0]!.bossPhase);
      expect(twins[1]!.bossPhaseTicks).toBe(twins[0]!.bossPhaseTicks);
    }

    // 每次切态只发一条 boss_phase_changed
    expect(now.filter((e) => e.type === "boss_phase_changed").length).toBeLessThanOrEqual(1);

    if (phase === "god") {
      expect(twins[0]!.invulnerable).toBe(true);
      expect(twins[0]!.damageTakenMul).toBe(0);
      expect(s.engine.getUiSnapshot().hud.bosses[0]).toMatchObject({ bossPhase: "god", invulnerable: true, damageTakenMul: 0 });
      for (const t of twins) {
        const prev = beforeHp.get(t.id);
        if (prev !== undefined && t.hp < prev) godHpDropped = true;
      }
      godImmuneEvents += now.filter((e) => e.type === "enemy_immune" && e.enemyId === "gemini_twin").length;
      godHitEvents += now.filter((e) => e.type === "enemy_hit" && e.enemyId === "gemini_twin").length;
      const afterProj = s.engine.getState().projectiles.filter((p) => p.kind === "enemy_star").length;
      if (now.some((e) => e.type === "enemy_fired" && e.enemyId === "gemini_twin")) {
        maxGodStarVolley = Math.max(maxGodStarVolley, afterProj - beforeProj);
      }
    }

    if (phase === "burnout") {
      expect(twins[0]!.invulnerable).toBe(false);
      expect(twins[0]!.damageTakenMul).toBe(1.5);
      if (now.some((e) => e.type === "enemy_fired" && e.enemyId === "gemini_twin")) burnoutFired = true;
      burnoutVulnerableHits += now.filter((e) => e.type === "enemy_hit" && e.enemyId === "gemini_twin" && e.vulnerable).length;
    }
  }

  expect([...phasesSeen].sort()).toEqual(["burnout", "god", "normal"]);
  expect(sawCharging).toBe(true);
  expect(godHpDropped).toBe(false);
  expect(godHitEvents).toBe(0);
  // 限频：6 秒 god 期双子合计最多约 2 * 3 * 6 = 36 次免疫提示（绝不每发都刷屏）
  expect(godImmuneEvents).toBeGreaterThan(0);
  expect(godImmuneEvents).toBeLessThanOrEqual(40);
  expect(maxGodStarVolley).toBe(7);
  expect(burnoutFired).toBe(false);
  expect(burnoutVulnerableHits).toBeGreaterThan(0);
  expect(has(s.events, { type: "boss_phase_changed", from: "normal", to: "god" })).toBe(true);
  expect(has(s.events, { type: "boss_phase_changed", from: "god", to: "burnout" })).toBe(true);
  expect(has(s.events, { type: "boss_phase_changed", from: "burnout", to: "normal" })).toBe(true);
});

test("v3 双子 god 结束时：aim 中立刻取消换位并清预警，dash 中等冲完再切 burnout", () => {
  // 场景 1：aim 中 god 到期 → 立刻取消换位与预警并切 burnout
  {
    const s = open("gemini-cycle");
    s.run(60, idle); // 等双子落地
    const state = s.engine.getState() as GameState;
    const twins = state.enemies.filter((e) => e.enemyId === "gemini_twin");
    expect(twins.length).toBe(2);
    for (const t of twins) {
      t.bossPhase = "god";
      t.bossPhaseTicks = 1;
      t.bossPhaseTotal = 360;
      t.invulnerable = true;
      t.damageTakenMul = 0;
      t.action = "aim";
      t.actionTicks = 30;
    }
    state.telegraphs.push({
      id: 9999, ownerId: twins[0]!.id, kind: "gemini_swap",
      x1: twins[0]!.x, y1: twins[0]!.y, x2: twins[1]!.x, y2: twins[1]!.y,
      width: 52, ticksLeft: 30, ticksTotal: 54,
    });
    s.run(1, idle);
    expect(twins[0]!.bossPhase).toBe("burnout");
    expect(twins[0]!.action).toBe("move");
    expect(state.telegraphs.filter((t) => t.kind === "gemini_swap")).toHaveLength(0);
  }

  // 场景 2：dash 中 god 到期 → 等 dash 走完后立刻切 burnout
  {
    const s = open("gemini-cycle");
    s.run(60, idle);
    const state = s.engine.getState() as GameState;
    const twins = state.enemies.filter((e) => e.enemyId === "gemini_twin");
    for (const t of twins) {
      t.bossPhase = "god";
      t.bossPhaseTicks = 1;
      t.bossPhaseTotal = 360;
      t.invulnerable = true;
      t.damageTakenMul = 0;
      t.action = "dash";
      t.actionTicks = 2;
      t.dirX = 1;
      t.dirY = 0;
      t.dashSpeed = 100;
    }
    s.run(1, idle);
    expect(twins[0]!.bossPhase).toBe("god"); // 冲刺还剩 1 tick，暂缓切换
    s.run(1, idle);
    expect(twins[0]!.action).toBe("move"); // 冲刺结束
    expect(twins[0]!.bossPhase).toBe("burnout"); // 立刻进入 burnout
  }
});
