import { test, expect } from "vitest";
import { gameContent } from "../data";
import type {
  GameState,
  CombatDropKind,
  EnemyId,
  ProjectileState,
} from "../contract/types";
import { snapshot } from "./snapshot";
import { createEngine } from "./index";
import { syncPower, type Frame } from "./state";
import { spawn, hurt } from "./movement";
import { collect, agePower } from "./pickup";
import { combatDropKind, hit } from "./damage";
import { orb } from "./skills";
const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
function start() {
  const c = structuredClone(gameContent);
  c.hero.startingWeapons = [];
  c.rules.maxAliveEnemies = 0;
  const g = createEngine(c);
  g.dispatch({
    type: "start_run",
    config: {
      seed: 3,
      lastWave: 8,
      levelUpEnabled: true,
      shopAfterLastWave: false,
    },
  });
  const s = g.getState() as GameState,
    p = s.player,
    f: Frame = { s, c, events: [] };
  function body(dx = 0) {
    return {
      id: s.nextEntityId++,
      x: p.x + dx,
      y: p.y,
      prevX: p.x + dx,
      prevY: p.y,
      radius: 0,
      attracted: false,
    };
  }
  function beans(n: number, dx = 0) {
    for (let i = 0; i < n; i++)
      s.pickups.push({ ...body(dx), kind: i % 2 ? "xp" : "gold", value: 1 });
  }
  function drop(kind: CombatDropKind, dx = 0) {
    s.combatDrops!.push({ ...body(dx), kind, ticksLeft: 420, ticksTotal: 420 });
  }
  function enemy(enemyId: EnemyId, dx = 70) {
    s.spawnMarkers.push({
      enemyId,
      id: s.nextEntityId++,
      x: p.x + 300,
      y: p.y,
      ticksLeft: 1,
      ticksTotal: 48,
    });
    spawn(f);
    const e = s.enemies.at(-1)!;
    e.x = p.x + dx;
    return e;
  }
  function makeWall() {
    return {
      id: s.nextEntityId++,
      ownerId: 99,
      x1: p.x + 100,
      y1: p.y - 80,
      x2: p.x + 100,
      y2: p.y + 80,
      radius: 14,
      hp: 650,
      maxHp: 650,
      ticksLeft: 480,
      ticksTotal: 480,
    };
  }
  return { g, c, p, s, f, beans, drop, enemy, makeWall };
}
test("磁铁阈值、软上限、普通豆与限时道具共用吸附范围", () => {
  const { g, c, p, s, f, beans, drop } = start();
  expect(c.items.big_magnet.basePrice).toBe(24);
  for (const [i, max] of [20, 17, 15, 13, 12, 12].entries()) {
    s.items.big_magnet = i;
    p.stats.pickupRadius = 100 + 45 * i;
    syncPower(s, c);
    expect(p.empMax).toBe(max);
    expect(snapshot(f).stats).toMatchObject({
      empChargeEfficiencyPct: [0, 15, 30, 45, 60, 60][i],
    });
    expect(p.empRadius).toBe(Math.min(250, 180 + i * 18));
  }
  beans(1, 281);
  beans(1, 280);
  drop("drop_shield", 281);
  drop("drop_heal", 280);
  g.step(idle);
  expect(s.pickups.map((q) => q.attracted)).toEqual([false, true]);
  expect(s.combatDrops!.map((q) => q.attracted)).toEqual([false, true]);
  expect(g.getUiSnapshot()).toMatchObject({
    hud: { emp: { max: 12, radius: 250 }, combatDropCount: 2 },
    stats: { pickupRadius: 280 },
  });
});
test("EMP 消耗枚数，击杀掉落不丢失，无武器归属，不消弹，冷却与单波上限", () => {
  const { g, s, p, beans, enemy } = start();
  enemy("popup_bug");
  orb(s, "gpt_boss", { x: p.x + 110, y: p.y }, 0, 195, 8, 14);
  beans(23);
  const events = g.step(idle);
  expect(events).toContainEqual(
    expect.objectContaining({
      type: "emp_triggered",
      radius: 180,
      damage: 50,
      hitCount: 1,
      waveTriggers: 1,
    }),
  );
  expect(s.projectiles).toHaveLength(1);
  expect(s.stats.kills).toBe(1);
  expect(s.pickups.reduce((n, q) => n + q.value, 0)).toBe(5);
  expect(Object.values(s.stats.damageByWeapon).every((x) => !x)).toBe(true);
  expect(p).toMatchObject({ empCharge: 0, empCooldownTicks: 270 });
  for (let i = 0; i < 269; i++) g.step(idle);
  expect(p.empCooldownTicks).toBe(1);
  expect(p.empCharge).toBe(0);
  beans(20);
  g.step(idle);
  expect(p.empWaveTriggers).toBe(2);
  for (let i = 0; i < 4; i++) {
    p.empCooldownTicks = 0;
    beans(20);
    g.step(idle);
  }
  p.empCooldownTicks = 0;
  beans(20);
  g.step(idle);
  expect(g.getUiSnapshot().hud.emp).toMatchObject({
    capped: true,
    waveTriggers: 6,
    charge: 0,
  });
  expect(s.stats.empTriggered).toBe(6);
});
test("仅普通怪滚战斗掉落，冷却 210 帧、上限两枚、寿命 420 帧独立过期", () => {
  const { s, c, f, enemy } = start();
  c.rules.combatDrops!.mobChance.popup_bug = 1;
  const kill = (id: EnemyId) => hit(f, enemy(id), "whale_gun", 1, 99999, false);
  kill("grok_elite");
  expect(s.combatDrops).toHaveLength(0);
  kill("popup_bug");
  kill("popup_bug");
  expect(s.combatDrops).toHaveLength(1);
  expect(s.wave.combatDropCooldownTicks).toBe(210);
  for (let i = 0; i < 210; i++) agePower(f);
  kill("popup_bug");
  expect(s.combatDrops).toHaveLength(2);
  s.wave.combatDropCooldownTicks = 0;
  kill("popup_bug");
  expect(s.combatDrops).toHaveLength(2);
  for (let i = 0; i < 210; i++) agePower(f);
  expect(s.combatDrops).toHaveLength(1);
  expect(f.events).toContainEqual(
    expect.objectContaining({ type: "combat_drop_expired", reason: "timeout" }),
  );
});
test("冷却液实际回复，满血补能仅填至阈值，冷却时不给", () => {
  const { g, p, drop } = start();
  p.hp -= 3;
  drop("drop_heal");
  expect(g.step(idle)).toContainEqual(
    expect.objectContaining({
      type: "combat_drop_collected",
      heal: 3,
      empChargeGained: 0,
    }),
  );
  p.empCharge = 18;
  drop("drop_heal");
  expect(g.step(idle)).toContainEqual(
    expect.objectContaining({
      type: "combat_drop_collected",
      heal: 0,
      empChargeGained: 2,
    }),
  );
  expect(p.empCooldownTicks).toBe(270);
  drop("drop_heal");
  expect(g.step(idle)).toContainEqual(
    expect.objectContaining({
      type: "combat_drop_collected",
      heal: 0,
      empChargeGained: 0,
    }),
  );
});
test("护盾刷新不叠层，冲刺或无敌不耗盾，挡最高伤并仅清触发弹", () => {
  const { g, p, s, f, drop } = start();
  drop("drop_shield");
  g.step(idle);
  g.step(idle);
  drop("drop_shield");
  g.step(idle);
  expect(g.getUiSnapshot().hud).toMatchObject({
    shieldSecondsLeft: 6,
    shieldDurationSec: 6,
  });
  for (const dmg of [12, 18]) orb(s, "grok_elite", p, 0, 195, 8, dmg);
  p.dashTicks = 1;
  hurt(f);
  p.dashTicks = 0;
  p.invulnTicks = 1;
  hurt(f);
  expect(p.shieldTicks).toBe(360);
  p.invulnTicks = 0;
  hurt(f);
  expect(f.events.map((x) => x.type)).toEqual(["shield_blocked"]);
  expect(s.projectiles.map((b) => b.damage)).toEqual([12]);
  expect(s.stats.damageTaken).toBe(0);
  expect(p).toMatchObject({
    hp: 80,
    invulnTicks: 39,
    shieldTicks: 0,
    knockbackTicks: 7,
  });
});
test("电容按敌弹圆心消弹，按墙胶囊拆墙，杂兵击退，双子免疫与易伤", () => {
  const { p, s, f, drop, enemy, makeWall } = start();
  const a = enemy("gemini_twin"),
    b = enemy("gemini_twin"),
    mob = enemy("fat_slime");
  a.invulnerable = true;
  b.damageTakenMul = 1.5;
  for (const dx of [160, 161])
    orb(s, "grok_elite", { x: p.x + dx, y: p.y }, 0, 195, 8, 14);
  const bullet: ProjectileState = {
    ...s.projectiles[0]!,
    id: s.nextEntityId++,
    faction: "player",
    kind: "whale",
    sourceWeapon: "whale_gun",
  };
  s.projectiles.push(bullet);
  const wall = makeWall();
  s.obstacles = [
    wall,
    { ...wall, id: s.nextEntityId++, x1: p.x - 100, x2: p.x - 100, hp: 70 },
  ];
  drop("drop_bomb");
  collect(f);
  expect(s.projectiles).toHaveLength(2);
  expect(s.projectiles).toContain(bullet);
  expect(s.obstacles).toHaveLength(1);
  expect(wall.hp).toBe(573);
  expect(s.stats.wallsDestroyed).toBe(1);
  expect(s.pickups[0]!.value).toBe(2);
  expect(mob.x).toBe(p.x + 100 - 14 - mob.radius);
  expect(a.hp).toBe(3600);
  expect(b.hp).toBe(3600 - Math.round(77 * 0.5 * 1.5));
  expect(f.events).toContainEqual(
    expect.objectContaining({
      type: "combat_drop_collected",
      bombDamage: 77,
      clearedBullets: 1,
    }),
  );
});
test("波末全收普通豆但不充能，战斗掉落清场，开波重置", () => {
  const { s, g, p, beans, drop } = start();
  p.empCharge = 19;
  p.empWaveTriggers = 4;
  p.shieldTicks = p.shieldTotal = 120;
  s.wave.ticksLeft = 1;
  beans(4, 600);
  drop("drop_bomb", 600);
  const events = g.step(idle);
  expect(events).toContainEqual(
    expect.objectContaining({
      type: "combat_drop_expired",
      reason: "wave_sweep",
    }),
  );
  for (let i = 0; i < 54; i++) g.step(idle);
  expect(s.gold).toBe(2);
  expect(s.xp).toBe(2);
  expect(s.stats.empTriggered).toBe(0);
  g.dispatch({ type: "leave_shop" });
  expect(s.phase).toBe("playing");
  expect(p).toMatchObject({
    empCharge: 0,
    empCooldownTicks: 0,
    empWaveTriggers: 0,
    shieldTicks: 0,
  });
});
test("最后一帧 EMP 击杀 GPT，判定击杀胜，保底血量和事件一致", () => {
  const { g, p, s, beans, enemy } = start();
  const boss = enemy("gpt_boss", 120);
  boss.hp = 1;
  s.wave.wave = 8;
  s.wave.bossesExpected = s.wave.bossesSpawned = 1;
  p.hp = 1;
  p.empCharge = 19;
  beans(1);
  orb(s, "gpt_boss", p, 0, 195, 8, 14);
  const events = g.step(idle);
  expect(events).toContainEqual(
    expect.objectContaining({ type: "player_hit", hp: 1 }),
  );
  expect(s.player.hp).toBe(1);
  expect(s.stats.killedBy).toBeNull();
  expect(s.wave.clearReason).toBe("bosses_dead");
  expect(s.stats.killsByEnemy.gpt_boss).toBe(1);
  expect(s.pickups.reduce((sum, q) => sum + q.value, 0)).toBe(120);
});
test("盾满时长自然过期，EMP 对无敌目标无伤且不冲散 Boss", () => {
  const { g, s, p, f, enemy, drop, beans } = start();
  drop("drop_shield");
  g.step(idle);
  for (let i = 0; i < 360; i++) agePower(f);
  expect(p).toMatchObject({ shieldTicks: 0, shieldTotal: 0 });
  const a = enemy("gemini_twin"),
    b = enemy("gemini_twin");
  a.invulnerable = true;
  p.stats.damagePct = 20;
  p.stats.critChance = 100;
  beans(20);
  collect(f);
  expect(a.hp).toBe(3600);
  expect(b.hp).toBeCloseTo(3600 - 50 * 1.2 * 0.55);
  expect(b.x).toBe(p.x + 70);
  expect(s.stats.damageByWeapon.whale_gun).toBe(0);
});

