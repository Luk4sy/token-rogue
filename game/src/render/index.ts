import type { CreateRenderer } from "../contract/types";
import { createPixiStage } from "./stage";

export const createRenderer: CreateRenderer = () => createPixiStage();
