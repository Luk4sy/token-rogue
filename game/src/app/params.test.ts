import { expect, test } from "vitest";
import { parseParams } from "./params";
import { runRules } from "./runtime";

test("解析场景、种子与预览参数，无效值忽略", () => {
  expect(parseParams("?engine=fake&scene=shop-full&seed=42&view=debug&panel=1")).toEqual(
    { fakeEngine: true, scene: "shop-full", seed: 42, waves: null, only: null, debugView: true, panel: true },
  );
  expect(parseParams("?scene=nope&seed=4294967296")).toEqual(
    { fakeEngine: false, scene: null, seed: null, waves: null, only: null, debugView: false, panel: false },
  );
  expect(parseParams("?waves=5&only=4")).toMatchObject({ waves: 5, only: 4, fakeEngine: false });
  expect(parseParams("?waves=9&only=0")).toMatchObject({ waves: null, only: null });
  expect(parseParams("?engine=fake").fakeEngine).toBe(true);
  expect(parseParams("?scene=shop").fakeEngine).toBe(true);
  expect(parseParams("?scene=koth")).toMatchObject({ fakeEngine: true, scene: "koth" });
  expect(parseParams("?scene=gemini-cycle")).toMatchObject({ fakeEngine: true, scene: "gemini-cycle" });
  expect(parseParams("?waves=8&only=6")).toMatchObject({ waves: 8, only: 6 });
  expect(parseParams("?scene=gpt")).toMatchObject({ debugView: true, fakeEngine: true });
  expect(parseParams("?scene=pickup-emp")).toMatchObject({ debugView: true, fakeEngine: true, scene: "pickup-emp" });
  expect(parseParams("?scene=grok-rage")).toMatchObject({ debugView: true, fakeEngine: true, scene: "grok-rage" });
  expect(parseParams("?seed=0").seed).toBe(0);
});

test("正式入口打完全部 5 波，waves 只能提前结束，only 只打一波", () => {
  const rules = (search: string, waveCount = 5) => runRules(parseParams(search), waveCount);
  expect(rules("")).toEqual({ lastWave: 5, shopAfterLastWave: false, levelUpEnabled: true });
  expect(rules("?waves=2").lastWave).toBe(2);
  expect(rules("?only=4", 1).lastWave).toBe(1);
  expect(rules("?engine=fake").lastWave).toBe(8);
  expect(rules("", 8).lastWave).toBe(8);
  expect(rules("?waves=6", 8).lastWave).toBe(6);
});