test("战斗掉落低于半血为 55/22.5/22.5，恰好半血仍为 40/30/30", () => {
  const rules = gameContent.rules.combatDrops!;
  function counts(hpRatio: number) {
    const bins = { drop_heal: 0, drop_shield: 0, drop_bomb: 0 };
    for (let i = 0; i < 200; i++)
      bins[combatDropKind(rules, hpRatio, (i + 0.5) / 200)]++;
    return bins;
  }
  expect(counts(0.49)).toEqual({
    drop_heal: 110,
    drop_shield: 45,
    drop_bomb: 45,
  });
  expect(counts(0.5)).toEqual({
    drop_heal: 80,
    drop_shield: 60,
    drop_bomb: 60,
  });
});

test.each(["EMP", "电容"])(
  "%s 击杀和拆墙保留结算，不伪造武器命中",
  (source) => {
    const { s, f, beans, drop, enemy, makeWall } = start();
    const mob = enemy("popup_bug");
    mob.hp = 1;
    const wall = makeWall();
    wall.hp = 1;
    s.obstacles = [wall];
    if (source === "EMP") beans(20);
    else drop("drop_bomb");
    collect(f);
    expect(
      f.events.some(
        (e) =>
          e.type === "enemy_hit" ||
          e.type === "obstacle_hit" ||
          "weaponId" in e,
      ),
    ).toBe(false);
    expect(Object.values(s.stats.damageByWeapon).every((v) => v === 0)).toBe(
      true,
    );
    expect(f.events).toContainEqual(
      expect.objectContaining({ type: "enemy_killed", id: mob.id }),
    );
    expect(f.events).toContainEqual(
      expect.objectContaining({
        type: "obstacle_broken",
        id: wall.id,
        reason: "destroyed",
      }),
    );
    if (source === "电容")
      expect(f.events).toContainEqual(
        expect.objectContaining({
          type: "combat_drop_collected",
          kind: "drop_bomb",
          bombRadius: 220,
          bombDamage: 77,
          clearedBullets: 0,
          hitCount: 1,
        }),
      );
  },
);
