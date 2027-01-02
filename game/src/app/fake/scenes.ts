import type {
  BossId, EnemyId, GameEvent, GamePhase, ShopCardState, Tier, WaveClearReason, WeaponId, WeaponSlots,
} from "../../contract/types";
import type { Scene } from "../params";
import { addMarker, type Battle, STRESS, warnBoss, xpNeed } from "./battle";
import { ENEMIES, upgradeOption } from "./catalog";
import { spawnNodeWarning } from "./dataNode";
import { updateGptPhase } from "./gpt";
import { addEnemy, updateGrokEnrage } from "./enemies";
import { addPickup, body, farPoint, randomPoint } from "./geometry";
import { addCombatDrop } from "./pickups";
import { addShot } from "./projectiles";

type SlotSpec = [WeaponId, Tier];
const slots = (...list: SlotSpec[]) =>
  Array.from({ length: 6 }, (_, i) => {
    const entry = list[i];
    return entry ? { weaponId: entry[0], tier: entry[1], cooldownTicks: 5 * i } : null;
  }) as WeaponSlots;
const weapon = (weaponId: WeaponId, tier: Tier, sold = false): ShopCardState =>
  ({ kind: "weapon", weaponId, tier, sold });
const MOBS = ["popup_bug", "ad_turret", "fat_slime"] as const;
const RED: SlotSpec[] = [
  ["whale_gun", 4], ["think_ray", 4], ["boom_whale", 4], ["mini_turret", 4], ["mini_turret", 4], ["whale_gun", 4],
];

