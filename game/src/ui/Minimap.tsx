import type { CombatDropKind, DeepReadonly, MapPoint, MapZoneId, MinimapView } from "../contract/types";
import { bossBarColor } from "./labels";

const WIDTH = 156;
const HEIGHT = 100;
const zones: Record<MapZoneId, string> = {
  hub: "中央主算力池", nw: "西北冷却水池", ne: "东北机柜长廊",
  sw: "西南主控终端", se: "东南排水泵房",
};
const dropColors: Record<CombatDropKind, string> = {
  drop_heal: "#34d399", drop_shield: "#38bdf8", drop_bomb: "#fbb039",
};

export function Minimap({ map }: { map: DeepReadonly<MinimapView> }) {
  const { width, height, hub, zone, node, bosses, drops, player } = map;
  if (!(width > 0 && height > 0)) return null;

  // 只收紧图标的外缘（含描边），不缩放整张地图的有效坐标范围。
  const x = (v: number) => v / width * WIDTH;
  const y = (v: number) => v / height * HEIGHT;
  const project = (point: MapPoint, radius: number) => ({
    cx: Math.max(radius, Math.min(WIDTH - radius, x(point.x))),
    cy: Math.max(radius, Math.min(HEIGHT - radius, y(point.y))),
  });
  const left = x(hub.minX), right = x(hub.maxX);
  const top = y(hub.minY), bottom = y(hub.maxY);
  // 双子换位时短暂重合，外圈保留第二只的颜色，中心仍按真实世界点投影。
  const first = bosses[0] && project(bosses[0], 5);
  const diamond = node && project(node, 6);
  return (
    <svg className="ui-minimap" data-testid="hud-minimap" data-zone={zone} width={WIDTH} height={HEIGHT}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`小地图，当前位于${zones[zone]}`}>
      <rect x=".5" y=".5" width={WIDTH - 1} height={HEIGHT - 1} rx="6"
        fill="#031627" fillOpacity=".42" stroke="#7dd3fc" strokeOpacity=".48" />
      <g stroke="#67c6e7" strokeOpacity=".38" fill="none">
        <rect x={left} y={top} width={right - left} height={bottom - top}
          fill="#38bdf8" fillOpacity=".09" />
        <path d={`M${WIDTH / 2} 0V${top} M${WIDTH / 2} ${HEIGHT}V${bottom} M0 ${HEIGHT / 2}H${left} M${WIDTH} ${HEIGHT / 2}H${right}`} />
      </g>
      {drops.map(drop => (
        <circle key={drop.id} data-drop={drop.kind} {...project(drop, 2.5)}
          r="2" fill={dropColors[drop.kind]} stroke="#042135" />
      ))}
      {bosses.map((boss, index) => {
        const point = project(boss, 5);
        const ring = index > 0 && first && Math.hypot(point.cx - first.cx, point.cy - first.cy) < 5;
        const color = boss.enemyId === "grok_elite" ? "#f48ca8" : bossBarColor(boss.enemyId, boss.bossIndex);
        return (
          <circle key={boss.id} data-boss={boss.enemyId} {...(ring ? project(boss, 7) : point)}
            r={ring ? 6 : 4.5} stroke={ring ? color : "#061827"} strokeWidth={ring ? 2 : 1}
            fill={ring ? "none" : color} />
        );
      })}
      {diamond && node && (
        <path key={node.id} className="ui-minimap-node" data-state={node.state}
          transform={`translate(${diamond.cx} ${diamond.cy})`} d="M0 -5L5 0 0 5 -5 0Z"
          stroke="#67e8f9" strokeWidth="1.5" strokeLinejoin="round"
          fill="#22d3ee" fillOpacity={node.state === "active" ? 0.55 : 0} />
      )}
      <circle data-testid="minimap-player" {...project(player, 3.5)} r="2.75"
        fill="white" stroke="#22d3ee" strokeWidth="1.5" />
    </svg>
  );
}
