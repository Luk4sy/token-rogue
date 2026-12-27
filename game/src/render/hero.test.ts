import { beforeAll, describe, expect, it } from "vitest";
import { type Container, DOMAdapter, MeshPlane, Texture } from "pixi.js";
import type { GameEvent, GameState, RenderFrame } from "../contract/types";
import { Danger } from "./danger";
import { mirrorStep, sampleStep } from "./gait";
import { HeroMotion } from "./heroMotion";
import { HeroRig } from "./heroRig";
import { hurtFlash } from "./hurtFlash";
import { Reactions } from "./reactions";
import { Running } from "./running";
import { Spring } from "./spring";

type Script = (tick: number) => { vx?: number; vy?: number; dash?: boolean; phase?: string; events?: GameEvent[] };
const fire = (dx: number) =>
  ({ type: "weapon_fired", weaponId: "whale_gun", slot: 0, tier: 1, x: 0, y: 0, targetX: dx, targetY: 0 }) as GameEvent;
const level = { type: "level_gained", level: 2 } as unknown as GameEvent;
const merged = { type: "weapon_merged" } as unknown as GameEvent;
const hurt = { type: "player_hit", damage: 1, hp: 9, x: 0, y: 0 } as unknown as GameEvent;

function stage(script: Script) {
  const player = {
    x: 0, y: 0, prevX: 0, prevY: 0, facingX: -1, facingY: 0, moving: false, radius: 12,
    dashTicks: 0, dashDirX: -1, dashDirY: 0, knockbackDirX: 1, knockbackDirY: 0,
  };
  const state = {
    runId: 1, phase: "playing", player, wave: { wave: 1 }, config: { lastWave: 5 },
    projectiles: [], enemies: [], telegraphs: [],
  };
  let tick = 0;
  const step = () => {
    const s = script(tick++);
    const vx = s.vx ?? 0,
      vy = s.vy ?? 0,
      v = Math.hypot(vx, vy);
    state.phase = s.phase ?? "playing";
    player.moving = v > 0;
    player.dashTicks = s.dash ? 3 : 0;
    if (v) {
      player.facingX = vx / v;
      player.facingY = vy / v;
    }
    player.prevX = player.x;
    player.prevY = player.y;
    player.x += vx / 60;
    player.y += vy / 60;
    return s.events ?? [];
  };
  return { state: state as unknown as GameState, player, step };
}

/** 引擎固定 60 步，画面按 hz 刷新并在两步之间插值，和正式驱动一致。 */
function play(script: Script, hz: number, seconds: number, each: (m: HeroMotion, x: number, ms: number) => void) {
  const { state, player, step } = stage(script);
  const m = new HeroMotion();
  let done = 0;
  for (let i = 0; i <= seconds * hz; i++) {
    const at = (i * 60) / hz;
    const events: GameEvent[] = [];
    while (done < Math.floor(at + 1e-6)) {
      events.push(...step());
      done++;
    }
    const alpha = Math.max(0, at - done);
    const x = player.prevX + (player.x - player.prevX) * alpha,
      y = player.prevY + (player.y - player.prevY) * alpha;
    m.update({ state, events, alpha, deltaMs: i ? 1000 / hz : 0 } as RenderFrame, x, y);
    each(m, x, (i * 1000) / hz);
  }
  return m;
}
const skeleton = () => {
  const t = Texture.WHITE;
  return new Running({ stand: t, support: t, bent: t, leg_l: t, arm_l: t, arm_l_fist: t });
};
const ease = (m: HeroMotion) => m.run * m.run * (3 - 2 * m.run);

describe("步态", () => {
  it("一圈首尾相接，相邻相位没有跳变", () => {
    for (const key of ["x", "y", "foot", "hip", "swing", "bend"] as const)
      for (let i = 0; i < 1000; i++) {
        const d = Math.abs(sampleStep((i + 1) / 1000)[key] - sampleStep(i / 1000)[key]);
        expect(d, `${key} ${i}`).toBeLessThan(0.35);
      }
  });
  it("翻身后踩地的脚落在镜像前的同一处", () => {
    for (let t = 0.03; t < 0.31; t += 0.04) expect(sampleStep(mirrorStep(t)).x).toBeCloseTo(-sampleStep(t).x, 5);
  });
});

describe("弹簧", () => {
  it("同样时长拆成几步都一样", () => {
    const run = (n: number) => {
      const s = new Spring(20, 0.4);
      s.kick(1);
      for (let i = 0; i < n; i++) s.follow(0.5, 120 / n);
      return s.value;
    };
    expect(run(24)).toBeCloseTo(run(1), 8);
  });
});

