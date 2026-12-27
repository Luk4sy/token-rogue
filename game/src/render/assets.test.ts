import { Assets } from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadAquarium } from "./aquarium";
import { loadHero } from "./heroRig";
import { loadMobs } from "./mobAtlas";
import { loadAtlas } from "./partAtlas";

describe("素材缺失", () => {
  afterEach(() => vi.restoreAllMocks());
  it("场地、主角、杂兵、鲸鱼加载失败都不抛错，各报出缺的文件", async () => {
    vi.spyOn(Assets, "load").mockRejectedValue(new Error("404"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const [floor, hero, mobs, whales] = await Promise.all([loadAquarium("/a/"), loadHero("/a/"), loadMobs("/a/"), loadAtlas("/a/", "whales", "鲸鱼弹丸")]);
    expect(floor.layout).toBeNull();
    expect(Object.values(floor.textures).every((t) => t === null)).toBe(true);
    expect(hero).toBeNull();
    expect(mobs).toBeNull();
    expect(whales).toBeNull();
    const lines = log.mock.calls.map(([text]) => String(text));
    for (const file of ["aquarium/big/layout.json", "aquarium/big/floor.webp", "hero/compact.png", "mobs/mobs.png", "whales/whales.png"])
      expect(lines.filter((l) => l.includes("素材加载失败") && l.includes("/a/" + file))).toHaveLength(1);
  });
});
