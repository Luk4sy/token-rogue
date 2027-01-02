import { expect, test } from "vitest";
import type { GameEvent, GameState } from "../contract/types";
import { gameContent } from "../data";
import { spawnBox } from "./sight";
import { snapshot } from "./snapshot";
import { createEngine } from "./index";
import { distance, spacing, removeWall } from "./obstacle";
const idle = { moveX: 0, moveY: 0, dash: false, pointer: null };
function start() {
  const c = structuredClone(gameContent);
  c.hero.startingWeapons = [];
  c.rules.maxAliveEnemies = 0;
  c.hero.baseStats.maxHp = 10000;
  c.waves = [{ ...c.waves[7]!, wave: 1 }];
  const g = createEngine(c);
  g.dispatch({
    type: "start_run",
    config: {
      seed: 3,
      lastWave: 1,
      shopAfterLastWave: false,
      levelUpEnabled: true,
    },
  });
  const s = g.getState() as GameState;
  function advance(n: number) {
    const events: GameEvent[] = [];
    for (let i = 0; i < n; i++) events.push(...g.step(idle));
    return events;
  }
  advance(240);
  const e = s.enemies[0]!;
  expect(e).toMatchObject({
    enemyId: "gpt_boss",
    hp: 8800,
    actionTicks: 192,
    gptPhase: 1,
  });
  Object.assign(e, { x: s.player.x + 300, y: s.player.y });
  return { s, g, advance, e, c };
}
test("移动冷却、三弹平行、锁墙后半血切态、后撤与下一轮五弹", () => {
  const { s, g, advance, e } = start();
  expect(advance(108).filter((v) => v.type === "enemy_fired")).toHaveLength(1);
  expect(s.projectiles.map((b) => b.sourceEnemy)).toEqual(
    Array(3).fill("gpt_boss"),
  );
  expect(new Set(s.projectiles.map((b) => b.y)).size).toBe(3);
  for (const b of s.projectiles)
    expect(b).toMatchObject({ vx: -205, vy: 0, damage: 14 });
  s.projectiles = [];
  expect(advance(84)).toContainEqual(
    expect.objectContaining({
      type: "gpt_wall_warned",
      ticksTotal: 60,
      formation: "shield",
    }),
  );
  const lines = structuredClone(s.telegraphs);
  expect(lines).toHaveLength(2);
  expect(spacing(lines[0]!, lines[1]!)).toBeGreaterThanOrEqual(95);
  expect(distance(lines[0]!, e)).toBeCloseTo(90);
  e.hp = 4401;
  s.projectiles.push({
    id: s.nextEntityId++,
    kind: "whale",
    faction: "player",
    x: e.x,
    y: e.y,
    prevX: e.x,
    prevY: e.y,
    radius: 5,
    vx: 0,
    vy: 0,
    damage: 1,
    crit: false,
    tier: 1,
    sourceWeapon: "whale_gun",
    ticksLeft: 3,
    hitsLeft: 1,
    hitIds: [],
    returning: false,
  });
  expect(advance(1).filter((v) => v.type === "gpt_phase_changed")).toHaveLength(
    1,
  );
  expect(g.getUiSnapshot().hud.bosses[0]).toMatchObject({
    hp: 4400,
    gptPhase: 2,
  });
  expect(s.telegraphs).toEqual(lines.map((t) => ({ ...t, ticksLeft: 59 })));
  const events = advance(59);
  expect(events.some((v) => v.type === "gpt_phase_changed")).toBe(false);
  const spawned = events.filter((v) => v.type === "obstacle_spawned");
  expect(spawned.map((v) => v.telegraphId)).toEqual(lines.map((t) => t.id));
  expect(g.getUiSnapshot().hud.obstacleCount).toBe(2);
  expect(e.action).toBe("rest");
  const x = e.x;
  advance(72);
  expect(e.x - x).toBeCloseTo(100);
  expect(spawned[0]!.obstacle.ticksLeft).toBe(480);
  expect(s.obstacles![0]!.ticksLeft).toBe(408);
  expect(e.shotCooldownTicks).toBe(24);
  expect(e.bossSkill).toBe("gpt_audit_beam");
  expect(s.telegraphs[0]).toMatchObject({
    kind: "gpt_audit_beam",
    ticksLeft: 57,
    width: 24,
  });
  expect(advance(57)).toContainEqual(
    expect.objectContaining({
      type: "boss_skill_triggered",
      skill: "gpt_audit_beam",
    }),
  );
  expect(s.beams).toHaveLength(1);
  const beam = s.beams![0]!;
  expect(beam).toMatchObject({ length: 520, damage: 16, ticksLeft: 66 });
  expect(s.player.shieldTicks).toBe(0);
  s.player.shieldTicks = s.player.shieldTotal = 360;
  expect(advance(65).filter((x) => x.type === "shield_blocked")).toHaveLength(
    1,
  );
  expect(beam.angle).toBeCloseTo(beam.endAngle);
  expect(Math.abs(beam.angle - beam.startAngle)).toBeCloseTo(
    (70 * Math.PI) / 180,
  );
  advance(1);
  expect(s.beams).toHaveLength(0);
  advance(24);
  expect(s.projectiles).toHaveLength(5);
  for (const [i, b] of s.projectiles.entries()) {
    expect(Math.hypot(b.vx, b.vy)).toBeCloseTo(220);
    // 激光被盾挡住仍有击退，扇形中轴取开火时的真实朝向。
    const aim = Math.atan2(e.y - s.player.y, e.x - s.player.x);
    expect(((Math.atan2(-b.vy, -b.vx) - aim) * 180) / Math.PI).toBeCloseTo(
      (i - 2) * 14,
    );
    expect(b.damage).toBe(15);
  }
  expect(advance(168)).toContainEqual(
    expect.objectContaining({
      type: "gpt_wall_warned",
      formation: "intercept",
      ticksTotal: 51,
    }),
  );
  expect(s.telegraphs).toHaveLength(3);
});
test("视野外射击冷却冻结，位置不足允许空批次", () => {
  const { s, c, e, advance } = start();
  e.x = 60;
  e.shotCooldownTicks = 1;
  e.actionTicks = 1;
  c.enemies.gpt_boss.wall.edgeMargin = 1000;
  advance(1);
  expect(e.shotCooldownTicks).toBe(1);
  expect(s.telegraphs).toHaveLength(0);
  expect(e.action).toBe("move");
  e.x = s.player.x + 300;
  advance(61);
  expect(s.obstacles).toEqual([]);
  expect(e.action).toBe("rest");
});
test.each(["击杀", "超时", "阵亡"])(
  "同帧致死弹与%s的血量、死因和奖励",
  (mode) => {
    const { s, e, g, advance } = start();
    advance(252);
    expect(s.obstacles).toHaveLength(2);
    s.player.hp = 1;
    s.projectiles = [
      {
        id: s.nextEntityId++,
        kind: "enemy_orb",
        faction: "enemy",
        sourceEnemy: "gpt_boss",
        x: s.player.x,
        y: s.player.y,
        prevX: s.player.x,
        prevY: s.player.y,
        vx: 0,
        vy: 0,
        radius: 8,
        crit: false,
        damage: 14,
        ticksLeft: 3,
        hitsLeft: 1,
        hitIds: [],
        tier: null,
        sourceWeapon: null,
        returning: false,
      },
    ];
    const kill = mode === "击杀",
      dead = mode === "阵亡";
    if (kill) {
      s.player.stats.damagePct = 100000;
      s.weapons[0] = { weaponId: "think_ray", tier: 4, cooldownTicks: 0 };
    } else if (!dead) s.wave.ticksLeft = 1;
    const events = advance(1);
    expect(events).toContainEqual(
      expect.objectContaining({ type: "player_hit", hp: dead ? 0 : 1 }),
    );
    expect(events.some((x) => x.type === "gpt_phase_changed")).toBe(false);
    expect(s.stats.killedBy).toBe(dead ? "gpt_boss" : null);
    if (!dead) {
      expect(s.obstacles).toEqual([]);
      expect(
        events.filter((x) => x.type === "obstacle_broken").map((v) => v.reason),
      ).toEqual(Array(2).fill(kill ? "boss_dead" : "wave_sweep"));
      advance(54);
    }
    expect(g.getUiSnapshot().result).toMatchObject({
      outcome: dead ? "gameover" : "victory",
      clearReason: dead ? null : kill ? "bosses_dead" : "timeout",
      gptKills: kill ? 1 : 0,
      wallsDestroyed: 0,
      goldCollected: kill ? 120 : 0,
      shardBreakdown: { gpt: kill ? 60 : 0, victory: dead ? 0 : 60 },
    });
  },
);
test("八波真引擎打完七次商店，Grok 和双子击杀不提前结束", () => {
  const c = structuredClone(gameContent);
  c.hero.baseStats.maxHp = 100000;
  c.hero.baseStats.damagePct = 100000;
  c.hero.startingWeapons = [{ weaponId: "think_ray", tier: 4 }];
  c.rules.maxAliveEnemies = 0;
  const g = createEngine(c);
  g.dispatch({
    type: "start_run",
    config: {
      seed: 3,
      lastWave: 8,
      levelUpEnabled: false,
      shopAfterLastWave: false,
    },
  });
  const s = g.getState(),
    shops: number[] = [];
  expect(c.waves.map((w) => w.durationSec)).toEqual([
    25, 30, 35, 40, 40, 45, 45, 55,
  ]);
  for (let i = 0; i < 20000 && s.phase !== "victory"; i++) {
    if (s.phase === "shop") {
      shops.push(s.wave.wave);
      expect(s.wave.clearReason).toBe("timeout");
      g.dispatch({ type: "leave_shop" });
    } else g.step(idle);
  }
  expect(shops).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(g.getUiSnapshot().result).toMatchObject({
    waveReached: 8,
    clearReason: "bosses_dead",
    shardBreakdown: { waves: 80, grok: 25, gemini: 50, gpt: 60, victory: 60 },
  });
});
test("墙脉冲按最老顺序，提前拆雷只计主动摧毁，另一路沿两侧各三发", () => {
  const { s, e, advance } = start();
  advance(252);
  s.projectiles = [];
  e.hp = 4400;
  e.action = "move";
  e.actionTicks = 1;
  const lines = s.obstacles!;
  expect(
    advance(1)
      .filter((t) => t.type === "obstacle_charge_started")
      .map((t) => t.id),
  ).toEqual(lines.map((w) => w.id));
  const w = lines[0]!;
  expect(w.detonateTicks).toBe(54);
  const x = (w.x1 + w.x2) / 2,
    y = (w.y1 + w.y2) / 2;
  s.projectiles.push({
    id: s.nextEntityId++,
    kind: "whale",
    x,
    y,
    prevX: x,
    prevY: y,
    radius: 5,
    vx: 0,
    vy: 0,
    faction: "player",
    sourceWeapon: "whale_gun",
    tier: 1,
    damage: 650,
    hitsLeft: 1,
    ticksLeft: 3,
    returning: false,
    hitIds: [],
    crit: false,
  });
  expect(advance(1)).toContainEqual(
    expect.objectContaining({ type: "obstacle_broken", reason: "destroyed" }),
  );
  advance(52);
  const final = advance(1);
  expect(
    final.filter(
      (t) => t.type === "obstacle_broken" && t.reason === "detonated",
    ),
  ).toHaveLength(1);
  expect(s.stats.wallsDestroyed).toBe(1);
  expect(
    s.projectiles.filter(
      (q) => q.damage === 14 && Math.abs(Math.hypot(q.vx, q.vy) - 195) < 1e-6,
    ),
  ).toHaveLength(6);
});
test("切二阶段召唤，间隔 840 帧，满员时不可超限，V 阵仍满足墙距", () => {
  const { s, c, e, advance } = start();
  c.rules.maxAliveEnemies = 3;
  s.wave.nextSpawnTicks = 5000;
  e.hp = 4400;
  expect(advance(1)).toContainEqual(
    expect.objectContaining({
      type: "boss_skill_triggered",
      skill: "gpt_summon",
      count: 2,
    }),
  );
  expect(s.spawnMarkers.map((m) => [m.enemyId, m.ticksLeft])).toEqual([
    ["ad_turret", 48],
    ["fat_slime", 48],
  ]);
  expect(e.summonCooldownTicks).toBe(840);
  e.summonCooldownTicks = 1;
  e.wallFormation = "intercept";
  e.actionTicks = 1;
  const events = advance(1);
  expect(
    events.some(
      (v) => v.type === "boss_skill_triggered" && v.skill === "gpt_summon",
    ),
  ).toBe(false);
  expect(e.wallFormation).toBe("v_clamp");
  expect(s.telegraphs).toHaveLength(3);
  for (const [i, t] of s.telegraphs.entries())
    for (const other of s.telegraphs.slice(i + 1))
      expect(spacing(t, other)).toBeGreaterThanOrEqual(95);
});
test("一阶段每两轮一次扫射，离框不启动，击杀立即撤销光束", () => {
  const { s, e, advance } = start();
  function rest(cycle: number) {
    Object.assign(e, {
      wallCycleCount: cycle,
      action: "rest",
      actionTicks: 1,
      bossSkill: "gpt_wall",
      dirX: 0,
      dirY: 0,
    });
    return advance(1).some(
      (v) => v.type === "boss_skill_warned" && v.skill === "gpt_audit_beam",
    );
  }
  expect(rest(1)).toBe(false);
  e.x = 60;
  expect(rest(2)).toBe(false);
  e.x = s.player.x + 250;
  expect(rest(2)).toBe(true);
  advance(57);
  expect(s.beams).toHaveLength(1);
  s.player.stats.damagePct = 100000;
  s.weapons[0] = { weaponId: "think_ray", tier: 4, cooldownTicks: 0 };
  advance(1);
  expect(s.beams).toEqual([]);
  expect(s.wave.clearReason).toBe("bosses_dead");
});