describe("动作", () => {
  it("60、120、180Hz 走同样距离，相位和姿势一致", () => {
    const script: Script = (t) => ({ vx: t < 5 ? 0 : t < 50 ? -220 : 250 });
    const ends = [60, 120, 180].map((hz) => play(script, hz, 1.5, () => {}));
    for (const m of ends.slice(1)) {
      expect(Math.abs(m.stride - ends[0]!.stride)).toBeLessThan(0.03);
      expect(Math.abs(m.lean.value - ends[0]!.lean.value)).toBeLessThan(0.03);
      expect(m.flip).toBe(ends[0]!.flip);
    }
  });

  it.each([60, 120, 180])("%iHz 跑动时每次刷新都是新姿势", (hz) => {
    const r = skeleton();
    let last = "";
    let same = 0;
    play((t) => ({ vx: t < 3 ? 0 : -220 }), hz, 1.5, (m, _x, ms) => {
      r.draw(m, ease(m));
      const now = JSON.stringify(r.limbs);
      if (ms > 100 && now === last) same++;
      last = now;
    });
    expect(same).toBe(0);
  });

  it.each([110, 220, 330])("移速 %i 时踩地的脚不打滑", (speed) => {
    const r = skeleton();
    let foot: number | null = null;
    let worst = 0;
    play(() => ({ vx: -speed }), 120, 2, (m, x, ms) => {
      r.draw(m, ease(m));
      const phase = m.stride - Math.floor(m.stride);
      const now = phase > 0.01 && phase < 0.2 ? x + r.limbs[1]!.x * m.flip : null;
      if (ms > 700 && foot !== null && now !== null) worst = Math.max(worst, Math.abs(now - foot));
      foot = now;
    });
    expect(worst).toBeLessThan(0.05);
  });

  it("加速时步幅和步频一起变大", () => {
    const end = (v: number) => play(() => ({ vx: -v }), 60, 2, () => {});
    const slow = end(160),
      fast = end(300);
    expect(fast.reach).toBeGreaterThan(slow.reach * 1.1);
    expect(fast.stride).toBeGreaterThan(slow.stride * 1.1);
  });

  it("反向当帧转头，身体随后翻，踩地的脚留在原处", () => {
    const r = skeleton();
    let headAt = 0,
      bodyAt = 0,
      before: number[] = [],
      jump = 0;
    play((t) => ({ vx: t < 40 ? -220 : 220 }), 60, 1, (m, x, ms) => {
      const flipped = m.flip === -1 && bodyAt === 0 && ms > 100;
      r.draw(m, ease(m));
      const feet = r.limbs.map((f) => x + f.x * m.flip);
      if (m.look === -1 && !headAt && ms > 100) headAt = ms;
      if (flipped) {
        bodyAt = ms;
        jump = Math.max(...feet.map((f, i) => Math.abs(f - before[i]!)));
      }
      before = feet;
    });
    expect(headAt).toBeLessThan((42 * 1000) / 60);
    expect(bodyAt - headAt).toBeLessThan(70);
    expect(jump).toBeLessThan(1);
  });

  it("开火时腿照常跑", () => {
    const end = (shoot: boolean) =>
      play((t) => ({ vx: -220, events: shoot && t % 20 === 5 ? [fire(-100)] : [] }), 60, 1, () => {}).stride;
    expect(end(true)).toBeCloseTo(end(false), 6);
  });

  it("连发时施法手没有一帧跳变", () => {
    const r = skeleton();
    let last = 0,
      worst = 0;
    play((t) => ({ events: t > 5 && t % 8 === 0 ? [fire(-100)] : [] }), 60, 1.2, (m, _x, ms) => {
      r.draw(m, ease(m));
      if (ms > 500) worst = Math.max(worst, Math.abs(r.palmX - last));
      last = r.palmX;
    });
    expect(worst).toBeLessThan(9);
  });

  it("顶着墙走不动时站稳", () => {
    const { state, player, step } = stage(() => ({}));
    step();
    player.moving = true;
    const m = new HeroMotion();
    m.update({ state, events: [], alpha: 1, deltaMs: 16 } as RenderFrame);
    expect(m.pose).toBe("idle");
  });
});

describe("冲刺", () => {
  const dash: Script = (t) => ({ vx: t >= 20 && t < 31 ? -572 : -220, dash: t >= 20 && t < 31 });
  it.each([60, 120, 180])("%iHz 换姿势时上身都抬着，跑姿从深前倾收回", (hz) => {
    let was = false,
      flat = 0,
      last = 0,
      out = 0,
      back = 0;
    play(dash, hz, 1, (m, _x, ms) => {
      if (m.prone && !was) expect(m.rise).toBeGreaterThan(0.9);
      if (m.prone && !was) expect(last).toBeGreaterThan(0.5);
      if (!m.prone && was) {
        expect(m.dive).toBeGreaterThan(0.6);
        out = ms;
      }
      if (out && !back && m.dive === 0) back = ms;
      if (m.prone && m.rise === 0) flat++;
      was = m.prone;
      last = m.dive;
    });
    expect(flat).toBeGreaterThan(0);
    expect(back - out).toBeGreaterThan(90);
    expect(back - out).toBeLessThan(140);
  });
});

