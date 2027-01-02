import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import type { Camera } from "./camera";
import type { MapArt } from "./mapLayout";

const palette: Record<string, number> = {
  hub: 0x4be5da,
  nw: 0x45aeff,
  ne: 0xb794ff,
  sw: 0xeac883,
  se: 0x58e3a6,
};

/** 静态地面导光条，所有线段都断开，避免与闭合的范围警告混淆。 */
export class Districts extends Container {
  private readonly sites: { view: Container; w: number; h: number }[] = [];

  constructor(map: MapArt, light: Texture) {
    super();
    for (const { id, x, y } of map.pois) {
      const tint = palette[id] ?? 0x96cadd;
      const view = this.addChild(new Container());
      view.position.set(x, y);
      const halo = view.addChild(new Sprite(light));
      halo.anchor.set(0.5);
      halo.tint = tint;
      halo.alpha = palette[id] ? 0.17 : 0.09;
      const hub = id === "hub";
      const w = hub ? map.hub.maxX - map.hub.minX : palette[id] ? 970 : 345;
      const h = hub ? map.hub.maxY - map.hub.minY : palette[id] ? 770 : 265;
      halo.setSize(w, h);
      this.sites.push({ view, w, h });

      const g = view.addChild(new Graphics());
      for (const s of [-1, 1]) {
        if (hub) {
          // 双层折线沿中枢四角布置。
          for (const t of [-1, 1]) {
            for (const offset of [24, 34]) {
              const a = w / 2 - offset,
                b = h / 2 - offset;
              g.moveTo(s * (a - 100), t * b)
                .lineTo(s * (a - 36), t * b)
                .lineTo(s * a, t * (b - 36))
                .lineTo(s * a, t * (b - 80));
            }
          }
        } else if (id === "nw") {
          for (let k = 0; k < 3; k++) {
            const v = s * (102 + k * 14);
            g.moveTo(-169, v).bezierCurveTo(-60, v + 36, 60, v - 36, 169, v);
          }
        } else if (id === "ne") {
          for (let k = -5; k <= 5; k++) g.moveTo(k * 36, s * 77).lineTo(k * 36 + 17, s * 77);
          g.moveTo(-180, s * 90).lineTo(198, s * 90);
        } else if (id === "sw") {
          for (let k = 0; k < 3; k++) {
            const a = 116 + k * 21;
            g.moveTo(s * a, k * 15)
              .lineTo(s * (a + 40), k * 15 - 40)
              .lineTo(s * (a + 120), k * 15 - 40);
          }
        } else if (id === "se") {
          for (let k = 0; k < 4; k++) {
            const a = 112 + k * 26;
            g.moveTo(s * a, -20)
              .lineTo(s * (a + 16), 0)
              .lineTo(s * a, 20);
          }
        } else {
          g.moveTo(85 * s, -15).lineTo(85 * s, 15);
          g.moveTo(94 * s, -8).lineTo(94 * s, 8);
        }
      }
      g.stroke({ color: tint, width: 3, alpha: 0.23 });
    }
  }

  cullSites(camera: Camera) {
    for (const { view, w, h } of this.sites) view.visible = camera.sees(view.x, view.y, w / 2 + 12, h / 2 + 12);
  }
}
