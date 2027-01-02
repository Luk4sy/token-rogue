import { minimap } from "./arena";
import { isBoss } from "./boss";
import {
  TICKS_PER_SECOND as Hz,
  type CardIndex,
  type CardView,
  type GameContent,
  type EnemyState,
  type BossSkillId,
  type ShopCardState,
  type SlotIndex,
  type StatLineView,
  type UiSnapshot,
  type WeaponId,
} from "../contract/types";
import {
  empChargeEfficiencyPct,
  pickupRadius,
  combatStats,
  speed,
  ticks,
  type Frame,
} from "./state";
import { destination, partners, price, reject, reroll, sell } from "./shop";

function line(label: string, value: string | number) {
  return { label, value: String(value) };
}
function forms(c: GameContent, weaponId: WeaponId, tier: number) {
  const w = c.weapons[weaponId];
  function view(i: number) {
    const base = w.tiers[i];
    const pattern = base?.pattern;
    if (!base || !pattern) return;
    const batch = base.damage + "×" + pattern.lanes.length;
    const interval = base.cooldownSec + "s";
    let description: string;
    switch (w.id) {
      case "whale_gun":
        description =
          batch +
          " · " +
          interval +
          "/轮 · 每粒至多命中" +
          w.tiers[i]!.maxHits +
          "次";
        break;
      case "boom_whale":
        description =
          "每程" +
          batch +
          " · " +
          interval +
          "/轮 · 每鱼每程同敌一次，不限穿透";
        break;
      case "mini_turret":
        description =
          batch +
          " · 部署" +
          interval +
          " · 射击" +
          w.tiers[i]!.turretFireCooldownSec +
          "s · 每粒命中一次";
        break;
      case "think_ray": {
        const b = pattern.branch,
          explosion = w.tiers[i]!.explosion;
        const detail = b
          ? "分叉 " +
            b.count +
            "×" +
            Math.round(b.damageRatio * 100) +
            "%（半径" +
            b.radius +
            "）"
          : explosion
            ? "范围爆破 " +
              Math.round(explosion.damageRatio * 100) +
              "%（半径" +
              explosion.radius +
              "）"
            : "单体";
        description =
          "主束" + base.damage + " · " + interval + "/轮 · " + detail;
      }
    }
    return { ...pattern.form, description };
  }
  const form = view(tier - 1),
    nextForm = view(tier);
  return { ...(form && { form }), ...(nextForm && { nextForm }) };
}

export function lines(c: GameContent, card: ShopCardState): StatLineView[] {
  if (card.kind === "item") {
    const e = c.items[card.itemId].effect;
    switch (card.itemId) {
      case "token_hp":
        return [line("最大血量", "+" + e.maxHp)];
      case "compute_dmg":
        return [line("伤害", "+" + e.damagePct + "%")];
      case "infer_spd":
        return [line("攻速", "+" + e.attackSpeedPct + "%")];
      case "crit_hit":
        return [line("暴击率", "+" + e.critChance + "%")];
      case "light_shoes":
        return [line("移速", "+" + e.moveSpeedPct + "%")];
      case "big_magnet":
        return [
          line("吸豆范围", "+" + e.pickupRadius),
          line("金币掉落", "+" + e.goldDropPct + "%"),
          ...(c.items.big_magnet.empChargeEfficiencyPct
            ? [
                line(
                  "充能效率",
                  "+" + c.items.big_magnet.empChargeEfficiencyPct + "%",
                ),
              ]
            : []),
        ];
    }
  }
  const i = card.tier - 1,
    w = c.weapons[card.weaponId],
    base = w.tiers[i]!;
  const count = base.pattern?.lanes.length ?? 1;
  const damage = line(
      "伤害",
      count > 1 ? base.damage + " × " + count : base.damage,
    ),
    cd = line("冷却", base.cooldownSec + "s");
  switch (w.id) {
    case "whale_gun":
      return [damage, cd, line("最多命中", w.tiers[i]!.maxHits + " 个")];
    case "think_ray": {
      const { bonusCritChance, explosion } = w.tiers[i]!;
      const result = [
        damage,
        cd,
        line("额外暴击", "+" + bonusCritChance + "%"),
      ];
      const branch = base.pattern?.branch;
      if (branch)
        result.push(
          line(
            "分叉",
            branch.count + " × " + Math.round(branch.damageRatio * 100) + "%",
          ),
        );
      if (explosion)
        result.push(
          line(
            "爆破",
            Math.round(explosion.damageRatio * 100) +
              "%，半径 " +
              explosion.radius,
          ),
        );
      return result;
    }
    case "boom_whale":
      return [
        line("每程伤害", base.damage + " × " + count),
        cd,
        line("命中", "不限"),
      ];
    case "mini_turret": {
      const t = w.tiers[i]!;
      return [
        damage,
        line("射击间隔", t.turretFireCooldownSec + "s"),
        line("放置间隔", cd.value),
        line("存在", t.turretLifeSec + "s"),
      ];
    }
  }
}

