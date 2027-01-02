import { wells, towers, pebble, wash, fluke } from "./finish";
import * as T from "three";
import { texture } from "./actor";
import medusa from "./medusa.png";

const tau = Math.PI * 2;
export function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!,
    a = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [p, v] of [
    [0, 1],
    [0.3, 0.65],
    [0.7, 0.13],
    [1, 0],
  ] as const)
    a.addColorStop(p, "rgba(255,255,255," + v + ")");
  g.fillStyle = a;
  g.fillRect(0, 0, 128, 128);
  return new T.CanvasTexture(c);
}
export const stations = [...wells, ...towers];
const vertexShader = `
varying vec2 q;
varying vec3 world;
void main(){q=uv;vec4 p=modelMatrix*vec4(position,1.);world=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`;
const water = `
uniform float clock;
uniform sampler2D lagoon;
varying vec2 q;
varying vec3 world;
void main(){
vec2 p=world.xz;
float t=clock*.33;
vec2 uv=p*.040+vec2(.5)+.003*vec2(sin(p.y*1.8+t),cos(p.x*1.1+t));
vec3 base=texture2D(lagoon,uv).rgb;
float foam=texture2D(lagoon,uv*1.65+vec2(t*.016,-t*.023)).g;
vec2 tile=p/3.+.5;
vec2 line=abs(fract(tile)-.5)/fwidth(tile);
float edge=1.-smoothstep(.35,1.35,min(line.x,line.y));
float pin=1.-smoothstep(.035,.06,length(fract(tile)-.5)*3.);
float rim=exp(-max(0.,min(30.-abs(p.x),19.-abs(p.y)))*1.45);
vec3 c=base*vec3(.93,1.62,1.29)+vec3(.002,.046,.057);
c+=vec3(.2,.74,.67)*(pow(foam,2.)*.88+edge*.074+pin*.37+rim*.42);
float port=0.;
${wells.map(([x, z, k]) => `port=max(port,1.-smoothstep(${(1.6 * k).toFixed(3)},${(1.87 * k).toFixed(3)},length(p-vec2(${x.toFixed(2)},${z.toFixed(2)}))));`).join("\n")}
gl_FragColor=vec4(c,mix(.56+.23*foam+.09*rim,.10,port));
#include <colorspace_fragment>
}`;
const shaft = `
varying vec2 q;
uniform float clock;
void main(){
float u=q.x+.025*sin(q.y*3.+clock*.42);
float band=.25+.75*abs(cos(u*6.283));
float fade=smoothstep(.0,.52,q.y)*(1.-smoothstep(.78,1.,q.y));
float streak=.82+.12*sin(u*25.+clock*.6)+.06*sin(u*110.);
gl_FragColor=vec4(1.,.96,.67,fade*band*streak*.061);
}`;

export class Reef {
  private time = { value: 0 };
  private updateFns: Array<(t: number, x: number, z: number) => void> = [];
  readonly glow = glowTexture();
  private batches = new Map<T.BufferGeometry, Map<T.Material, T.Matrix4[]>>();
  private materials = new Map<number, T.Material>();
  private box = new T.BoxGeometry();
  private tube = new T.CylinderGeometry(1, 1, 1, 24);
  private cone = new T.CylinderGeometry(0.8, 1, 1, 40);
  private rock = pebble();
  private pigment = wash(true);
  private brushed = wash(false);

