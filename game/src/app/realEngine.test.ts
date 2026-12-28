/**
 * 契约 v1.2 随占位值一起合入：引擎里的 killedBy、clearReason、bossIndex 先填了 0 或 null。
 * 玩法程序把第 2 波、第 5 波录进内容表后，下面的用例自动启用；忘了换成真实值就会失败。
 */
import { expect, test } from "vitest";
import type { GameContent, GameEngine, InputFrame } from "../contract/types";
import { gameContent } from "../data";
import { createEngine } from "../engine";
import { singleWaveContent } from "./runtime";

const idle: InputFrame = { moveX: 0, moveY: 0, pointer: null, dash: false };
const full = { seed: 1, shopAfterLastWave: false, levelUpEnabled: true };
const waveCount = gameContent.waves.length;
const twinWave = waveCount === 8 ? 6 : 5;

function start(content: GameContent, lastWave = 1): GameEngine {
  const engine = createEngine(content);
  expect(engine.dispatch({ type: "start_run", config: { ...full, lastWave } }).ok).toBe(true);
  return engine;
}
function finish(engine: GameEngine) {
  for (let i = 0; i < 6000 && ["playing", "wave_sweep"].includes(engine.getState().phase); i++) engine.step(idle);
  return engine.getUiSnapshot();
}
const withHero = (content: GameContent, stats: Partial<GameContent["hero"]["baseStats"]>): GameContent =>
  ({ ...content, hero: { ...content.hero, baseStats: { ...content.hero.baseStats, ...stats } } });

test.runIf(waveCount >= 2)("第 2 批起：阵亡写明被谁击倒，撑满时间写明过波方式", () => {
  // 不带武器：站着不动必定被弹窗虫碰到，不靠某个种子碰巧没打死它
  const frail = withHero(gameContent, { maxHp: 1 });
  const dead = finish(start({ ...frail, hero: { ...frail.hero, startingWeapons: [] } }));
  expect(dead.result).toMatchObject({
    outcome: "gameover", killedBy: { enemyId: "popup_bug", name: "弹窗虫" }, clearReason: null,
  });
  const alive = finish(start(withHero(gameContent, { maxHp: 99999 })));
  expect(alive.result).toMatchObject({ outcome: "victory", killedBy: null, clearReason: "timeout" });
});

test("双子落地时，两只实体和 HUD 均为 2400 / 2400", () => {
  const engine = createEngine(singleWaveContent(gameContent, twinWave));
  expect(engine.dispatch({ type: "start_run", config: { ...full, seed: 76, lastWave: 1 } }).ok).toBe(true);
  for (let i = 0; i < 240; i++) engine.step(idle);
  const twins = engine.getState().enemies.filter(e => e.enemyId === "gemini_twin");
  const expected = [[0, 2400, 2400], [1, 2400, 2400]];
  expect(twins.map(e => [e.bossIndex, e.hp, e.maxHp])).toEqual(expected);
  expect(engine.getUiSnapshot().hud.bosses.map(b => [b.index, b.hp, b.maxHp])).toEqual(expected);
});

test.runIf(waveCount >= 5)("双子编号 0 和 1，血条带名字，精英波继续计时至结束", () => {
  const content = singleWaveContent(gameContent, twinWave);
  const engine = start(withHero(content, { maxHp: 99999, damagePct: 900 }));
  let seen: unknown[] = [];
  for (let i = 0; i < 6000 && engine.getState().phase === "playing"; i++) {
    engine.step(idle);
    const { bosses } = engine.getUiSnapshot().hud;
    if (bosses.length === 2) seen = bosses.map(({ index, name }) => [index, name]);
  }
  expect(seen).toEqual([[0, "黑心双子 Gemini"], [1, "黑心双子 Gemini"]]);
  expect(finish(engine).result).toMatchObject({ outcome: "victory", clearReason: waveCount === 8 ? "timeout" : "bosses_dead" });
});

test("内容表录了几波，完整版规则就能开几波", () => {
  for (let wave = 1; wave <= waveCount; wave++) start(gameContent, wave);
});
