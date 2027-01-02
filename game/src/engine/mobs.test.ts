import { expect, test } from "vitest";
import type {
  GameContent,
  GameState,
  ProjectileState,
  EnemyId,
  GameEvent,
} from "../contract/types";
import { gameContent } from "../data";
import { createEngine } from "./index";
import { fresh, type Frame } from "./state";
import { spawn } from "./movement";
import { fire, collect } from "./combat";
import { ARENA_WIDTH, ARENA_HEIGHT, WALKABLE } from "../contract/types";
const cx = ARENA_WIDTH / 2,
  cy = ARENA_HEIGHT / 2;
const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
const config = {
  seed: 4,
  lastWave: 1,
  shopAfterLastWave: false,
  levelUpEnabled: true,
};
function wave(n: number): GameContent {
  const c = structuredClone(gameContent);
  return { ...c, waves: [{ ...c.waves[n - 1]!, wave: 1 }] };
}
function begin(c = wave(2)) {
  c.hero.startingWeapons = [];
  c.hero.baseStats.maxHp = 99999;
  const g = createEngine(c);
  g.dispatch({ type: "start_run", config });
  return { g, s: g.getState() as GameState };
}
function orb(id: number, damage = 10): ProjectileState {
  return {
    id,
    x: cx - 4,
    y: cy,
    prevX: cx - 4,
    prevY: cy,
    radius: 7,
    faction: "enemy",
    kind: "enemy_orb",
    vx: 190,
    vy: 0,
    damage,
    crit: false,
    tier: null,
    sourceWeapon: null,
    ticksLeft: Number.MAX_SAFE_INTEGER,
    hitsLeft: 1,
    hitIds: [],
    returning: false,
  };
}
test("广告炮台出场 72 tick 首发，之后每 144 tick，直瞄且不预判", () => {
  const c = wave(2);
  c.waves[0]!.mobWeights = { ad_turret: 100, popup_bug: 0, fat_slime: 0 };
  c.rules.maxAliveEnemies = 1;
  const { g, s } = begin(c);
  const shots: number[] = [];
  let birth = 0;
  for (let i = 0; i < 500; i++) {
    for (const e of g.step({ ...idle, moveX: Math.cos(i / 50) })) {
      if (e.type === "enemy_spawned") {
        birth = s.tick;
        expect(s.enemies[0]).toMatchObject({ hp: 72.5, shotCooldownTicks: 72 });
      }
      if (e.type === "enemy_fired") {
        shots.push(s.tick - birth);
        const b = s.projectiles.at(-1)!,
          d = Math.hypot(s.player.x - e.x, s.player.y - e.y);
        expect(b.vx).toBeCloseTo((205 * (s.player.x - e.x)) / d);
        expect(b.vy).toBeCloseTo((205 * (s.player.y - e.y)) / d);
      }
    }
  }
  expect(shots).toEqual([72, 216, 360]);
});
test("胖史莱姆追击与重击沿用原伤害，血量按第 3 波倍数计算", () => {
  const c = wave(3);
  c.waves[0]!.mobWeights = { ad_turret: 0, popup_bug: 0, fat_slime: 1 };
  c.rules.maxAliveEnemies = 1;
  const { g, s } = begin(c);
  for (let i = 0; i < 78; i++) g.step(idle);
  const e = s.enemies[0]!;
  expect(e).toMatchObject({ hp: 112 * 1.95, action: "move", radius: 24 });
  const { x, y } = e;
  g.step(idle);
  expect(Math.hypot(e.x - x, e.y - y)).toBeCloseTo(64 / 60);
  for (let i = 0; i < 600; i++) g.step(idle);
  expect(e.action).not.toBe("dash");
  expect(s.stats.damageTaken).toBeGreaterThan(0);
  expect(s.stats.damageTaken % 16).toBe(0);
  expect(s.projectiles).toHaveLength(0);
});
test("弹丸仅在整个圆飞出后消失", () => {
  const { g, s } = begin();
  s.player.x = WALKABLE.maxX;
  s.projectiles.push({ ...orb(2), x: ARENA_WIDTH + 3 });
  g.step(idle);
  expect(s.projectiles).toHaveLength(1);
  g.step(idle);
  expect(s.projectiles).toHaveLength(0);
});
test("同 tick 多颗取最高伤害，同伤取小编号，受击无敌与冲刺均穿过", () => {
  const { g, s } = begin();
  s.projectiles.push(orb(2, 7), orb(3), orb(4));
  g.step(idle);
  expect(s.stats.damageTaken).toBe(10);
  expect(s.projectiles.map((b) => b.id)).toEqual([2, 4]);
  const x = s.projectiles[0]!.x;
  g.step(idle);
  expect(s.projectiles[0]!.x).toBeGreaterThan(x);
  s.player.invulnTicks = 0;
  g.step({ ...idle, dash: true });
  expect(s.stats.damageTaken).toBe(10);
  expect(s.projectiles).toHaveLength(2);
});
function readyTurret() {
  const c = wave(2);
  c.waves[0]!.mobWeights = { ad_turret: 100, popup_bug: 0, fat_slime: 0 };
  c.rules.maxAliveEnemies = 1;
  const { g, s } = begin(c);
  for (let i = 0; i < 149; i++) g.step(idle);
  s.enemies[0]!.hp = 1;
  s.enemies[0]!.x = cx + 100;
  s.enemies[0]!.y = cy;
  s.player.hp = 1;
  expect(s.enemies[0]!.shotCooldownTicks).toBe(1);
  return { g, s };
}
test("广告炮台本帧先被射线击杀，不再发射新弹", () => {
  const { g, s } = readyTurret();
  s.weapons[0] = { weaponId: "think_ray", tier: 4, cooldownTicks: 0 };
  const events = g.step(idle).map((e) => e.type);
  expect(events).toContain("enemy_killed");
  expect(events).not.toContain("enemy_fired");
  expect(s.projectiles).toHaveLength(0);
  expect(s.player.hp).toBe(1);
});
test("广告炮台发射次帧被射线击杀，已有弹丸仍然致命并记录发射者", () => {
  const { g, s } = readyTurret();
  expect(g.step(idle).map((e) => e.type)).toContain("enemy_fired");
  s.weapons[0] = { weaponId: "think_ray", tier: 4, cooldownTicks: 0 };
  const events = g.step(idle).map((e) => e.type);
  expect(events).not.toContain("enemy_fired");
  expect(events).toContain("enemy_killed");
  expect(s.enemies).toHaveLength(0);
  expect(s.projectiles).toHaveLength(1);
  for (let i = 0; i < 30; i++) g.step(idle);
  expect(s.stats.killedBy).toBe("ad_turret");
  expect(g.getUiSnapshot().result).toMatchObject({
    outcome: "gameover",
    killedBy: { enemyId: "ad_turret", name: "广告炮台" },
    clearReason: null,
  });
});
test("同 tick 中弹致命和过波不写死因，超时原因贯穿吸豆和结算", () => {
  const { g, s } = begin();
  s.wave.ticksLeft = 1;
  s.player.hp = 1;
  s.projectiles.push(orb(2));
  g.step(idle);
  expect(s.wave.clearReason).toBe("timeout");
  expect(s.player.hp).toBe(1);
  expect(s.stats.killedBy).toBeNull();
  for (let i = 0; i < 54; i++) g.step(idle);
  expect(g.getUiSnapshot().result).toMatchObject({
    killedBy: null,
    clearReason: "timeout",
  });
});
// 每 tick 移走已落地的怪，隔离存活上限，保留完整预警和随机流。
function warningCount(c: GameContent, seed: number) {
  const s = fresh(c, 1, { ...config, seed });
  const f: Frame = { s, c, events: [] };
  let total = 0;
  while (s.wave.ticksLeft > 0) {
    s.wave.ticksLeft--;
    spawn(f);
    for (const e of f.events) if (e.type === "spawn_warned") total++;
    f.events.length = 0;
    s.enemies.length = 0;
  }
  return total;
}
test("第 2 波 64 个预警，第 3 波千种子平均 107.5 ± 1", () => {
  const second = wave(2),
    third = wave(3);
  let total = 0;
  for (let i = 0; i < 1000; i++) {
    expect(warningCount(second, i)).toBe(64);
    total += warningCount(third, i);
  }
  expect(Math.abs(total / 1000 - 107.5)).toBeLessThanOrEqual(1);
}, 30000);
test.each([
  [2, 62],
  [3, 38],
] as const)("第 %i 波跨击杀金币零头精确累计，Boss 不乘系数", (n, mul) => {
  const c = wave(n),
    s = fresh(c, 1, config),
    f: Frame = { c, s, events: [] };
  s.weapons[1] = null;
  s.player.stats.goldDropPct = 15;
  let total = 0;
  const ids: EnemyId[] = ["popup_bug", "ad_turret", "fat_slime", "grok_elite"];
  for (let i = 0; i < 41; i++) {
    const id = ids[i % ids.length]!,
      def = c.enemies[id];
    s.enemies = [
      {
        id: s.nextEntityId++,
        enemyId: id,
        bossIndex: 0,
        x: cx + 5,
        y: cy,
        prevX: cx + 5,
        prevY: cy,
        radius: def.radius,
        hp: 1,
        maxHp: 1,
        action: "move",
        actionTicks: 0,
        shotCooldownTicks: 0,
        dirX: 0,
        dirY: 0,
        dashSpeed: 0,
        swapCooldownTicks: 0,
      },
    ];
    s.weapons[0] = { weaponId: "think_ray", tier: 1, cooldownTicks: 0 };
    fire(f);
    collect(f);
    total += def.gold * (id === "grok_elite" ? 100 : mul) * 115;
    expect(s.gold).toBe(Math.floor(total / 10000));
    expect(s.goldCarry).toBe(total % 10000);
  }
});
test("杂兵血量系数不影响 Boss 的落地血量", () => {
  const c = wave(3);
  const s = fresh(c, 1, config);
  for (const enemyId of ["grok_elite", "gemini_twin"] as const) {
    s.spawnMarkers.push({
      id: s.nextEntityId++,
      enemyId,
      x: 100,
      y: 100,
      ticksLeft: 1,
      ticksTotal: 48,
    });
  }
  spawn({ c, s, events: [] });
  expect(s.enemies).toHaveLength(2);
  for (const e of s.enemies) {
    expect(e.hp).toBe(c.enemies[e.enemyId].hp);
    expect(e.maxHp).toBe(e.hp);
  }
});
test("第 3 波重复运行状态与事件一致，可 JSON 往返", () => {
  function run() {
    const { g, s } = begin(wave(3));
    const events: GameEvent[] = [];
    for (let i = 0; i < 2154; i++) {
      events.push(...g.step(idle));
      if (i % 100 === 0) expect(s).toStrictEqual(JSON.parse(JSON.stringify(s)));
    }
    return { s, events };
  }
  expect(run()).toEqual(run());
});

