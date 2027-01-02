import type { CreateRenderer } from "../contract/types";
import { hdStage } from "./hd/stage";

export const createRenderer: CreateRenderer = () => hdStage();