/** 把刚开好的一局改成指定场景。返回补齐的事件，使事件流与最终状态对得上。 */
export function setupScene(battle: Battle, scene: Scene): GameEvent[] {
  const { state } = battle;
  const twinWave = state.config?.lastWave === 8 ? 6 : 5;
  const events: GameEvent[] = [];
  /** 相对玩家的位置 */
  const near = (dx: number, dy: number) => ({ x: state.player.x + dx, y: state.player.y + dy });
  const goTo = (phases: GamePhase[], reason: WaveClearReason = "timeout") => {
    for (const to of phases) {
      if (to === "wave_sweep") {
        state.wave.clearReason = reason;
        events.push({ type: "wave_cleared", wave: state.wave.wave, reason });
      }
      events.push({ type: "phase_changed", from: state.phase, to });
      state.phase = to;
    }
  };
  const crowd = (mobs: readonly EnemyId[], count: number, pickups = 0) => {
    for (let i = 0; i < count; i++) addEnemy(battle, mobs[i % mobs.length]!, farPoint(battle, 220));
    for (let i = 0; i < pickups; i++) {
      addPickup(battle, farPoint(battle, 130), i % 2 ? "xp" : "gold", i % 2 ? 2 : 3);
    }
  };
  /** 不会死、也不会结束的战斗 */
  const endless = (wave: number, weapons: SlotSpec[], mobs: readonly EnemyId[] | null = null) => {
    battle.mode = "battle";
    battle.mobs = mobs;
    state.wave.wave = wave;
    state.weapons = slots(...weapons);
    state.gold = 37;
  };
  const bossFight = (boss: BossId, wave: number) => {
    endless(wave, [
      ["whale_gun", 3], ["think_ray", 2], ["boom_whale", 2], ["mini_turret", 2], ["whale_gun", 2],
    ], ["popup_bug"]);
    battle.maxMobs = 6;
    battle.bossLoop = boss;
    events.push(...warnBoss(battle, boss));
  };
  const progress = (wave: number, gold = 94) => {
    state.wave.wave = wave;
    state.wave.ticksLeft = 0;
    state.gold = gold;
    state.level = 2 + wave;
    state.xp = 11;
    state.xpNeed = xpNeed(state.level);
    state.stats = {
      ...state.stats, ticksPlayed: 1800 * wave, kills: 26 * wave, goldCollected: 94 * wave,
      damageTaken: 24, dashCount: 4 * wave,
      killsByEnemy: { ...state.stats.killsByEnemy, popup_bug: 26 * wave },
      spawnedByEnemy: { ...state.stats.spawnedByEnemy, popup_bug: 31 * wave },
      damageByWeapon: { whale_gun: 648 * wave, think_ray: 300 * wave, boom_whale: 200, mini_turret: 0 },
    };
  };
  const shop = (
    wave: number, gold: number, weapons: SlotSpec[], cards: [ShopCardState, ShopCardState, ShopCardState],
  ) => {
    progress(wave, gold);
    state.weapons = slots(...weapons);
    goTo(["wave_sweep", "shop"]);
    state.shop = { cards, rerollCount: 0 };
  };
  const die = (wave: number, killer: EnemyId) => {
    progress(wave);
    state.wave.ticksLeft = 420;
    state.player.hp = 0;
    state.stats.killedBy = killer;
    const { x, y } = state.player;
    const damage = killer === "gemini_twin" ? 12 : ENEMIES[killer].contact;
    events.push({ type: "player_hit", damage, hp: 0, x, y }, { type: "player_died", x, y });
    goTo(["gameover"]);
  };

  switch (scene) {
    case "volley-blue":
    case "volley-six":
    case "volley-orange":
    case "volley-booms":
    case "volley-rays":
    case "volley-towers":
    case "volley-mixed":
    case "volley-boss":
    case "volley-guns-4":
    case "volley-rays-4":
    case "volley-booms-4":
    case "volley-towers-4": {
      const id = scene.includes("rays") ? "think_ray" : scene.includes("booms") ? "boom_whale"
        : scene.includes("towers") ? "mini_turret" : "whale_gun";
      const loadout: SlotSpec[] = scene === "volley-mixed" || scene === "volley-boss"
        ? [["whale_gun", 2], ["whale_gun", 4], ["boom_whale", 3], ["think_ray", 2], ["think_ray", 4], ["mini_turret", 3]]
        : scene.endsWith("-4") ? [[id, 1], [id, 2], [id, 3], [id, 4]]
        : Array.from({ length: 6 }, (_, i) => [id, scene === "volley-orange" ? 4 : scene === "volley-blue" && i === 0 ? 2 : 1]);
      endless(4, loadout, ["ad_turret"]);
      if (scene === "volley-blue") {
        Object.assign(state.player.stats, { damagePct: 56, attackSpeedPct: 40, critChance: 16 });
      }
      if (scene === "volley-boss") {
        battle.maxMobs = 0;
        battle.bossLoop = "grok_elite";
        state.wave.bossesExpected = 1;
        addEnemy(battle, battle.bossLoop, near(220, 0));
      } else {
        battle.maxMobs = 12;
        battle.hpMul = 10;
        for (let i = 0; i < 12; i++) {
          const a = 2 * Math.PI * i / 12;
          const e = addEnemy(battle, "ad_turret", near(240 * Math.cos(a), 200 * Math.sin(a)));
          e.hp = e.maxHp += i;
        }
      }
      break;
    }
    case "battle":
      endless(1, [["whale_gun", 1], ["whale_gun", 2], ["whale_gun", 3], ["whale_gun", 4]]);
      battle.hpMul = 10;
      state.xp = 6;
      crowd(["popup_bug"], 10, 14);
      for (let i = 0; i < 4; i++) events.push(addMarker(battle, "popup_bug", 20 + i * 9));
      battle.demoOrbId = addShot(battle, "enemy_orb", state.player, 0).id;
      break;
    case "mobs":
      endless(3, [["whale_gun", 1], ["whale_gun", 2]], MOBS);
      crowd(MOBS, 12);
      break;
    case "weapons":
      // 白、蓝、紫都在，三把新武器各有两种品阶
      endless(3, [
        ["think_ray", 1], ["think_ray", 3], ["boom_whale", 1], ["boom_whale", 3], ["mini_turret", 1], ["mini_turret", 2],
      ], MOBS);
      battle.hpMul = 8;
      crowd(MOBS, 12);
      break;
    case "weapons-red":
      endless(5, RED, MOBS);
      battle.hpMul = 16;
      crowd(MOBS, 24);
      break;
    case "bullets":
      // 敌弹常驻三十颗以上，自己也在猛开火，检查红弹是否仍然最清楚
      endless(twinWave, RED, ["ad_turret"]);
      battle.hpMul = 60;
      state.player.stats.attackSpeedPct = 150;
      battle.maxMobs = 28;
      crowd(["ad_turret"], 28);
      for (const e of state.enemies) e.shotCooldownTicks = 1 + Math.floor(battle.random() * 156);
      battle.bossLoop = "gemini_twin";
      events.push(...warnBoss(battle, "gemini_twin"));
      break;
    case "big-map": {
      endless(6, []);
      battle.nodeLoop = true;
      battle.dropLoop = true;
      battle.maxMobs = 6;
      state.wave.bossesExpected = 2;
      for (const dx of [-950, 950]) {
        const twin = addEnemy(battle, "gemini_twin", near(dx, -350));
        events.push({ type: "enemy_spawned", id: twin.id, enemyId: twin.enemyId, x: twin.x, y: twin.y });
      }
      spawnNodeWarning(battle, events);
      addCombatDrop(state, near(-320, 180), "drop_heal", events);
      addCombatDrop(state, near(380, 240), "drop_shield", events);
      addCombatDrop(state, near(0, -250), "drop_bomb", events);
      break;
    }
    case "pickup-emp":
      // 专注预览拾取 A+D：附近摆满普通豆快速触发 EMP，同时放齐三种限时战斗道具并循环刷新
      endless(3, [["whale_gun", 2], ["think_ray", 1], ["boom_whale", 1]], ["popup_bug", "ad_turret"]);
      battle.maxMobs = 10;
      battle.dropLoop = true;
      state.player.hp = 55;
      crowd(["popup_bug", "ad_turret"], 8);
      for (let i = 0; i < 18; i++) {
        const angle = (Math.PI * 2 * i) / 18;
        addPickup(battle, near(Math.cos(angle) * 145, Math.sin(angle) * 145), i % 2 ? "xp" : "gold", i % 2 ? 2 : 3);
      }
      addCombatDrop(state, near(170, -70), "drop_heal", events);
      addCombatDrop(state, near(170, 70), "drop_shield", events);
      addCombatDrop(state, near(-170, 0), "drop_bomb", events);
      break;
    case "gpt":
    case "gpt-rage": {
      if (state.config) state.config.lastWave = 8;
      endless(8, [["whale_gun", 3], ["mini_turret", 2], ["boom_whale", 3], ["think_ray", 2]]);
      battle.maxMobs = 0;
      battle.bossLoop = "gpt_boss";
      state.wave.bossesExpected = 1;
      const boss = addEnemy(battle, "gpt_boss", near(340, 0));
      if (scene === "gpt-rage") boss.hp = boss.maxHp / 2;
      events.push({ type: "enemy_spawned", id: boss.id, enemyId: boss.enemyId, x: boss.x, y: boss.y });
      updateGptPhase(battle, boss, events);
      break;
    }
    case "grok":
      bossFight("grok_elite", 4);
      break;
    case "grok-rage": {
      endless(4, [["whale_gun", 3], ["think_ray", 2], ["boom_whale", 2], ["mini_turret", 2]], ["popup_bug"]);
      battle.maxMobs = 4;
      battle.bossLoop = "grok_elite";
      state.wave.bossesExpected = 1;
      const boss = addEnemy(battle, "grok_elite", near(260, 0));
      boss.hp = Math.floor(boss.maxHp * 0.55);
      events.push({ type: "enemy_spawned", id: boss.id, enemyId: boss.enemyId, x: boss.x, y: boss.y });
      updateGrokEnrage(boss, events);
      break;
    }
    case "gemini":
    case "gemini-cycle":
      bossFight("gemini_twin", twinWave);
      break;
    case "koth":
      // 专注预览数据节点占点：进场立刻在附近 1.5s 预告，初始血量 50/80 方便验证占满回血与 6s 超频
      endless(2, [["whale_gun", 2], ["boom_whale", 1], ["think_ray", 1]], ["popup_bug", "ad_turret"]);
      battle.maxMobs = 10;
      battle.nodeLoop = true;
      state.player.hp = 50;
      crowd(["popup_bug", "ad_turret"], 6);
      spawnNodeWarning(battle, events, { x: state.player.x + 280, y: state.player.y });
      break;
    case "boss-away":
      // 双子每 8 秒被放到地图另一头，自己加速追回来。站到地图边上，它们会更久在屏幕外
      endless(twinWave, [["whale_gun", 1]]);
      battle.maxMobs = 0;
      state.wave.bossesExpected = 2;
      for (let i = 0; i < 2; i++) {
        const twin = addEnemy(battle, "gemini_twin", near(400, 0));
        twin.hp = twin.maxHp = 1e6;
      }
      battle.bossAwayTicks = 1;
      state.player.x = state.player.prevX = 1400;
      break;
    case "stress": {
      battle.mode = "stress";
      state.wave.wave = twinWave;
      state.weapons = slots(...RED);
      crowd(MOBS, STRESS.mobs, STRESS.pickups);
      state.wave.bossesExpected = STRESS.bosses;
      for (let i = 0; i < STRESS.bosses; i++) addEnemy(battle, "gemini_twin", farPoint(battle, 300));
      for (let i = 0; i < STRESS.turrets; i++) {
        state.turrets.push({
          ...body(state, randomPoint(battle), 14), slot: 3, tier: (i % 4 + 1) as Tier, ticksLeft: 720,
          cooldownTicks: 0, aimX: 1, aimY: 0,
        });
      }
      const kinds = ["whale", "enemy_orb", "boomerang", "enemy_star", "turret_shot"] as const;
      for (let i = 0; i < STRESS.projectiles; i++) {
        addShot(battle, kinds[i % 5]!, randomPoint(battle), battle.random() * Math.PI * 2, (i % 4 + 1) as Tier);
      }
      break;
    }
    case "sweep":
      // 留 5 秒战斗：声音要先点一下页面才能解锁。Grok 活到最后，用来看波末淡出。
      state.wave.wave = 4;
      state.weapons = slots(["whale_gun", 2], ["boom_whale", 1]);
      state.wave.ticksLeft = 300;
      battle.hpMul = 10;
      state.wave.bossesExpected = 1;
      addEnemy(battle, "grok_elite", near(-440, -220));
      crowd(MOBS, 12, 60);
      break;
    case "levelup":
      progress(3);
      state.pendingLevelUps = 3;
      goTo(["wave_sweep", "levelup"]);
      state.upgradeOptions = [
        upgradeOption("maxHp", 1), upgradeOption("attackSpeedPct", 2), upgradeOption("pickupRadius", 3),
      ];
      break;
    case "shop":
      shop(2, 94, [["whale_gun", 1], ["whale_gun", 1], ["boom_whale", 2]], [
        weapon("whale_gun", 1), weapon("mini_turret", 2), { kind: "item", itemId: "token_hp", sold: false },
      ]);
      break;
    case "shop-blue":
      shop(4, 240, Array.from({ length: 6 }, (_, i) => ["whale_gun", i ? 1 : 2]), [
        weapon("whale_gun", 1), weapon("think_ray", 3), weapon("mini_turret", 3),
      ]);
      Object.assign(state.player.stats, { damagePct: 56, attackSpeedPct: 40, critChance: 16 });
      break;
    case "shop-full":
      // 三张卡依次是：满槽买不了、满槽直购升阶、可以买
      shop(4, 400, [
        ["whale_gun", 1], ["whale_gun", 1], ["think_ray", 4], ["boom_whale", 2], ["mini_turret", 1],
        ["boom_whale", 3],
      ], [
        weapon("think_ray", 4), weapon("mini_turret", 1), { kind: "item", itemId: "big_magnet", sold: false },
      ]);
      break;
    case "shop-poor":
      shop(1, 5, [["whale_gun", 1]], [
        weapon("whale_gun", 1, true), weapon("boom_whale", 2), { kind: "item", itemId: "light_shoes", sold: false },
      ]);
      break;
    case "victory":
    case "victory-timeout":
      const eight = state.config?.lastWave === 8;
      progress(eight ? 8 : 5);
      if (eight) {
        state.stats.killsByEnemy.grok_elite = state.stats.spawnedByEnemy.grok_elite = 1;
        state.stats.killsByEnemy.gemini_twin = state.stats.spawnedByEnemy.gemini_twin = 2;
        state.stats.spawnedByEnemy.gpt_boss = 1;
        state.stats.killsByEnemy.gpt_boss = Number(scene === "victory");
        state.stats.killsByEnemy.popup_bug -= 3 + state.stats.killsByEnemy.gpt_boss;
      }
      if (!eight && scene === "victory") {
        state.stats.killsByEnemy.gemini_twin = 2;
        state.stats.spawnedByEnemy.gemini_twin = 2;
        state.stats.killsByEnemy.popup_bug -= 2;
      }
      goTo(["wave_sweep", "victory"], scene === "victory" ? "bosses_dead" : "timeout");
      break;
    case "gameover":
      crowd(MOBS, 9, 12);
      die(3, "popup_bug");
      break;
    case "gameover-boss":
      state.wave.bossesExpected = 2;
      addEnemy(battle, "gemini_twin", near(-270, -130));
      addEnemy(battle, "gemini_twin", near(280, 140));
      crowd(MOBS, 6, 8);
      for (let i = 0; i < 5; i++) addShot(battle, "enemy_star", near(-100, -50), 0.4 + (i - 2) * Math.PI / 12);
      die(twinWave, "gemini_twin");
      break;
  }
  return events;
}
