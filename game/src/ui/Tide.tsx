import type { DeepReadonly, UiSnapshot } from "../contract/types";
import { TIER_META } from "./labels";
import { UiIcon } from "./UiIcon";

export function Fluke() {
  return <svg className="fluke" viewBox="0 0 48 36" fill="currentColor" aria-hidden="true">
    <path d="M24 16C19 5 10 11 4 3c1 10 5 13 12 15 5 2 7 6 5 12h6c-2-6 0-10 5-12C40 16 43 10 44 2c-6 8-15 3-20 14Z"/>
    <path d="M15 26C-6 28 6 34 24 33s30-5 10-7M10 24l-4-2m31 2 4-3" fill="none" stroke="currentColor" opacity=".7"/>
  </svg>;
}

export function Whale() {
  return <svg className="whale" viewBox="0 0 540 175" fill="none" stroke="currentColor" aria-hidden="true">
    <path fill="currentColor" fillOpacity=".18" d="M102 87Q88 65 68 60T29 18Q52 38 72 37T102 67Q111 43 160 37Q142 58 122 61Q91 67 124 101C188 155 278 46 420 26Q472 18 451 59Q381 151 268 134C189 122 136 155 102 87Z"/>
    <path d="M205 111Q336 90 406 41L456 33M262 132Q365 134 452 39M295 134Q392 122 452 42M338 127Q419 104 451 48M107 76Q108 55 148 43M98 73Q91 52 59 45"/>
    <path fill="#133c50" d="M320 87Q285 93 258 117T198 155Q254 152 302 109"/>
    <circle cx="355" cy="80" r="2"/>
    <path d="M0 124q21-43 54-9t69 12q-17 22-56 11t-59 21m16-44q20-12 36 10t84 3m190 42q41-44 66-24t83-7q-30 4-20-25t48-11q-24-3-20 15t48 3M151 97q-17-16 4-25t36 13q-13-11-20 1t12 13"/>
    <path strokeDasharray="1 8 3 11" strokeWidth="3" d="M1 79Q62 112 151 145T310 55T531 71"/>
  </svg>;
}

const paths = {
  gold: "M12 2 21 8V16L12 22 3 16V8ZM12 7 16 12 12 17 8 12Z",
  shield: "M12 2 21 6V11Q21 18 12 22Q3 18 3 11V6Z",
  follow: "M4 3 21 12 13 14 10 21Z",
  sound_on: "M3 9H7L13 4V20L7 15H3ZM16 9Q19 12 16 15M19 6Q25 12 19 18",
  sound_off: "M3 9H7L13 4V20L7 15H3ZM17 10 22 15M17 15 22 10",
  pause: "M8 5V19M16 5V19",
};

export function LineIcon({ id }: { id: keyof typeof paths }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"
    data-testid={`ui-icon-${id}`} stroke="currentColor" strokeWidth={id === "pause" ? 3 : 1.6} strokeLinejoin="round">
    <path d={paths[id]} />
  </svg>;
}

export function Star() {
  return <svg className="star" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d="M10 0Q11 9 20 10Q11 11 10 20Q9 11 0 10Q9 9 10 0"/>
  </svg>;
}

export type Loadout = DeepReadonly<UiSnapshot["slots"]>;

export function Arsenal({ slots, compact = false }: { slots?: Loadout; compact?: boolean }) {
  if (!slots?.some(Boolean)) return null;
  return <ul className={compact ? "arsenal compact" : "arsenal"} aria-label="武器构筑">
    {slots.map(slot => slot && <li key={slot.slot}>
      <UiIcon id={slot.weaponId} size={22}/>
      <span>{slot.name}</span>
      <small style={{ color: TIER_META[slot.tier].color }}>Lv.{slot.tier}</small>
      {!compact && <small>{slot.form?.label}{slot.mergeWith.length > 0 && " · 可合并"}</small>}
    </li>)}
  </ul>;
}
