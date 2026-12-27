import { MeshPlane, Sprite, type Texture } from "pixi.js";

// 四张完整侧脸共用相同的发箍、下颌与颈部锚点，原画直接换表情。
export class Profile extends Sprite {
  constructor(private faces: Record<"calm" | "blink" | "shout" | "hit", Texture>) {
    super(faces.calm);
  }
  express(mouth: number, blink: number, hurting: boolean) {
    this.texture = hurting ? this.faces.hit : mouth > 0.35 ? this.faces.shout : blink > 0.5 ? this.faces.blink : this.faces.calm;
  }
}

// 俯冲原画中发梢、尾鳍与呆毛分区加权，保持脸和躯干不变。
export class Slide extends MeshPlane {
  private readonly base: Float32Array;
  constructor(texture: Texture) {
    super({ texture, verticesX: 33, verticesY: 17 });
    this.pivot.set(300, 195);
    this.base = this.geometry.positions.slice();
  }
  glide(clock: number, facing: number, tilt: number) {
    const beat = clock * 0.044;
    const v = this.geometry.positions;
    for (let i = 0; i < v.length; i += 2) {
      const x = this.base[i]!,
        y = this.base[i + 1]!;
      const tip = Math.max(0, 1 - y / 166) ** 2;
      const tail = Math.max(0, (x - 420) / 180) * tip;
      const hair = Math.max(0, 1 - Math.abs(x - 355) / 120) * tip;
      const curl = Math.max(0, 1 - Math.abs(x - 120) / 78) * Math.max(0, 1 - y / 70);
      v[i] = x + hair * 14 * Math.sin(beat) + tail * 18 * Math.cos(beat) + curl * 13 * Math.cos(beat);
      v[i + 1] =
        y + hair * 28 * Math.cos(beat - x * 0.012) + tail * 36 * Math.sin(beat - 0.8) + curl * 17 * Math.sin(beat);
    }
    this.geometry.getBuffer("aPosition").update();
    this.scale.set(0.22 * facing, 0.22 * (1 + 0.018 * Math.sin(beat)));
    this.rotation = Math.max(-0.61, Math.min(0.61, tilt));
    this.y = -3 + 1.6 * Math.cos(beat);
  }
}
