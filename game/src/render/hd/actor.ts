import * as T from "three";
import heroURL from "./hero.png";
import doc from "./hero.json";
import attackURL from "./dafeiyu-attack.png";
import attackDoc from "./dafeiyu-attack.json";
import dashURL from "./dafeiyu-dash.png";
import dashDoc from "./dafeiyu-dash.json";
import idleURL from "./dafeiyu-idle.png";
import idleDoc from "./dafeiyu-idle.json";
import runURL from "./dafeiyu-run.png";
import runDoc from "./dafeiyu-run.json";
import castURL from "./cast.png";
import cast from "./cast.json";

type Grid = {
  image: string;
  frameWidth: number;
  frameHeight: number;
  columns: number;
  rows: number;
  anchor: { x: number; y: number };
};
type Clip = Partial<Grid> & { start: number; count: number; fps: number; loop: boolean };
export type Sheet = Partial<Grid> & {
  version: number;
  character: string;
  facing: string;
  animations: Record<string, Clip>;
};
export function resolveClip(sheet: Sheet, name: string) {
  const a = sheet.animations[name];
  if (!a || sheet.version !== 1 || !["left", "right"].includes(sheet.facing))
    throw Error("需要 v1 正面朝左或朝右的整帧图集");
  const c = { ...sheet, ...a } as Grid & Clip;
  if (
    ![c.frameWidth, c.frameHeight, c.columns, c.rows, c.count].every((n) => Number.isInteger(n) && n > 0) ||
    !Number.isInteger(c.start) ||
    c.start < 0 ||
    c.start + c.count > c.columns * c.rows ||
    !(c.fps > 0) ||
    !c.image ||
    ![c.anchor?.x, c.anchor?.y].every((n) => n >= 0 && n <= 1)
  )
    throw Error("检查帧尺寸、数量和脚点 " + name);
  return c;
}
export function tile(c: Clip, t: number) {
  const n = Math.max(0, Math.floor(t * c.fps));
  return c.start + (c.loop ? n % c.count : Math.min(c.count - 1, n));
}
export async function texture(url: string) {
  const t = await new T.TextureLoader().loadAsync(url);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}
// Alpha > 100: baked idle spans 231 px of 296, soles 8 px below pivot.
// Match that visible size and contact line without changing supplied sheet coordinates.
const jimengScale = 231 / 296 / (283 / 320);
const jimengOffset = 8 / 296 / jimengScale;