  constructor(private scene: T.Scene) {}
  private solid(
    geo: T.BufferGeometry,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    ry = 0,
    rz = 0,
    lit = false,
  ) {
    const key = lit ? -color : color + (geo === this.rock ? 0x1000000 : 0);
    if (!this.materials.has(key))
      this.materials.set(
        key,
        lit
          ? new T.MeshBasicMaterial({ color })
          : new T.MeshStandardMaterial({
              color,
              metalness: geo === this.rock ? 0 : 0.13,
              roughness: 0.78,
              map: geo === this.rock ? this.pigment : this.brushed,
            }),
      );
    const mat = this.materials.get(key)!;
    if (!this.batches.has(geo)) this.batches.set(geo, new Map());
    const batch = this.batches.get(geo)!;
    if (!batch.has(mat)) batch.set(mat, []);
    batch
      .get(mat)!
      .push(
        new T.Matrix4().compose(
          new T.Vector3(x, y, z),
          new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)),
          new T.Vector3(w, h, d),
        ),
      );
  }
  private plane(
    tex: T.Texture,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    alpha = 1,
    order = 3,
    tint = 0xffffff,
  ) {
    const a = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({
        map: tex,
        color: tint,
        transparent: true,
        depthWrite: false,
        opacity: alpha,
        side: T.DoubleSide,
      }),
    );
    a.position.set(x, y, z);
    a.renderOrder = order;
    this.scene.add(a);
    return a;
  }
  private pool(x: number, z: number, w: number, h: number, c: number, opacity: number, shadow = false) {
    const m = this.plane(this.glow, x, 0.024, z, w, h, opacity, 4, c);
    m.rotation.x = -Math.PI / 2;
    if (!shadow) m.material.blending = T.AdditiveBlending;
    return m;
  }
  async init() {
    const scene = this.scene;
    scene.background = new T.Color(0x075274);
    scene.fog = new T.FogExp2(0x075374, 0.011);
    scene.add(new T.HemisphereLight(0xfff8e9, 0x60adc8, 1.95));
    const sun = new T.DirectionalLight(0xfff0d4, 2.35);
    sun.position.set(12, 22, 7);
    scene.add(sun);
    const ocean = new T.DirectionalLight(0x7fefff, 1.8);
    ocean.position.set(-9, 8, -9);
    scene.add(ocean);
    const [lagoon, whale, calf, school, coral, stone, jelly] = (await Promise.all(
      ["lagoon.png", "mother.webp", "calf.webp", "silver.webp", "fanCoral.webp", "shoalRock.webp", medusa].map(
        (s, i) => texture(i === 6 ? s : "/assets/aquarium/" + s),
      ),
    )) as [T.Texture, T.Texture, T.Texture, T.Texture, T.Texture, T.Texture, T.Texture];
    lagoon.wrapS = lagoon.wrapT = T.MirroredRepeatWrapping;
    const bed = new T.Mesh(
      new T.PlaneGeometry(190, 170),
      new T.MeshBasicMaterial({ map: lagoon, color: 0x5697b8 }),
    );
    bed.rotation.x = -Math.PI / 2;
    bed.position.y = -14;
    scene.add(bed);
    const glass = new T.Mesh(
      new T.PlaneGeometry(60, 38),
      new T.ShaderMaterial({
        vertexShader,
        fragmentShader: water,
        transparent: true,
        depthWrite: false,
        uniforms: { clock: this.time, lagoon: { value: lagoon } },
      }),
    );
    glass.rotation.x = -Math.PI / 2;
    glass.renderOrder = 2;
    scene.add(glass);
    let seed = 92;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const navy = 0x163657,
      steel = 0x5187a4,
      trim = 0x76adc2,
      gold = 0xffb456;
    for (let i = 0; i < 125; i++) {
      const x = rand() * 88 - 44,
        z = rand() * 72 - 42,
        k = 0.75 + rand() * 2.1;
      this.solid(
        this.rock,
        [0x104664, 0x175975, 0x256888][i % 3]!,
        x,
        -14,
        z,
        k,
        k * 0.45,
        k * 0.75,
        rand(),
        rand(),
      );
    }
    // 外框由独立上下梁、玻璃断面、甲板护角与立柱组成。
    for (const sign of [-1, 1])
      for (const alongX of [true, false]) {
        const at = (
          s: number,
          y: number,
          out: number,
          w: number,
          h: number,
          d: number,
          c: number,
          lit = false,
        ) => {
          const edge = sign * ((alongX ? 19 : 30) + out);
          this.solid(
            this.box,
            c,
            alongX ? s : edge,
            y,
            alongX ? edge : s,
            alongX ? w : d,
            h,
            alongX ? d : w,
            0,
            0,
            0,
            lit,
          );
        };
        const len = alongX ? 60 : 38;
        at(0, -0.15, 0, len + 0.45, 0.44, 0.84, navy);
        at(0, -1.68, 0, len + 0.45, 0.44, 0.93, navy);
        at(0, -1.45, 0.35, len, 0.09, 0.12, trim);
        at(0, 0.085, 0, len + 0.32, 0.08, 0.63, steel);
        at(0, 0.136, -0.34, len, 0.04, 0.065, 0x91edf1, true);
        const slice = new T.Mesh(
          new T.BoxGeometry(alongX ? len : 0.55, 1.22, alongX ? 0.55 : len),
          new T.MeshPhongMaterial({ color: 0x32ddf0, transparent: true, opacity: 0.52, shininess: 80 }),
        );
        slice.position.set(alongX ? 0 : sign * 30, -0.95, alongX ? sign * 19 : 0);
        slice.renderOrder = 3;
        scene.add(slice);
        for (let i = 0; i < len; i += 2) {
          const s = i - len / 2 + 1;
          at(s, -0.13, 0.43, 1.42, 0.09, 0.04, gold, true);
          at(s, 0.14, 0, 1.15, 0.032, 0.12, gold, true);
          at(s + 0.96, 0.14, 0, 0.052, 0.045, 0.71, navy);
          at(s, -0.11, 0.402, 1.59, 0.23, 0.073, steel);
          at(s, -1.25, 0.32, 1.69, 0.047, 0.06, 0x92e3ed, true);
          at(s + 1, -0.88, 0, 0.19, 1.8, 0.96, steel);
          if (i % 6 === 0) {
            const x = alongX ? s : sign * 30,
              z = alongX ? sign * 19 : s;
            this.solid(this.tube, navy, x, -7, z, 0.58, 13.5, 0.58);
            for (const y of [-1.9, -2.5, -5.9, -10.3]) this.solid(this.tube, steel, x, y, z, 0.74, 0.28, 0.74);
            this.solid(this.tube, gold, x, -2.23, z, 0.65, 0.12, 0.65, 0, 0, 0, true);
            for (const y of [-3.1, -6.34, -10.8]) {
              this.solid(this.tube, trim, x, y, z, 0.61, 0.08, 0.61);
              this.solid(this.tube, 0x58e3e6, x, y - 0.15, z, 0.61, 0.075, 0.61, 0, 0, 0, true);
            }
            this.solid(this.cone, steel, x, 0.32, z, 0.35, 0.64, 0.35);
            this.solid(this.tube, navy, x, 0.64, z, 0.32, 0.13, 0.32);
            this.solid(this.tube, trim, x, 0.87, z, 0.28, 0.05, 0.28);
            const bulb = this.plane(this.glow, x, 0.8, z, 1.24, 1.24, 0.44, 6, gold);
            bulb.material.blending = T.AdditiveBlending;
            this.solid(this.tube, gold, x, 0.77, z, 0.27, 0.16, 0.27, 0, 0, 0, true);
          }
        }
      }
    const hoop = new T.TorusGeometry(1, 0.045, 8, 56);
    for (const [i, [x, z, k]] of wells.entries()) {
      const ring = (r: number, y: number, c: number, lit = false) =>
        this.solid(hoop, c, x, y, z, r * k, r * k, 0.72, Math.PI / 2, 0, 0, lit);
      ring(1.79, -0.06, navy);
      ring(1.68, -0.05, steel);
      ring(1.57, -0.06, trim);
      ring(1.49, -0.07, 0x86fff9, true);
      ring(1.41, -1.63, steel);
      ring(1.37, -3.04, 0x42ceef, true);
      this.solid(this.tube, navy, x, -3.18, z, 1.56 * k, 0.23, 1.56 * k);
      const shell = new T.Mesh(
        new T.CylinderGeometry(1.48 * k, 1.38 * k, 3.04, 48, 1, true),
        new T.MeshPhongMaterial({
          transparent: true,
          opacity: 0.43,
          color: 0x267994,
          side: T.DoubleSide,
          depthWrite: false,
        }),
      );
      shell.position.set(x, -1.59, z);
      shell.renderOrder = 1;
      scene.add(shell);
      for (let j = 0; j < 16; j++) {
        const a = (j * tau) / 16,
          s = Math.sin(a) * k,
          c = Math.cos(a) * k;
        this.solid(
          this.box,
          j % 2 ? gold : 0x99faff,
          x + 1.705 * s,
          -0.024,
          z + 1.705 * c,
          j % 2 ? 0.29 : 0.08,
          0.032,
          0.067,
          0,
          a,
          0,
          true,
        );
        if (j % 2 === 0) this.solid(this.box, steel, x + 1.423 * s, -1.6, z + 1.423 * c, 0.082, 3.02, 0.084, 0, a);
      }
      const med = this.plane(jelly, x, -0.86, z + 0.28, 1.6 * k, 1.71 * k, 1, 1);
      med.rotation.x = -1.02;
      med.material.color.setRGB(1.7, 0.78, 1.2);
      med.material.fog = false;
      const halo = this.plane(this.glow, x, -1.32, z + 0.17, 3.23 * k, 3.1 * k, 0.86, 1, 0xff5bb3);
      halo.rotation.x = -1.08;
      halo.material.blending = T.AdditiveBlending;
      this.pool(x, z, 5.1 * k, 5.1 * k, 0xff529a, 0.36);
      this.updateFns.push((t) => {
        const f = Math.sin(t * 1.6 + i);
        med.position.y = -0.84 + 0.11 * f;
        med.scale.x = 1 + 0.056 * f;
        halo.material.opacity = 0.76 + 0.1 * f;
      });
      // 海床石簇位于井下方，隔着平台玻璃观察。
      for (let j = 0; j < 5; j++) {
        const a = j * 1.26 + i,
          dx = x + Math.cos(a) * 2.56,
          dz = z + Math.sin(a) * 2.48;
        this.solid(this.rock, j % 2 ? 0x548aa8 : 0x367990, dx, -3.31, dz, 0.71 + 0.14 * j, 0.58, 0.76, 0, a);
        if (j === 1) this.plane(stone, dx, -2.85, dz, 2.55, 1.45, 0.9, 1).rotation.x = -0.65;
      }
    }
    for (const [i, [x, z, k]] of towers.entries()) {
      const south = Math.abs(z) > 19;
      const dx = south ? 0 : Math.sign(x),
        dz = south ? Math.sign(z) : 0;
      this.solid(this.box, steel, x - dx * 2.2, -0.69, z - dz * 2.55, south ? 3.6 : 4.6, 0.72, south ? 4.6 : 3.6);
      this.solid(this.tube, navy, x, -0.46, z, 3.53, 0.73, 3.53);
      this.solid(this.tube, trim, x, -0.108, z, 3.42, 0.11, 3.42);
      this.solid(this.tube, steel, x, -0.04, z, 3.29, 0.08, 3.29);
      this.solid(this.tube, gold, x, -0.49, z, 3.55, 0.065, 3.55, 0, 0, 0, true);
      const disk = (y: number, r: number, h: number, c: number, lit = false, bevel = false) =>
        this.solid(bevel ? this.cone : this.tube, c, x, y * k, z, r * k, h * k, r * k, 0, 0, 0, lit);
      this.pool(x - 0.37 * k, z - 0.15, 5.7 * k, 4 * k, 0x021126, 0.93, true);
      this.pool(x, z + 1.28, 6.8 * k, 4.8 * k, 0xff538a, 0.48);
      disk(-4, 0.77, 8, navy);
      disk(-1.4, 1.34, 0.33, steel);
      disk(-0.88, 1.19, 0.1, gold, true);
      disk(0.1, 1.55, 0.27, navy);
      disk(0.27, 1.47, 0.14, trim);
      disk(0.46, 1.43, 0.33, steel, false, true);
      disk(0.635, 1.19, 0.11, navy);
      disk(0.7, 1.11, 0.066, 0x79efff, true);
      disk(0.74, 1.03, 0.025, 0x10425e);
      disk(0.76, 0.89, 0.035, 0x26b5ca);
      disk(0.79, 0.71, 0.038, 0x1c678e);
      disk(0.815, 0.39, 0.029, 0xfeacd3, true);
      for (const side of [-1, 1]) {
        const patch = this.plane(stone, x + side * 1.47 * k, 0.34 * k, z + 0.76 * k, 1.65 * k, 0.96 * k, 1, 8);
        patch.rotation.set(-0.53, side * 0.19, 0);
      }
      disk(3.48, 1.21, 0.22, navy);
      disk(3.64, 1.26, 0.19, steel);
      disk(3.82, 1.22, 0.23, steel, false, true);
      disk(3.96, 0.96, 0.07, trim);
      disk(4, 0.84, 0.08, navy);
      disk(4.045, 0.69, 0.05, 0x2e5575);
      disk(4.08, 0.32, 0.05, 0x75eff9, true);
      disk(4.109, 0.23, 0.03, navy);
      disk(3.38, 1.12, 0.05, 0x72f6fa, true);
      for (let j = 0; j < 10; j++) {
        const a = (j * tau) / 10,
          c = Math.cos(a),
          s = Math.sin(a);
        for (const h of [0.43, 3.64]) {
          const d = (h < 1 ? 1.32 : 1.26) * k;
          this.solid(this.box, navy, x + s * d, h * k, z + c * d, 0.59 * k, 0.18 * k, 0.09 * k, 0, a);
          this.solid(
            this.box,
            gold,
            x + s * (d + 0.054 * k),
            h * k,
            z + c * (d + 0.054 * k),
            0.46 * k,
            0.092 * k,
            0.045 * k,
            0,
            a,
            0,
            true,
          );
        }
        if (j === 2 || j === 5 || j === 8)
          this.solid(
            this.box,
            trim,
            x + s * 1.07 * k,
            2 * k,
            z + c * 1.07 * k,
            0.055 * k,
            2.78 * k,
            0.047 * k,
            0,
            a,
          );
      }
      const shell = new T.Mesh(
        new T.CylinderGeometry(1.094 * k, 1.094 * k, 2.68 * k, 48, 1, true),
        new T.MeshPhongMaterial({
          color: 0x65f5ff,
          transparent: true,
          opacity: 0.23,
          depthWrite: false,
          side: T.DoubleSide,
          specular: 0xbdfaff,
          shininess: 35,
        }),
      );
      shell.material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
          float fres=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
          float rim=smoothstep(.979,.999,abs(dot(normalize(normal.xz),normalize(vec2(.68,1.)))));
          diffuseColor.a=.13+.48*fres+.17*rim;
          outgoingLight+=vec3(.33,.85,.94)*(rim+fres);
          #include <opaque_fragment>
        `,
        );
      };
      shell.position.set(x, 2.04 * k, z);
      shell.renderOrder = 7;
      scene.add(shell);
      const light = this.plane(this.glow, x, 1.82 * k, z + 0.34 * k, 3.3 * k, 3.4 * k, 0.78, 5, 0xff7ac4);
      light.material.blending = T.AdditiveBlending;
      const med = this.plane(jelly, x, 1.96 * k, z + 0.62 * k, 1.59 * k, 1.72 * k, 1, 6);
      med.rotation.x = -0.85;
      med.material.fog = false;
      med.material.color.setRGB(1.63, 0.71, 1.04);
      if (i < 3) {
        const l = new T.PointLight(0xff5daa, 10 * k, 5 * k, 1.45);
        l.position.set(x, 1.6 * k, z + 0.43);
        scene.add(l);
      }
      this.updateFns.push((t) => {
        const s = Math.sin(t * 1.55 + i);
        med.position.y = (1.77 + s * 0.125) * k;
        med.scale.x = 1 + s * 0.05;
        light.material.opacity = 0.73 + 0.12 * s;
      });
      for (let j = 0; j < 7; j++) {
        const a = (j / 7) * tau + 0.3 * i,
          dx = x + Math.sin(a) * (1.4 + rand() * 1.15) * k,
          dz = z + Math.cos(a) * (1.4 + rand() * 0.52) * k;
        this.solid(
          this.rock,
          j % 2 ? 0x568ab2 : 0x82b5ce,
          dx,
          0.16 * k,
          dz,
          (0.47 + rand() * 0.5) * k,
          (0.26 + rand() * 0.37) * k,
          0.59 * k,
          0.28,
          a,
          0.14,
        );
        if (j % 2 === 1) {
          const h = (1.45 + rand() * 0.83) * k;
          const m = this.plane(
            j === 3 ? stone : coral,
            dx,
            h * 0.46 + 0.2,
            dz,
            h * (j === 3 ? 1.56 : 1),
            h,
            1,
            dz < z ? 4 : 8,
          );
          if (j === 3) m.position.x = x + (dx < x ? -1 : 1) * k * 1.78;
          m.rotation.set(-0.32, (rand() - 0.5) * 1.4, 0);
          this.updateFns.push((t) => {
            m.rotation.z = 0.046 * Math.sin(t * 1.6 + a);
          });
        }
        if (j % 2 === 0)
          for (let b = 0; b < 3; b++) {
            const leaf = new T.ConeGeometry(0.146 * k, (1.77 + rand()) * k, 5, 8);
            const pos = leaf.attributes.position!;
            for (let u = 0; u < pos.count; u++) {
              const y = pos.getY(u);
              pos.setX(u, pos.getX(u) + 0.17 * k * Math.sin((3.4 * y) / k + b));
            }
            leaf.computeVertexNormals();
            const blade = new T.Mesh(leaf, new T.MeshLambertMaterial({ color: b === 0 ? 0xafcf6c : 0x39a697 }));
            blade.position.set(dx + b * 0.12, 0.78 * k, dz);
            scene.add(blade);
            this.updateFns.push((t) => (blade.rotation.z = (b - 1) * 0.32 + 0.12 * Math.sin(t * 1.4 + a)));
          }
      }
    }
    // 两道观测拱，弧梁与半球舱体。
    for (const z of [-22.65, 24.45]) {
      const dome = new T.Mesh(
        new T.SphereGeometry(3.4, 36, 18, 0, tau, 0, Math.PI / 2),
        new T.MeshPhongMaterial({ transparent: true, opacity: 0.32, color: 0x57dbdb, depthWrite: false }),
      );
      dome.position.set(0, -0.5, z);
      scene.add(dome);
      for (const [radius, r, c] of [
        [3.63, 0.34, steel],
        [3.31, 0.065, gold],
        [3.97, 0.07, trim],
      ] as const) {
        const arch = new T.Mesh(
          new T.TorusGeometry(radius, r, 12, 52, Math.PI),
          c === gold
            ? new T.MeshBasicMaterial({ color: c })
            : new T.MeshStandardMaterial({ color: c, map: this.brushed, roughness: 0.66, metalness: 0.11 }),
        );
        arch.position.set(0, 0.1, z);
        scene.add(arch);
      }
      for (const h of [-0.48, -0.32]) {
        this.solid(this.tube, h === -0.48 ? navy : trim, 0, h, z, 3.46, 0.15, 3.46);
      }
      // 穹顶的两道交叉肋与嵌入舱面的观测窗。
      for (const yaw of [-0.83, 0.83]) {
        const rib = new T.Mesh(
          new T.TorusGeometry(3.41, 0.047, 8, 48, Math.PI),
          new T.MeshStandardMaterial({color: trim, map: this.brushed}),
        );
        rib.position.set(0, -0.5, z);
        rib.rotation.y = yaw;
        scene.add(rib);
      }
      for (const [r, h, color] of [[2.81,-0.23,navy],[2.66,-0.21,trim],[2.55,-0.19,steel],[1.88,-0.17,navy],[1.74,-0.15,0x2e929f],[1.49,-0.13,0x164565]] as const) {
        this.solid(this.tube, color, 0, h, z, r, 0.055, r);
      }
      for (let j = 0; j < 16; j++) {
        const a = tau * j / 16;
        this.solid(this.box, j%4 ? trim : gold, Math.sin(a)*2.22, -0.13, z+Math.cos(a)*2.22, 0.35,0.06,0.1,0,a,0,true);
      }
      const tail = fluke();
      const other = fluke().rotateY(Math.PI);
      for (const side of [-1, 1]) {
        this.solid(side < 0 ? other : tail, 0x7fcbdb, 0, 3.99, z - side * 0.1, 1, 1, 1);
        this.solid(side < 0 ? other : tail, 0x275d7b, 0, 4.04, z - side * 0.14, 0.86, 0.73, 1.55);
        this.solid(this.box, steel, side * 3.65, -0.49, z + (z > 0 ? -2.28 : 1.38), 1.19, 0.94, z > 0 ? 6.22 : 4.42);
        this.solid(this.tube, navy, side * 3.65, -6.48, z, 0.55, 12.4, 0.55);
        for (const h of [-0.98, -1.36, -3.6, -7.2])
          this.solid(
            this.tube,
            h === -1.36 ? gold : steel,
            side * 3.65,
            h,
            z,
            0.69,
            0.18,
            0.69,
            0,
            0,
            0,
            h === -1.36,
          );
        this.solid(this.tube, trim, side * 3.65, -0.13, z, 0.86, 0.23, 0.86);
        this.solid(this.tube, navy, side * 3.63, 0.21, z, 0.68, 1.1, 0.68);
        this.solid(this.tube, gold, side * 3.63, 0.61, z, 0.7, 0.08, 0.7, 0, 0, 0, true);
      }
      for (let j = 1; j < 18; j++) {
        const a = (Math.PI * j) / 18,
          x = 3.63 * Math.cos(a),
          y = 0.1 + 3.63 * Math.sin(a);
        this.solid(this.box, navy, x, y, z, 0.754, 0.065, 0.74, 0, 0, a);
        for (const d of [-1, 1]) {
          this.solid(this.box, trim, x, y, z + d * 0.324, 0.37, 0.45, 0.048, 0, 0, a);
          this.solid(this.box, navy, x, y, z + d * 0.355, 0.29, 0.37, 0.04, 0, 0, a);
          this.solid(this.box, j % 3 ? 0x8aeff3 : gold, x, y, z + d * 0.381, 0.19, 0.29, 0.03, 0, 0, a, true);
        }
      }
    }
    for (const [geo, materials] of this.batches)
      for (const [mat, list] of materials) {
        const m = new T.InstancedMesh(geo, mat, list.length);
        list.forEach((a, i) => m.setMatrixAt(i, a));
        scene.add(m);
      }
    this.batches.clear();
    const swim = (tex: T.Texture, x: number, y: number, z: number, width: number, speed: number, flip = false) => {
      const fish = this.plane(
        tex,
        x,
        y,
        z,
        width,
        (width * (tex.image as HTMLImageElement).height) / (tex.image as HTMLImageElement).width,
        tex === school ? 0.94 : 0.91,
        1,
        tex === school ? 0xc6faff : 0xb9ecfa,
      );
      fish.rotation.x = -0.76;
      fish.scale.x = flip ? -1 : 1;
      this.updateFns.push((t) => {
        fish.position.x = ((x + 120 - ((t * speed) % 80)) % 80) - 40;
        fish.position.y = y + 0.22 * Math.sin(t * 0.74 + x);
        fish.rotation.z = 0.05 * Math.sin(t * 0.61 + x);
      });
    };
    swim(whale, 4.1, -6.15, -0.98, 10.4, 0.35);
    swim(calf, 7.9, -5.62, -3.9, 4.1, 0.35, true);
    for (let i = 0; i < 11; i++)
      swim(
        school,
        i === 0 ? -4.7 : rand() * 65 - 32,
        -2 - rand() * 1.18,
        i === 0 ? -5.4 : rand() * 35 - 20,
        2.7 + rand(),
        0.49 + 0.23 * rand(),
      );
    for (const [x, z] of [
      [4.45, -8.3],
      [-23, -10],
      [25, 7],
      [-11, 14],
    ] as const) {
      for (let i = 0; i < 6; i++) {
        const beamRadius = 0.19 + rand() * 0.68;
        const beam = new T.Mesh(
          new T.CylinderGeometry(beamRadius * 0.65, beamRadius * 1.32, 22, 16, 1, true),
          new T.ShaderMaterial({
            vertexShader,
            fragmentShader: shaft,
            transparent: true,
            depthWrite: false,
            blending: T.AdditiveBlending,
            side: T.DoubleSide,
            uniforms: { clock: this.time },
          }),
        );
        beam.position.set(x + i * 0.86, 2.95, z - i * 0.18);
        beam.rotation.order = "ZXY";
        beam.rotation.x = -0.38;
        beam.renderOrder = 10;
        scene.add(beam);
        this.updateFns.push((t) => (beam.rotation.z = -0.66 + 0.026 * Math.sin(t * 0.52 + i * 0.25)));
      }
    }
    // The distant water column darkens toward the ocean floor.
    const oceanWall = new T.Mesh(
      new T.SphereGeometry(105, 36, 20),
      new T.ShaderMaterial({
        side: T.BackSide,
        vertexShader,
        depthWrite: false,
        fragmentShader: `
      varying vec3 world;
      void main(){
        float sky=smoothstep(-67.,20.,world.y);
        vec3 c=mix(vec3(.001,.011,.046),vec3(.014,.24,.31),sky);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
      }),
    );
    oceanWall.renderOrder = -2;
    scene.add(oceanWall);
    const arr = new Float32Array(570 * 3),
      geo = new T.BufferGeometry();
    const p = new T.BufferAttribute(arr, 3);
    geo.setAttribute("position", p);
    const dots = new T.Points(
      geo,
      new T.PointsMaterial({
        color: 0xbdfbff,
        map: this.glow,
        size: 0.132,
        opacity: 0.87,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    dots.renderOrder = 9;
    dots.frustumCulled = false;
    scene.add(dots);
    const init = Array.from({ length: 570 }, (_, i) => {
      const station = stations[i % stations.length]!,
        close = i < 220;
      return [
        close ? station[0] + (rand() - 0.5) * 1.28 : rand() * 64 - 32,
        rand(),
        close ? station[1] + (rand() - 0.5) * 1.32 : rand() * 42 - 21,
      ] as const;
    });
    this.updateFns.push((t) => {
      init.forEach(([x, a, z], i) =>
        p.setXYZ(
          i,
          x + 0.13 * Math.sin(t + i),
          i < 220
            ? (i % stations.length < wells.length ? -2.72 : 0.76) + ((a + t * 0.27) % 1) * 2.5
            : -3 + ((a + t * 0.06) % 1) * 10,
          z,
        ),
      );
      p.needsUpdate = true;
    });
  }
  step(t: number, x: number, z: number) {
    this.time.value = t;
    for (const f of this.updateFns) f(t, x, z);
  }
}