test("护卫红叉优先于墙脉冲，预警到期逐级恢复主动作，仅作用于所属 Boss", () => {
  const { s, c, e, g, advance } = start();
  advance(252);
  c.rules.maxAliveEnemies = 3;
  s.wave.nextSpawnTicks = 5000;
  Object.assign(e, { hp: 4400, action: "move", actionTicks: 1 });
  const skill = () => g.getUiSnapshot().hud.bosses[0]!.activeSkill;
  advance(1);
  expect(s.spawnMarkers).toHaveLength(2);
  expect(s.obstacles![0]!.detonateTicks).toBe(54);
  expect(e.bossSkill).toBe("gpt_wall");
  expect(skill()).toBe("gpt_summon");
  const other = {
    ...e,
    id: s.nextEntityId++,
    bossIndex: 1,
    bossSkill: "gpt_audit_beam" as const,
  };
  s.enemies.push(other);
  expect(snapshot({ s, c, events: [] }).hud.bosses[1]!.activeSkill).toBe(
    "gpt_audit_beam",
  );
  s.enemies.pop();
  advance(47);
  expect(skill()).toBe("gpt_summon");
  advance(1);
  expect(skill()).toBe("gpt_wall_pulse");
  advance(5);
  expect(skill()).toBe("gpt_wall_pulse");
  advance(1);
  expect(skill()).toBe("gpt_wall");
  advance(e.actionTicks);
  expect(skill()).toBe("gpt_audit_beam");
});