function singleMob(id: "popup_bug" | "ad_turret" | "fat_slime") {
  const c = wave(3);
  c.rules.maxAliveEnemies = 1;
  const { s, g } = begin(c);
  s.wave.nextSpawnTicks = 999;
  s.spawnMarkers.push({ id: s.nextEntityId++, enemyId: id, x: cx + 300, y: cy, ticksLeft: 1, ticksTotal: 48 });
  return { s, g };
}

test("每第四只虫固定一翼，转向不换侧，近身后永久回追", () => {
  const { s, g } = singleMob("popup_bug");
  s.stats.spawnedByEnemy.popup_bug = 3;
  g.step(idle);
  const e = s.enemies[0]!;
  expect(e.y).toBeGreaterThan(cy);
  g.step({ ...idle, moveX: -1 });
  expect(e.flank?.y).toBe(110);
  e.x = cx + 90;
  g.step(idle);
  expect(e.flank).toBeUndefined();
  e.x = cx + 300;
  g.step(idle);
  expect(e.y).toBeLessThan(e.prevY);
});

test("炮台追停退有回差，移动不打断射击冷却", () => {
  const { s, g } = singleMob("ad_turret");
  g.step(idle);
  const e = s.enemies[0]!;
  for (const [distance, sign] of [[240, 0], [275, 0], [320, -1], [150, 1], [180, 1], [205, 0]] as const) {
    e.x = cx + distance;
    g.step(idle);
    expect(Math.sign(e.x - e.prevX)).toBe(sign);
  }
  expect(e.shotCooldownTicks).toBe(66);
});

test.each(["命中", "走出", "冲刺"] as const)("史莱姆有限前置，锁圆 51 tick 后仅判一次：%s", mode => {
  const { s, g } = singleMob("fat_slime");
  g.step({ ...idle, moveY: 1 });
  const e = s.enemies[0]!;
  expect(e.y - cy).toBeGreaterThan(0.2);
  const x = e.x = cx + 80;
  g.step(idle);
  expect(e).toMatchObject({ action: "aim", actionTicks: 51, slam: { radius: 90 } });
  for (let i = 0; i < 50; i++) g.step({ ...idle, moveX: mode === "走出" ? -1 : 0 });
  expect(e.x).toBe(x);
  expect(s.stats.damageTaken).toBe(0);
  g.step({ ...idle, dash: mode === "冲刺" });
  const damage = mode === "命中" ? gameContent.enemies.fat_slime.contactDamage : 0;
  expect(s.stats.damageTaken).toBe(damage);
  s.player.invulnTicks = 0;
  g.step(idle);
  expect(e.slam).toBeUndefined();
  expect(s.stats.damageTaken).toBe(damage);
});
