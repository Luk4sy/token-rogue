import type { CreateSoundPlayer } from "../contract/types";
import { createWebAudioSoundPlayer } from "./SoundFX";

export const createSoundPlayer: CreateSoundPlayer = () => createWebAudioSoundPlayer();