test("满员未生成护卫不提示，拆掉全部充能墙立即恢复主动作", () => {
  const { s, c, e, g, advance } = start();
  advance(252);
  Object.assign(e, { hp: 4400, action: "move", actionTicks: 1 });
  advance(1);
  expect(g.getUiSnapshot().hud.bosses[0]!.activeSkill).toBe("gpt_wall_pulse");
  const f = { s, c, events: [] };
  for (const wall of [...s.obstacles!]) removeWall(f, wall, "destroyed");
  expect(snapshot(f).hud.bosses[0]!.activeSkill).toBe("gpt_wall");
});

function guardScene(px: number, py: number, x: number, y: number) {
  const scene = start();
  const { s, c, e } = scene;
  c.rules.maxAliveEnemies = 3;
  s.wave.nextSpawnTicks = 5000;
  Object.assign(s.player, { x: px, y: py, invulnTicks: 120 });
  Object.assign(e, { hp: 4400, x, y });
  return scene;
}

test.each([
  [900, 570, 1300, 840],
  [52, 68, 52, 68],
  [2948, 68, 2948, 68],
  [52, 1852, 52, 1852],
  [2948, 1852, 2948, 1852],
  [900, 570, 1440, 890],
])(
  "玩家(%i,%i)、GPT(%i,%i) 护卫红叉在框内，48 帧后按预警生成",
  (px, py, x, y) => {
    const { s, c, advance } = guardScene(px, py, x, y);
    const warned = advance(1);
    const markers = structuredClone(s.spawnMarkers);
    expect(markers).toHaveLength(2);
    const box = spawnBox(s.player);
    for (const { id, enemyId, x, y, ticksLeft } of markers) {
      expect(warned).toContainEqual({
        type: "spawn_warned",
        markerId: id,
        enemyId,
        x,
        y,
      });
      expect(ticksLeft).toBe(48);
      expect(x).toBeGreaterThanOrEqual(box.minX);
      expect(x).toBeLessThanOrEqual(box.maxX);
      expect(y).toBeGreaterThanOrEqual(box.minY);
      expect(y).toBeLessThanOrEqual(box.maxY);
      expect(Math.hypot(x - px, y - py)).toBeGreaterThanOrEqual(180);
    }
    const [a, b] = markers;
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThanOrEqual(
      c.enemies.ad_turret.radius + c.enemies.fat_slime.radius,
    );
    if (x === 1300) {
      expect(a!.x).toBeCloseTo(1199.29, 2);
      expect(a!.y).toBe(890);
    }
    expect(
      advance(47).some(
        (v) => v.type === "enemy_spawned" || v.type === "spawn_relocated",
      ),
    ).toBe(false);
    const spawned = advance(1);
    for (const { enemyId, x, y } of markers)
      expect(spawned).toContainEqual(
        expect.objectContaining({ type: "enemy_spawned", enemyId, x, y }),
      );
  },
);

