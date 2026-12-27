import type { Sprite } from "pixi.js";
import type { DeepReadonly, ProjectileState } from "../contract/types";
import type { PartAtlas } from "./partAtlas";
import { Shot } from "./shots";

/** 炮口离炮台中心的距离。炮管轴比中心低 8 像素。 */
const MUZZLE = 20;
const DROP = 8;

/** 炮台的水弹：软软一颗水泡，红阶后面再串两颗小的，只作尾迹。 */
export class Orb extends Shot {
  readonly kind = "turret_shot";
  protected readonly drawn = 7;
  protected readonly tail = 6;
  protected readonly rims: Sprite[] = [];
  private readonly beads: Sprite[];
  private readonly orb: Sprite;
  private fromX = 0;
  private fromY = 0;

  constructor(whales: PartAtlas, surge: PartAtlas) {
    super(whales);
    this.beads = [2, 1].map(() => surge.sprite("orb"));
    this.orb = surge.sprite("orb");
    this.trim.behind.scale.set(0.8);
    this.trim.front.scale.set(0.8);
    this.flow.addChild(this.trim.behind, ...this.beads, this.orb, this.trim.front);
    this.view.addChild(this.flow);
  }

  begin(...args: Parameters<Shot["begin"]>) {
    this.fromX = args[0].prevX;
    this.fromY = args[0].prevY;
    super.begin(...args);
  }

  /** 从炮口冒出来，和主角的身体无关。 */
  protected clearance(x: number, y: number) {
    return [(x - this.fromX) * Math.cos(this.heading) + (y - this.fromY) * Math.sin(this.heading), MUZZLE] as const;
  }

  protected pose(_shot: DeepReadonly<ProjectileState>) {
    this.view.y += DROP * (1 - this.launch.out);
    const wobble = 0.09 * Math.sin(this.clock * 0.03 + this.seed * 6);
    this.orb.scale.set(0.25 * (1 + wobble), 0.25 * (1 - wobble));
    this.beads.forEach((bead, i) => {
      const n = 2 - i;
      bead.visible = this.trim.look.stars > 0;
      const strung = Math.min(1, this.flown / (n * 14));
      bead.position.set(-n * 11.5 * strung, 1.8 * Math.sin(this.clock * 0.02 - n * 1.1));
      bead.scale.set(0.25 * (1 - n * 0.2) * (1 - wobble * 0.7));
    });
  }
}