export class Book {
  clips = new Map<string, { tex: T.Texture; grid: Grid & Clip; left: boolean }>();
  images = new Map<string, T.Texture>();
  async add(sheet: Sheet, resolve: (file: string) => string) {
    const list = Object.keys(sheet.animations).map((k) => ({ k, grid: resolveClip(sheet, k) }));
    if (!list.length) throw Error("清单没有动作");
    for (const { grid } of list) {
      const url = resolve(grid.image);
      if (!this.images.has(url)) this.images.set(url, await texture(url));
      const t = this.images.get(url)!;
      if (
        (t.image as HTMLImageElement).width < grid.frameWidth * grid.columns ||
        (t.image as HTMLImageElement).height < grid.frameHeight * grid.rows
      )
        throw Error("图片小于声明的行列");
    }
    for (const { grid, k } of list)
      this.clips.set(k, { grid, tex: this.images.get(resolve(grid.image))!, left: sheet.facing === "left" });
  }
  private linkStride(sheet: Sheet) {
    // Preserve phase while moving through a shot. Explicit hot-loaded poses still take priority.
    if (!sheet.animations.run) return;
    const stride = this.clips.get("run")!;
    for (const key of ["cast", "recover"]) if (!sheet.animations[key]) this.clips.set(key, stride);
  }
  async init() {
    await this.add(doc, () => heroURL);
    await Promise.all([
      this.add(attackDoc, () => attackURL),
      this.add(dashDoc, () => dashURL),
      this.add(runDoc, () => runURL),
      this.add(idleDoc, () => idleURL),
    ]);
    this.linkStride(runDoc);
    await this.add(
      {
        version: 1,
        character: "cast",
        facing: "right",
        image: "cast.png",
        frameWidth: 256,
        frameHeight: 256,
        columns: 8,
        rows: 4,
        anchor: { x: 0.5, y: 245 / 256 },
        animations: Object.fromEntries(
          Object.entries(cast).map(([key, [start]]) => [
            key,
            { start: start!, count: 1, fps: 1, loop: false },
          ]),
        ),
      },
      () => castURL,
    );
  }
  async files(files: File[]) {
    const json = files.find((f) => f.name.endsWith(".json"));
    if (!json) throw Error("请同时选择 JSON 与 PNG");
    const urls = new Map(files.map((f) => [f.name, URL.createObjectURL(f)]));
    try {
      const sheet = JSON.parse(await json.text()) as Sheet;
      await this.add(sheet, (name) => {
        const url = urls.get(name.split("/").pop()!);
        if (!url) throw Error("缺图 " + name);
        return url;
      });
      this.linkStride(sheet);
      const used = new Set(Array.from(this.clips.values(), (c) => c.tex));
      for (const [url, image] of this.images)
        if (!used.has(image)) {
          image.dispose();
          this.images.delete(url);
        }
      return Object.keys(sheet.animations).join("、");
    } finally {
      for (const url of urls.values()) URL.revokeObjectURL(url);
    }
  }
  dispose() {
    for (const t of this.images.values()) t.dispose();
  }
}
export class HD2DSpriteActor extends T.Sprite {
  private rect = { value: new T.Vector4() };
  private glow = { value: 0 };
  edge(level: number) {
    this.glow.value = level;
  }
  private uniforms = { white: { value: 0 } };
  constructor(private book: Book) {
    super(new T.SpriteMaterial({ transparent: true, depthWrite: false, alphaTest: 0.025, fog: false }));
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.castGlow = this.glow;
      shader.uniforms.flash = this.uniforms.white;
      shader.uniforms.tileRect = this.rect;
      shader.vertexShader =
        "uniform vec4 tileRect;\n" +
        shader.vertexShader.replace(
          "#include <uv_vertex>",
          "#include <uv_vertex>\nvMapUv=uv*tileRect.xy+tileRect.zw;",
        );
      shader.fragmentShader =
        "uniform vec4 tileRect; uniform float castGlow; uniform float flash;\n" +
        shader.fragmentShader.replace(
          "#include <map_fragment>",
          "diffuseColor*=texture2D(map,vMapUv,-.42);\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.),flash); if(castGlow>0.){vec2 stepUV=vec2(.004,.004)*abs(tileRect.xy);float a=min(min(texture2D(map,vMapUv+stepUV).a,texture2D(map,vMapUv-stepUV).a),min(texture2D(map,vMapUv+vec2(stepUV.x,-stepUV.y)).a,texture2D(map,vMapUv+vec2(-stepUV.x,stepUV.y)).a));diffuseColor.rgb+=vec3(.14,.82,1.)*castGlow*(1.-a);}",
        );
    };
    this.renderOrder = 20;
  }
  sample(name: string, t: number, h: number, right: boolean, white = 0, compression = 1, pink = 0) {
    const { tex, grid: g, left } = this.book.clips.get(name)!;
    this.material.map = tex;
    const n = tile(g, t),
      flip = left === right;
    const image = tex.image as HTMLImageElement;
    const u = g.frameWidth / image.width,
      v = g.frameHeight / image.height;
    this.rect.value.set(
      flip ? -u : u,
      v,
      ((n % g.columns) + Number(flip)) * u,
      1 - (Math.floor(n / g.columns) + 1) * v,
    );
    const calibrated = tex === this.book.images.get(runURL) || tex === this.book.images.get(idleURL);
    if (calibrated) h *= jimengScale;
    // Horizontal pose: match the head and eye size, never the full standing height.
    if (tex === this.book.images.get(dashURL)) h *= jimengScale * 1.4;
    // 3188: alpha silhouette 277–278px, planted feet about 7px left of idle.
    const attack = tex === this.book.images.get(attackURL);
    const size = attack ? 283 / 277.5 : 1;
    if (attack) h *= jimengScale * size;
    const pivot = g.anchor.x - (attack ? 7 / 320 : 0);
    const offset = attack ? jimengOffset / size : calibrated ? jimengOffset : 0;
    this.center.set(flip ? 1 - pivot : pivot, 1 - g.anchor.y + offset);
    this.scale.set((h * g.frameWidth) / g.frameHeight / Math.sqrt(compression), h * compression, 1);
    this.material.color.setRGB(1 + pink * 0.35, 1 - pink * 0.13, 1 + pink * 0.07);
    this.glow.value = 0;
    this.uniforms.white.value = white;
  }
  dispose() {
    this.material.dispose();
  }
}