test("玩家压到护卫红叉时显式换点并重新预警整段", () => {
  const { s, advance } = guardScene(900, 570, 1300, 840);
  advance(48);
  const { id, x, y, enemyId } = s.spawnMarkers[0]!;
  Object.assign(s.player, { x, y });
  const events = advance(1);
  const next = s.spawnMarkers.find((m) => m.id === id)!;
  expect(next.ticksLeft).toBe(48);
  expect(events).toContainEqual({
    type: "spawn_relocated",
    markerId: id,
    x: next.x,
    y: next.y,
  });
  expect(Math.hypot(next.x - x, next.y - y)).toBeGreaterThanOrEqual(180);
  expect(
    advance(47).some(
      (v) => v.type === "enemy_spawned" && v.enemyId === enemyId,
    ),
  ).toBe(false);
  expect(advance(1)).toContainEqual(
    expect.objectContaining({
      type: "enemy_spawned",
      enemyId,
      x: next.x,
      y: next.y,
    }),
  );
});

test("护卫安全距离无解时不强放、不虚报召唤、不消耗实体编号", () => {
  const { s, c, advance } = guardScene(900, 570, 1300, 840);
  c.rules.spawnMinPlayerDist = 10000;
  const id = s.nextEntityId;
  const events = advance(1);
  expect(s.spawnMarkers).toEqual([]);
  expect(s.nextEntityId).toBe(id);
  expect(
    events.some(
      (v) =>
        v.type === "spawn_warned" ||
        (v.type === "boss_skill_triggered" && v.skill === "gpt_summon"),
    ),
  ).toBe(false);
});