describe("优先级", () => {
  const at = (script: Script, seconds: number) => play(script, 60, seconds, () => {});
  it("阵亡高于冲刺，冲刺高于受击，受击高于跑步", () => {
    const all = { vx: -220, dash: true, events: [hurt] };
    expect(at(() => ({ ...all, phase: "gameover" }), 0.1).pose).toBe("death");
    expect(at(() => all, 0.1).pose).toBe("dash");
    expect(at(() => ({ ...all, dash: false }), 0.1).pose).toBe("hit");
  });
  it("庆祝中一动就回到跑步", () => {
    expect(at((t) => ({ events: t === 5 ? [level] : [] }), 0.2).pose).toBe("celebrate");
    expect(at((t) => ({ events: t === 5 ? [level] : [], vx: t >= 11 ? -220 : 0 }), 0.2).pose).toBe("run");
  });
  it.each([60, 120, 180])("%iHz：跳到任何高度又升级，都从当前高度接着跳，不落地也不换回侧身", (hz) => {
    const body = () => new Reactions({ parts: {}, poses: { celebrate: [], death: [], victory: [] } }, {});
    // 第三次紧跟第二次，衔接途中再接一次也不能跳。
    for (const gap of [6, 11, 16, 20, 24]) {
      const r = body();
      let was: number[] | null = null,
        landed = 0;
      play(
        (t) => ({ events: t === 5 || t === 5 + gap || t === 9 + gap ? [level] : [] }),
        hz,
        1.2,
        (m, _x, ms) => {
          if (m.pose !== "celebrate" || !m.frontal) {
            if (was && !landed) landed = ms;
            return;
          }
          expect(landed).toBe(0);
          r.update(m);
          const now = [r.lift / 180, r.scaleY, r.tilt * 2];
          // 正常起跳最快一帧升 0.2，超过就是瞬移。
          if (was) now.forEach((v, i) => expect(Math.abs(v - was![i]!), `间隔 ${gap}，${ms} 毫秒，第 ${i} 项`).toBeLessThan((0.27 * 60) / hz));
          was = now;
        },
      );
      expect(landed).toBeGreaterThan(((9 + gap) * 1000) / 60 + 400);
    }
  });
  it("商店里多次合成，开波后只庆祝一次", () => {
    let cheers = 0,
      early = false,
      was = "";
    play(
      (t) => ({ phase: t < 200 ? "shop" : "playing", events: t === 10 || t === 60 ? [merged] : [] }),
      60,
      6,
      (m, _x, ms) => {
        if (m.pose === "celebrate" && was !== m.pose) cheers++;
        if (m.pose === "celebrate" && ms < 3200) early = true;
        was = m.pose;
      },
    );
    expect([cheers, early]).toEqual([1, false]);
  });
  it("最后一波吸豆：还在跑就跑，停下就举杯", () => {
    const { state, step } = stage((t) => ({ vx: t < 1 ? -220 : 0, phase: "wave_sweep" }));
    (state.wave as { wave: number }).wave = 5;
    const m = new HeroMotion();
    const next = () => {
      step();
      m.update({ state, events: [], alpha: 1, deltaMs: 16 } as RenderFrame);
      return m.pose;
    };
    expect([next(), next()]).toEqual(["run", "victory"]);
  });
  it("暂停冻结，重开清空", () => {
    const m = at((t) => ({ vx: -220, phase: t > 20 ? "paused" : "playing" }), 1);
    const stride = m.stride;
    const { state, step } = stage(() => ({ phase: "paused" }));
    step();
    m.update({ state, events: [], alpha: 1, deltaMs: 16 } as RenderFrame);
    expect(m.stride).toBe(stride);
    (state as { runId: number }).runId = 2;
    m.update({ state, events: [], alpha: 1, deltaMs: 16 } as RenderFrame);
    expect([m.stride, m.run, m.pose]).toEqual([0, 0, "idle"]);
  });
});

