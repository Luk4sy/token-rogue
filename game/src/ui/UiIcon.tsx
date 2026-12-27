import { type CSSProperties, type FC, useEffect, useSyncExternalStore } from "react";
import type { ItemId, UpgradeDef, WeaponId } from "../contract/types";
import { assetUrl } from "./PageBackdrop";

export type UiIconId =
  | WeaponId
  | ItemId
  | "gold"
  | "xp"
  | "sound_on"
  | "sound_off"
  | "pause"
  | "refresh";

export interface IconPartRect {
  readonly left: number;
  readonly top: number;
  readonly w: number;
  readonly h: number;
}

/** 与 game/public/assets/icons/icons.json 严格一致的 512×512 图集格位 */
export const ICON_ATLAS_SIZE = 512;

export const ICON_PARTS: Readonly<Record<UiIconId, IconPartRect>> = {
  whale_gun: { left: 4, top: 4, w: 120, h: 120 },
  think_ray: { left: 132, top: 4, w: 120, h: 120 },
  boom_whale: { left: 260, top: 4, w: 120, h: 120 },
  mini_turret: { left: 388, top: 4, w: 120, h: 120 },
  token_hp: { left: 4, top: 132, w: 120, h: 120 },
  compute_dmg: { left: 132, top: 132, w: 120, h: 120 },
  infer_spd: { left: 260, top: 132, w: 120, h: 120 },
  crit_hit: { left: 388, top: 132, w: 120, h: 120 },
  light_shoes: { left: 4, top: 260, w: 120, h: 120 },
  big_magnet: { left: 132, top: 260, w: 120, h: 120 },
  gold: { left: 260, top: 260, w: 120, h: 120 },
  xp: { left: 388, top: 260, w: 120, h: 120 },
  sound_on: { left: 4, top: 388, w: 120, h: 120 },
  sound_off: { left: 132, top: 388, w: 120, h: 120 },
  pause: { left: 260, top: 388, w: 120, h: 120 },
  refresh: { left: 388, top: 388, w: 120, h: 120 },
};

/** 升级项按属性名对应道具图集键，不通过表情字符查找 */
export const UPGRADE_STAT_ICON: Readonly<Record<UpgradeDef["stat"], ItemId>> = {
  maxHp: "token_hp",
  damagePct: "compute_dmg",
  attackSpeedPct: "infer_spd",
  critChance: "crit_hit",
  moveSpeedPct: "light_shoes",
  pickupRadius: "big_magnet",
};

export type IconAtlasStatus = "idle" | "loading" | "loaded" | "failed";

let atlasStatus: IconAtlasStatus = "idle";
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribeAtlas(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getIconAtlasStatus(): IconAtlasStatus {
  return atlasStatus;
}

export function iconAtlasUrl(): string {
  return assetUrl("assets/icons/icons.png");
}

/**
 * 预加载 68KB 界面图标图集；在开始页或首次渲染图标时触发。
 * 失败时不重试，所有 UiIcon 退回不渲染，仅保留文字，不留破图或空框。
 */
export function preloadIconAtlas(): void {
  if (atlasStatus !== "idle" || typeof window === "undefined") return;
  atlasStatus = "loading";
  notifyListeners();

  const img = new Image();
  img.onload = () => {
    if (atlasStatus !== "loading") return;
    atlasStatus = "loaded";
    notifyListeners();
  };
  img.onerror = () => {
    if (atlasStatus !== "loading") return;
    atlasStatus = "failed";
    notifyListeners();
  };
  img.src = iconAtlasUrl();
}

/** 仅用于单测重置图集状态 */
export function resetIconAtlasForTest(): void {
  atlasStatus = "idle";
  notifyListeners();
}

export function getIconSpriteStyle(id: UiIconId, size: number): CSSProperties {
  const part = ICON_PARTS[id];
  const scale = size / part.w;
  const bgSize = ICON_ATLAS_SIZE * scale;
  return {
    width: `${size}px`,
    height: `${size}px`,
    backgroundImage: `url("${iconAtlasUrl()}")`,
    backgroundPosition: `${-part.left * scale}px ${-part.top * scale}px`,
    backgroundSize: `${bgSize}px ${bgSize}px`,
  };
}

export interface UiIconProps {
  id: UiIconId;
  size: number;
  className?: string;
}

export const UiIcon: FC<UiIconProps> = ({ id, size, className }) => {
  const status = useSyncExternalStore(subscribeAtlas, getIconAtlasStatus, getIconAtlasStatus);

  useEffect(() => {
    if (status === "idle") {
      preloadIconAtlas();
    }
  }, [status]);

  // 图集未加载好或加载失败时不渲染占位元素，避免出现破图或空框
  if (status !== "loaded") return null;

  return (
    <span
      className={className ? `ui-icon ${className}` : "ui-icon"}
      style={getIconSpriteStyle(id, size)}
      aria-hidden="true"
      data-testid={`ui-icon-${id}`}
      data-icon-id={id}
    />
  );
};
