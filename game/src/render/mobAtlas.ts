import type { EnemyId } from "../contract/types";
import { loadAtlas, PartAtlas } from "./partAtlas";

export type MobId = Exclude<EnemyId, "grok_elite" | "gemini_twin">;

export const isMob = (id: EnemyId): id is MobId => id === "popup_bug" || id === "fat_slime" || id === "ad_turret";

/** 杂兵图集，原点是怪的中心。 */
export class MobAtlas extends PartAtlas {}

export async function loadMobs(root: string): Promise<MobAtlas | null> {
  const art = await loadAtlas(root, "mobs", "杂兵");
  return art && new MobAtlas(art.data, art.source);
}
