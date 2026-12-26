import { expect, test } from "vitest";
import { parseParams } from "./params";

test("解析场景、种子与预览参数，无效值忽略", () => {
  expect(parseParams("?engine=fake&scene=shop-full&seed=42&view=debug&panel=1")).toEqual(
    { fakeEngine: true, scene: "shop-full", seed: 42, debugView: true, panel: true },
  );
  expect(parseParams("?scene=nope&seed=4294967296")).toEqual(
    { fakeEngine: false, scene: null, seed: null, debugView: false, panel: false },
  );
  expect(parseParams("?engine=fake").fakeEngine).toBe(true);
  expect(parseParams("?scene=shop").fakeEngine).toBe(true);
  expect(parseParams("?seed=0").seed).toBe(0);
});
