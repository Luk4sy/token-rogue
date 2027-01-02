// 短促的单次包络，不根据预警时长预排爆炸。技能被取消时不会凭空响起落点音。
function glide(type: OscillatorType, freqStart: number, freqEnd: number, duration: number, volume: number, delay = 0) {
  return { type, freqStart, freqEnd, duration, volume, delay };
}

export const combatTones = {
  emp_triggered: [glide("sine", 1650, 95, 0.27, 0.1), glide("triangle", 185, 48, 0.32, 0.12, 0.025)],
  combat_drop_spawned: [glide("sine", 1260, 1680, 0.09, 0.045)],
  drop_heal: [glide("sine", 490, 735, 0.12, 0.085), glide("sine", 735, 980, 0.16, 0.075, 0.07)],
  drop_shield: [glide("triangle", 372, 1116, 0.17, 0.075), glide("sine", 1488, 1492, 0.22, 0.06, 0.06)],
  drop_bomb: [glide("sawtooth", 235, 39, 0.23, 0.075), glide("triangle", 2100, 240, 0.14, 0.085)],
  shield_blocked: [glide("triangle", 2350, 820, 0.08, 0.1), glide("sine", 3160, 1540, 0.11, 0.07, 0.035)],

  grok_enraged: [glide("sawtooth", 105, 215, 0.13, 0.075), glide("sawtooth", 218, 63, 0.25, 0.09, 0.1)],
  warn_grok_slam: [glide("square", 265, 395, 0.16, 0.065), glide("triangle", 530, 790, 0.16, 0.1, 0.18)],
  grok_slam: [glide("triangle", 198, 36, 0.34, 0.16), glide("sawtooth", 684, 72, 0.11, 0.075)],
  warn_grok_wave: [glide("sawtooth", 415, 1120, 0.21, 0.075)],
  grok_wave: [0, 1, 2].map(i => glide("triangle", 935 - i * 85, 160, 0.11, 0.078, i * 0.055)),

  warn_twin_meteor: [0, 1, 2].map(i => glide("sine", 1720 - i * 220, 1020 - i * 150, 0.105, 0.095, i * 0.115)),
  twin_meteor: [glide("triangle", 1840, 128, 0.16, 0.1), glide("sine", 285, 55, 0.19, 0.12, 0.04)],
  star_mine_detonated: [0, 1, 2, 3].map(i => glide("sine", 2040 - i * 180, 630, 0.07, 0.065, i * 0.04)),

  warn_gpt_wall_pulse: [0, 0.16].map(delay => glide("square", 345, 460, 0.085, 0.06, delay)),
  gpt_wall_pulse: [glide("sawtooth", 398, 67, 0.18, 0.08), glide("triangle", 152, 42, 0.26, 0.115)],
  warn_gpt_audit_beam: [glide("triangle", 745, 1780, 0.33, 0.105)],
  gpt_audit_beam: [glide("sawtooth", 1380, 315, 0.42, 0.055), glide("sine", 690, 158, 0.45, 0.075)],
  warn_gpt_summon: [glide("square", 504, 672, 0.15, 0.055)],
  gpt_summon: [glide("triangle", 224, 448, 0.14, 0.1), glide("triangle", 336, 672, 0.14, 0.1, 0.115)],
};

export type CombatCue = keyof typeof combatTones;
