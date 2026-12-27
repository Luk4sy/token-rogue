import type { RenderFrame } from "../contract/types";

/** 一次明暗的引擎步数。受击给 39 步无敌，正好亮起时开始、暗下时结束，共闪 5 次。 */
const PERIOD = 39 / 4.5;
/** 最亮时仍留四成原色，五官和衣纹认得出来。 */
const PEAK = 0.6;

/**
 * 受击无敌期间往白色混的比例。只由快照算出，不计时，所以任何刷新率闪的次数相同，暂停时停住。
 * 冲刺的无敌不走 invulnTicks，冲刺中也不闪，和旧版一致。
 */
export function hurtFlash({ state, alpha }: Pick<RenderFrame, "state" | "alpha">) {
  const { invulnTicks, dashTicks } = state.player;
  const fighting = state.phase === "playing" || state.phase === "wave_sweep" || state.phase === "paused";
  if (!fighting || invulnTicks <= 0 || dashTicks > 0) return 0;
  const left = invulnTicks + 1 - alpha;
  return (PEAK * (1 - Math.cos((2 * Math.PI * left) / PERIOD))) / 2;
}
