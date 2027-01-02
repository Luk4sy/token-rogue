export const VOLLEY_SCENES = [
  "volley-blue", "volley-six", "volley-orange", "volley-booms", "volley-rays", "volley-towers",
  "volley-mixed", "volley-boss", "volley-guns-4", "volley-booms-4", "volley-rays-4", "volley-towers-4",
] as const;
export const SCENES = [
  ...VOLLEY_SCENES,
  "big-map", "battle", "mobs", "weapons", "weapons-red", "bullets", "pickup-emp", "grok", "grok-rage", "gpt", "gpt-rage", "gemini", "gemini-cycle", "boss-away", "koth",
  "stress", "sweep", "levelup", "shop", "shop-full", "shop-blue", "shop-poor", "victory", "victory-timeout",
  "gameover", "gameover-boss",
] as const;
export type Scene = (typeof SCENES)[number];

export interface AppParams {
  /** 用假引擎；指定了场景也算，因为场景只有假引擎才有 */
  fakeEngine: boolean;
  /** 直达的假引擎场景；null = 从标题页正常开始 */
  scene: Scene | null;
  /** 固定种子；null = 每局随机 */
  seed: number | null;
  /** 真引擎打到第几波就结束；null = 打完全部波次 */
  waves: number | null;
  /** 真引擎只打某一波，开局给六把武器，用来直接看 Boss；null = 不用 */
  only: number | null;
  /** 用线框画面代替 render/，供 UI、音效在美术交付前使用 */
  debugView: boolean;
  /** 显示开发面板 */
  panel: boolean;
}

export function parseParams(search: string): AppParams {
  const q = new URLSearchParams(search);
  const scene = SCENES.find((s) => s === q.get("scene")) ?? null;
  const rawSeed = q.get("seed");
  const seed = rawSeed !== null && /^\d+$/.test(rawSeed) ? Number(rawSeed) : null;
  const wave = (name: string) => {
    const raw = q.get(name);
    return raw !== null && /^[1-8]$/.test(raw) ? Number(raw) : null;
  };
  return {
    fakeEngine: q.get("engine") === "fake" || scene !== null,
    scene,
    seed: seed !== null && seed <= 0xffffffff ? seed : null,
    waves: wave("waves"),
    only: wave("only"),
    debugView: q.get("view") === "debug" || (!q.has("view") && (scene?.startsWith("volley-") || scene === "big-map" || scene === "gpt" || scene === "gpt-rage" || scene === "pickup-emp" || scene === "grok-rage" || scene === "grok" || scene === "gemini-cycle" || (!scene && q.get("engine") === "fake"))),
    panel: q.get("panel") === "1",
  };
}
