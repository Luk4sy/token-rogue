import { TIER_COLORS } from "./visualModel";
import { Container, type Sprite } from "pixi.js";
import type { Tier } from "../contract/types";
import type { PartAtlas, TierLook } from "./partAtlas";

const fract = (n: number) => n - Math.floor(n);
const BUBBLES = [
  { y: -7, size: 0.85 },
  { y: 7, size: 0.6 },
  { y: -4, size: 0.52 },
];

/** 四阶外观：白只有一点水花，蓝加短水尾，紫加长水尾和气泡，橙再加金星。四种武器共用，朝 +x 飞。 */
export class Trim {
  readonly behind = new Container();
  readonly front = new Container();
  look: TierLook;
  private readonly core: Sprite;
  private readonly foam: Sprite;
  private readonly wake: Sprite;
  private readonly bubbles: Sprite[];
  private readonly stars: Sprite[];

  constructor(private atlas: PartAtlas) {
    this.look = atlas.data.tiers![0]!;
    this.core = atlas.sprite("star");
    this.core.tint = TIER_COLORS[3];
    this.core.scale.set(0.44, 0.28);
    this.foam = atlas.sprite("impact");
    this.wake = atlas.sprite("wake");
    this.bubbles = BUBBLES.map(() => atlas.sprite("bubble"));
    this.stars = [0, 1].map(() => atlas.sprite("star"));
    this.behind.addChild(this.foam, this.wake, ...this.bubbles);
    this.front.addChild(this.core, ...this.stars);
  }

  /** 换品阶，并把同一品阶的颜色染到白色剪影上。 */
  wear(tier: Tier, rims: readonly Sprite[]) {
    this.look = this.atlas.data.tiers![tier - 1]!;
    const tint = TIER_COLORS[tier - 1]!;
    for (const rim of rims) rim.tint = tier === 4 ? 0xeafaff : tint;
    this.wake.tint = tint;
    this.core.visible = tier === 4;
    for (const star of this.stars) star.tint = tier === 4 ? tint : 0xffffff;
  }

  /** tail 是尾巴离中心的距离，r 是身体半径，flown 是已飞过的距离，水尾随它拉长。 */
  draw(clock: number, seed: number, tail: number, r: number, flown: number) {
    const { wakeLength, bubbles, stars } = this.look;
    const grown = Math.max(0, Math.min(1, (flown - tail) / 45));
    this.foam.visible = !wakeLength && grown > 0;
    this.foam.position.set(-tail, 3);
    this.foam.rotation = 2.97 + 0.25 * Math.sin(clock * 0.031 + seed * 9);
    this.foam.scale.set(0.25 * 0.34 * grown * (1 + 0.25 * Math.sin(clock * 0.047 + seed * 5)), 0.25 * 0.29 * grown);
    this.wake.visible = wakeLength > 0 && grown > 0;
    this.wake.position.set(-tail, 0);
    this.wake.rotation = 0.05 * Math.sin(clock * 0.023 + seed * 7);
    this.wake.scale.set(
      0.25 * (Math.min(wakeLength, 29) / 52) * grown * (1 + 0.07 * Math.sin(clock * 0.037 + seed * 4)),
      0.21 * (1 + 0.2 * Math.sin(clock * 0.029 + seed * 6)),
    );
    this.bubbles.forEach((bubble, i) => {
      // 从尾巴冒出，往后漂，越漂越小。
      const q = fract(clock / 560 + i / 3 + seed);
      bubble.visible = i < bubbles && flown > tail + 14;
      bubble.position.set(-tail - 4 - q * 46, BUBBLES[i]!.y * (0.45 + 0.75 * q) + 1.5 * Math.sin(clock * 0.012 + i * 2));
      bubble.scale.set(0.25 * BUBBLES[i]!.size * Math.min(1, q * 7) * (1 - 0.75 * q * q));
    });
    this.stars.forEach((star, i) => {
      star.visible = i < stars;
      star.position.set(-r * (i ? 1.25 : 0.68), -r * (i ? 0.24 : 0.87));
      star.rotation = 0.5 * Math.sin(clock * 0.006 + i * 2);
      star.scale.set(0.25 * (i ? 0.65 : 1.16) * (0.78 + 0.34 * Math.sin(clock * 0.017 + i * 2.6 + seed * 6)));
    });
  }
}
