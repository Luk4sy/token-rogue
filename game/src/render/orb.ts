import type { Sprite } from "pixi.js";
import type { DeepReadonly, ProjectileState } from "../contract/types";
import type { PartAtlas } from "./partAtlas";
import { Shot } from "./shots";

/** 炮口离炮台中心的距离。炮管轴比中心低 8 像素。 */
const MUZZLE = 20;
const DROP = 8;

/** 炮台的水弹：软软一颗水泡，仅保留真实弹心和短尾。 */
export class Orb extends Shot {
  readonly kind = "turret_shot";
  protected readonly drawn = 7;
  protected readonly tail = 6;
  protected readonly rims: Sprite[] = [];
  private readonly orb: Sprite;
  private fromX = 0;
  private fromY = 0;

  constructor(whales: PartAtlas, surge: PartAtlas) {
    super(whales);
    this.orb = surge.sprite("orb");
    this.trim.behind.scale.set(0.8);
    this.trim.front.scale.set(0.8);
    this.flow.addChild(this.trim.behind, this.orb, this.trim.front);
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

  protected pose(shot: DeepReadonly<ProjectileState>) {
    if (!shot.shot) this.view.y += DROP * (1 - this.launch.out);
    this.orb.tint = shot.tier === 4 ? 0xffdf9e : 0xffffff;
    const wobble = 0.09 * Math.sin(this.clock * 0.03 + this.seed * 6);
    this.orb.scale.set(0.25 * (1 + wobble), 0.25 * (1 - wobble));
  }
}