describe("判定外圈", () => {
  const see = (d: Danger, state: GameState, ms: number, events: GameEvent[] = []) =>
    d.update({ state, events, alpha: 1, deltaMs: ms } as RenderFrame, 0, 0);
  it.each([
    ["projectiles", { faction: "enemy", radius: 6 }, 80 + 12 + 6],
    ["enemies", { radius: 15 }, 40 + 12 + 15],
  ])("%s 靠近变亮，离开后变淡", (list, thing, limit) => {
    const { state } = stage(() => ({}));
    const spot = { ...thing, x: limit - 1, y: 0, prevX: limit - 1, prevY: 0 };
    (state as unknown as Record<string, unknown[]>)[list] = [spot];
    const d = new Danger();
    see(d, state, 40);
    see(d, state, 40);
    expect(d.amount).toBe(1);
    spot.x = spot.prevX = limit + 1;
    for (let i = 0; i < 12; i++) see(d, state, 40);
    expect(d.amount).toBe(0);
    expect(state.player.radius).toBe(12);
  });
  it("受击后半秒内保持亮", () => {
    const { state } = stage(() => ({}));
    const d = new Danger();
    see(d, state, 40, [hurt]);
    for (let i = 0; i < 12; i++) see(d, state, 40);
    expect(d.amount).toBe(1);
  });
});

describe("受击无敌闪白", () => {
  const at = (invulnTicks: number, extra: object = {}, phase = "playing", alpha = 1) => {
    const { state } = stage(() => ({}));
    Object.assign(state.player, { invulnTicks }, extra);
    (state as { phase: string }).phase = phase;
    return hurtFlash({ state, alpha });
  };
  it("只改 invulnTicks 就有变化，归零立刻没有残留", () => {
    expect(at(39)).toBeGreaterThan(0.5);
    for (const alpha of [0, 0.3, 1]) expect(at(0, {}, "playing", alpha)).toBe(0);
  });
  it("始终留得住五官", () => {
    for (let i = 1; i <= 39; i++) expect(at(i)).toBeLessThanOrEqual(0.6);
  });
  it.each([60, 120, 180])("%iHz 下整段无敌闪 5 次", (hz) => {
    const seen: number[] = [];
    for (let i = 0; i < (hz * 45) / 60; i++) {
      const t = (i * 60) / hz,
        done = Math.floor(t + 1e-6);
      seen.push(at(Math.max(0, 39 - done), {}, "playing", Math.max(0, t - done)));
    }
    const flashes = seen.filter((v, i) => v > 0.3 && (seen[i - 1] ?? 0) <= 0.3).length;
    expect(flashes).toBe(5);
    expect(seen.at(-1)).toBe(0);
  });
  it("暂停停住，冲刺和结局不闪", () => {
    expect(at(39, {}, "paused", 0.4)).toBe(at(39, {}, "playing", 0.4));
    expect(at(39, { dashTicks: 5 })).toBe(0);
    expect(at(39, {}, "gameover")).toBe(0);
  });
});

describe("重开一局", () => {
  // 描边滤镜只为查显卡精度建一次画布，单测不画图。
  beforeAll(() =>
    DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as never }),
  );
  const region = { x: 0, y: 0, w: 10, h: 10, left: 0, top: 0, pivot: [0, 0] };
  const every = new Proxy({}, { get: () => Texture.WHITE });
  const rig = () =>
    new HeroRig({
      parts: every,
      atlas: new Proxy({}, { get: () => region }),
      front: { parts: {}, poses: { celebrate: [], death: [], victory: [] } },
      frontParts: {},
      wave: Texture.WHITE,
      wake: Texture.WHITE,
    } as unknown as ConstructorParameters<typeof HeroRig>[0]);
  /** 每个节点的位置、角度、缩放、显隐和网格顶点。 */
  const shape = (r: HeroRig) => {
    const out: unknown[] = [];
    const walk = (n: Container) => {
      out.push(n.visible);
      if (!n.visible) return;
      out.push(n.x, n.y, n.rotation, n.scale.x, n.scale.y);
      if (n instanceof MeshPlane) out.push(...n.geometry.positions);
      n.children.forEach(walk);
    };
    r.view.children.forEach(walk);
    return JSON.stringify(out);
  };
  const feed = (r: HeroRig, script: Script, runId: number, frames: number, each?: () => void) => {
    const { state, player, step } = stage(script);
    (state as { runId: number }).runId = runId;
    for (let i = 0; i < frames; i++) {
      const events = step();
      r.update({ state, events, alpha: 1, deltaMs: 1000 / 60 }, player.x, player.y);
      each?.();
    }
  };
  it.each([
    ["跑步", { vx: 220 }, []],
    ["冲刺", { vx: -570, dash: true }, []],
    ["受击", { vx: 0 }, [hurt]],
  ] as const)("%s途中暂停再重开，每一帧都和全新开局一样", (_name, move, events) => {
    const used = rig(),
      clean = rig();
    feed(used, (t) => ({ ...move, phase: t > 20 ? "paused" : "playing", events: t === 14 ? [...events] : [] }), 1, 24);
    const next: Script = (t) => ({ vx: t > 6 ? -220 : 0 });
    const wanted: string[] = [];
    feed(clean, next, 2, 60, () => wanted.push(shape(clean)));
    let i = 0;
    feed(used, next, 2, 60, () => expect(shape(used) === wanted[i++], `第 ${i} 帧`).toBe(true));
  });
});