test("两翼和旋转候选均过近时依次取最近合法角点，同距选左侧", () => {
  const { s, c, advance } = guardScene(900, 570, 900, 570);
  c.rules.spawnMinPlayerDist = 600;
  advance(1);
  expect(s.spawnMarkers.map(({ x, y }) => [x, y])).toEqual([
    [360, 250],
    [360, 890],
  ]);
});

test.each([57, 58])(
  "GPT 与 %i 个红叉共用60槽，护卫离场不补召，只在正常刷怪拍补位",
  (reserved) => {
    const { s, c, e, advance } = start();
    c.rules.maxAliveEnemies = 60;
    s.wave.nextSpawnTicks = 5000;
    for (let i = 0; i < reserved; i++)
      s.spawnMarkers.push({
        id: s.nextEntityId++,
        enemyId: "popup_bug",
        x: 52,
        y: 68 + i * 25,
        ticksLeft: 500,
        ticksTotal: 500,
      });
    e.hp = 4400;
    advance(1);
    const count = 59 - reserved;
    expect(s.spawnMarkers.filter((m) => m.summonerId === e.id)).toHaveLength(
      count,
    );
    expect(s.spawnMarkers.length + s.enemies.length).toBe(60);
    s.wave.nextSpawnTicks = 1;
    expect(advance(1).some((v) => v.type === "spawn_warned")).toBe(false);
    s.wave.nextSpawnTicks = 500;
    advance(47);
    const guards = s.enemies.filter((m) => m !== e);
    expect(guards.map((m) => m.enemyId)).toEqual(
      ["ad_turret", "fat_slime"].slice(0, count),
    );
    for (const guard of guards) Object.assign(guard, { x: 52, farTicks: 179 });
    const cooldown = e.summonCooldownTicks!;
    expect(
      advance(1).some(
        (v) =>
          v.type === "enemy_killed" ||
          v.type === "spawn_warned" ||
          v.type === "boss_skill_triggered",
      ),
    ).toBe(false);
    expect(s.enemies).toEqual([e]);
    expect(s.stats.kills).toBe(0);
    expect(s.pickups).toHaveLength(0);
    expect(s.combatDrops).toHaveLength(0);
    expect(s.spawnMarkers).toHaveLength(reserved);
    expect(e.summonCooldownTicks).toBe(cooldown - 1);
    s.wave.nextSpawnTicks = 1;
    advance(1);
    expect(s.spawnMarkers.length + s.enemies.length).toBe(60);
    expect(s.spawnMarkers.every((m) => m.summonerId === undefined)).toBe(true);
  },
);
