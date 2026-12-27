import { MeshPlane, type Texture } from "pixi.js";
export type SoftName = "hair_back" | "tail" | "skirt" | "ahoge";

// 网格根部固定，末端随惯性弯曲，并有一道从根传向梢的波。预计算各顶点权重，每帧只更新位置。
export class SoftPart extends MeshPlane {
  private readonly rest: Float32Array;
  private readonly weights: Float32Array;
  private readonly lags: Float32Array;
  constructor(
    texture: Texture,
    private part: SoftName,
  ) {
    super({ texture, verticesX: 9, verticesY: 7 });
    this.rest = this.geometry.positions.slice();
    this.lags = new Float32Array(this.rest.length / 2);
    this.weights = this.rest.map((_, i) => {
      const u = (Math.floor(i / 2) % 9) / 8,
        v = Math.floor(i / 18) / 6;
      const k = i >> 1;
      switch (part) {
        case "hair_back":
          this.lags[k] = 2.6 * u + 1.1 * v;
          return Math.min(1, Math.max(0, u - 0.35) ** 2 * 1.8 + v ** 3 * 0.68);
        case "tail":
          this.lags[k] = 1.1 * (1 - v + u);
          return ((1 - v + u) * 0.5) ** 2;
        case "skirt":
          this.lags[k] = 2.4 * u;
          return v ** 2 * (i % 2 ? (u - 0.5) * 2 : 1);
        case "ahoge":
          this.lags[k] = 1.8 * (1 - u);
          return (1 - u) ** 2;
      }
    });
  }

  /** twist 为肩的反向位移，只作用于上身；裙摆波只上下掀，不拉宽躯干。 */
  bend(dx: number, dy: number, wave = 0, phase = 0, twist = 0) {
    const vertices = this.geometry.positions;
    const skirt = this.part === "skirt";
    for (let i = 0; i < vertices.length; i += 2) {
      const k = i / 2;
      const w = this.weights[i]!;
      const ripple = wave * w * Math.sin(phase - this.lags[k]!);
      const top = twist && twist * (1 - Math.floor(k / 9) / 3);
      vertices[i] = this.rest[i]! + w * dx + top + (skirt ? 0 : ripple * 0.35);
      vertices[i + 1] = this.rest[i + 1]! + this.weights[i + 1]! * dy + ripple;
    }
    this.geometry.getBuffer("aPosition").update();
  }
}