// 只从终局状态派生收益，存档入账与 runId 去重由 app 负责。
function shardReward({ s, c }: Frame) {
  const rules = c.shardRules;
  if (!rules) return {};
  const { kills, nodesCaptured, killsByEnemy } = s.stats;
  const base = {
    waves: s.wave.wave * rules.perWave,
    kills: Math.floor(kills / rules.killsPerShard),
    nodes: (nodesCaptured ?? 0) * rules.perNode,
    grok: killsByEnemy.grok_elite * rules.perGrok,
    gemini: killsByEnemy.gemini_twin * rules.perGemini,
    gpt: (killsByEnemy.gpt_boss ?? 0) * rules.perGpt,
    victory: s.phase === "victory" ? rules.victory : 0,
  };
  const subtotal = Object.values(base).reduce((sum, value) => sum + value, 0);
  const shardsEarned = Math.round(
    (subtotal * (100 + (s.config?.metaShardBonusPct ?? 0))) / 100,
  );
  return {
    shardsEarned,
    shardBreakdown: { ...base, bonus: shardsEarned - subtotal },
  };
}

export function snapshot(f: Frame): UiSnapshot {
  const { c, s } = f,
    p = s.player,
    a = combatStats(s, c),
    n = s.dataNode,
    r = s.stats;
  // 只覆盖 HUD 提示，保留主动作供墙体和扫射状态机继续执行。
  function activeSkill(e: EnemyState): BossSkillId | null {
    if (e.enemyId === "gpt_boss") {
      if (
        s.spawnMarkers.some(
          (m) => "summonerId" in m && m.summonerId === e.id && m.ticksLeft > 0,
        )
      )
        return "gpt_summon";
      if (
        s.obstacles?.some(
          (w) => w.ownerId === e.id && (w.detonateTicks ?? 0) > 0,
        )
      )
        return "gpt_wall_pulse";
    }
    return e.bossSkill ?? null;
  }
  function cardView(index: CardIndex): CardView {
    const card = s.shop!.cards[index];
    const { id, name, icon, description } =
      card.kind === "weapon" ? c.weapons[card.weaponId] : c.items[card.itemId];
    return {
      index,
      kind: card.kind,
      id,
      name,
      icon,
      description,
      tier: card.kind === "weapon" ? card.tier : null,
      ...(card.kind === "weapon" && forms(c, card.weaponId, card.tier)),
      statLines: lines(c, card),
      price: price(c, card),
      sold: card.sold,
      buyBlock: reject(f, { type: "buy_card", index }),
      mergeIntoSlot:
        !card.sold && !s.weapons.includes(null) ? destination(s, card) : null,
    };
  }
  const damage = r.damageByWeapon;
  const best = (Object.keys(damage) as WeaponId[]).sort(
    (x, y) => damage[y] - damage[x],
  )[0]!;
  return {
    runId: s.runId,
    phase: s.phase,
    hud: {
      ...(c.arenaMap && { minimap: minimap(s, c.arenaMap) }),
      dataNode: n
        ? {
            id: n.id,
            state: n.state,
            progress: n.progress,
            playerInside: n.playerInside,
            decaying: n.decaying,
            secondsLeft: Math.ceil(n.ttlTicks / Hz),
          }
        : null,
      nodesCaptured: r.nodesCaptured ?? 0,
      overclockSecondsLeft: Math.ceil(((p.overclockTicks ?? 0) * 10) / Hz) / 10,
      overclockDurationSec: (p.overclockTotal ?? 0) / Hz,
      hp: p.hp,
      maxHp: a.maxHp,
      level: s.level,
      xp: s.xp,
      xpNeed: s.xpNeed,
      gold: s.gold,
      wave: s.wave.wave,
      lastWave: s.config?.lastWave ?? c.waves.length,
      secondsLeft: Math.ceil(s.wave.ticksLeft / Hz),
      dashCooldownRatio:
        p.dashCooldownTicks / Math.max(1, ticks(c.rules.dash.cooldownSec)),
      ...(c.rules.emp && p.empMax
        ? {
            emp: {
              charge: p.empCharge ?? 0,
              max: p.empMax,
              ratio: (p.empCharge ?? 0) / p.empMax,
              cooldownSecondsLeft:
                Math.ceil(((p.empCooldownTicks ?? 0) * 10) / Hz) / 10,
              cooldownDurationSec: c.rules.emp.cooldownSec,
              waveTriggers: p.empWaveTriggers ?? 0,
              waveCap: c.rules.emp.waveCap,
              capped: (p.empWaveTriggers ?? 0) >= c.rules.emp.waveCap,
              radius: p.empRadius ?? c.rules.emp.baseRadius,
            },
          }
        : {}),
      combatDropCount: s.combatDrops?.length ?? 0,
      shieldSecondsLeft: Math.ceil(((p.shieldTicks ?? 0) * 10) / Hz) / 10,
      shieldDurationSec: (p.shieldTotal ?? 0) / Hz,
      obstacleCount: s.obstacles?.length ?? 0,
      bosses: s.enemies
        .flatMap((e) =>
          isBoss(e.enemyId)
            ? [
                {
                  id: e.id,
                  enemyId: e.enemyId,
                  index: e.bossIndex,
                  activeSkill: activeSkill(e),
                  grokEnraged: e.grokEnraged ?? false,
                  ...(e.gptPhase ? { gptPhase: e.gptPhase } : {}),
                  bossPhase: e.bossPhase ?? "normal",
                  bossPhaseSecondsLeft:
                    Math.ceil(((e.bossPhaseTicks ?? 0) * 10) / Hz) / 10,
                  invulnerable: e.invulnerable ?? false,
                  damageTakenMul: e.damageTakenMul ?? 1,
                  name: c.enemies[e.enemyId].name,
                  hp: e.hp,
                  maxHp: e.maxHp,
                },
              ]
            : [],
        )
        .sort((a, b) => a.index - b.index),
    },
    stats: {
      maxHp: a.maxHp,
      damagePct: a.damagePct,
      attackSpeedPct: a.attackSpeedPct,
      critChance: Math.min(c.rules.critChanceCap, a.critChance),
      moveSpeed: Math.round(speed(c, a)),
      pickupRadius: pickupRadius(s, c),
      ...(c.rules.emp && {
        empChargeEfficiencyPct: empChargeEfficiencyPct(s, c),
      }),
    },
    slots: s.weapons.map((w, i) => {
      if (!w) return null;
      const slot = i as SlotIndex,
        { name, icon } = c.weapons[w.weaponId];
      return {
        slot,
        weaponId: w.weaponId,
        tier: w.tier,
        name,
        icon,
        ...forms(c, w.weaponId, w.tier),
        sellPrice: sell(c, w),
        sellBlock: reject(f, { type: "sell_weapon", slot }),
        mergeWith: partners(s, i),
      };
    }),
    shop: s.shop
      ? {
          cards: [cardView(0), cardView(1), cardView(2)],
          rerollPrice: reroll(f),
          rerollBlock: reject(f, { type: "reroll_shop" }),
          canMergeAll: !reject(f, { type: "merge_all" }),
          isFinalShop: s.wave.wave === s.config?.lastWave,
        }
      : null,
    upgrade: s.upgradeOptions
      ? {
          remaining: s.pendingLevelUps,
          options: s.upgradeOptions.map((o, i) => {
            const { name, icon } = c.upgrades.find((u) => u.stat === o.stat)!;
            const unit =
              o.stat === "maxHp" || o.stat === "pickupRadius" ? "" : "%";
            return {
              ...o,
              index: i as CardIndex,
              name,
              icon,
              valueText: "+" + o.value + unit,
            };
          }),
        }
      : null,
    result:
      s.phase === "victory" || s.phase === "gameover"
        ? {
            ...shardReward(f),
            outcome: s.phase,
            waveReached: s.wave.wave,
            secondsPlayed: Math.floor(r.ticksPlayed / Hz),
            kills: r.kills,
            gptKills: r.killsByEnemy.gpt_boss ?? 0,
            wallsDestroyed: r.wallsDestroyed ?? 0,
            goldCollected: r.goldCollected,
            level: s.level,
            dashCount: r.dashCount,
            killedBy: r.killedBy
              ? { enemyId: r.killedBy, name: c.enemies[r.killedBy].name }
              : null,
            clearReason: s.phase === "victory" ? s.wave.clearReason : null,
            topWeapon: damage[best]
              ? {
                  weaponId: best,
                  name: c.weapons[best].name,
                  damage: damage[best],
                }
              : null,
          }
        : null,
  };
}
