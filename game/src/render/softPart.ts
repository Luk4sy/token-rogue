import { MeshPlane, type Texture } from "pixi.js";
export type SoftName = "hair_back" | "tail" | "skirt" | "ahoge";

// 网格根部固定，末端随惯性弯曲。预计算各顶点权重，每帧只更新位置。
export class SoftPart extends MeshPlane {
  private readonly rest: Float32Array;
  private readonly weights: Float32Array;
  constructor(texture: Texture, part: SoftName) {
    super({ texture, verticesX: 9, verticesY: 7 });
    this.rest = this.geometry.positions.slice();
    this.weights = this.rest.map((_, i) => {
      const u = (Math.floor(i / 2) % 9) / 8,
        v = Math.floor(i / 18) / 6;
      switch (part) {
        case "hair_back":
          return Math.min(1, (u - 0.35) ** 2 * 1.8 + v ** 3 * 0.68);
        case "tail":
          return ((1 - v + u) * 0.5) ** 2;
        case "skirt":
          return v ** 2 * (i % 2 ? (u - 0.5) * 2 : 1);
        case "ahoge":
          return (1 - u) ** 2;
      }
    });
  }

  bend(dx: number, dy: number) {
    const vertices = this.geometry.positions;
    for (let i = 0; i < vertices.length; i++) {
      vertices[i] = this.rest[i]! + this.weights[i]! * (i % 2 ? dy : dx);
    }
    this.geometry.getBuffer("aPosition").update();
  }
}
