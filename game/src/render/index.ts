import type { CreateRenderer, ArenaMapDef } from "../contract/types";
import { createPixiStage } from "./stage";

export const createRenderer = ((arenaMap?: ArenaMapDef) => createPixiStage({ arenaMap })) satisfies CreateRenderer;
