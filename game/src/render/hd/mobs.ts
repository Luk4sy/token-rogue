import * as T from "three";
// Round each shared housing by projecting bevel vertices onto the inset box.
function housing() {
  const g = new T.BoxGeometry(1, 1, 1, 3, 3, 3),
    p = g.getAttribute("position"),
    n = g.getAttribute("normal");
  const v = new T.Vector3(),
    a = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    a.copy(v)
      .clampScalar(-1 / 6, 1 / 6)
      .multiplyScalar(2.16);
    v.set(
      Math.abs(v.x) > 0.45 ? Math.sign(v.x) : 0,
      Math.abs(v.y) > 0.45 ? Math.sign(v.y) : 0,
      Math.abs(v.z) > 0.45 ? Math.sign(v.z) : 0,
    ).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    a.addScaledVector(v, 0.14);
    p.setXYZ(i, a.x, a.y, a.z);
  }
  return g;
}
import { texture } from "./actor";

const pi = Math.PI,
  ink = 0x20102f,
  navy = 0x393856,
  red = 0xe72550,
  orange = 0xff8522,
  lamp = 0xffdf74;
export const stridePhase = (clock: number, side: number, row: number) =>
  clock + ((side > 0 ? 1 : 0) + row) * pi;
export const recoil = (t: number) =>
  t < 0 || t >= 0.28
    ? 0
    : 0.146 * Math.sin(Math.min(pi / 2, t * 45)) * Math.exp(-Math.max(0, t - 0.035) * 18) * (1 - t / 0.28);
export const heading = (x: number, z: number) => Math.atan2(x, z);
const finish = `
#include <colorspace_fragment>
`;
// Shared flat-band metal and a second, normal-expanded back shell. Depth is local
// to the 3D scenery; flat telegraphs and the hero use explicit pass ordering.
function enamel(outline: boolean) {
  return new T.ShaderMaterial({
    transparent: true,
    side: outline ? T.BackSide : T.FrontSide,
    vertexShader: `
varying vec3 n,base;
void main(){
mat3 m=mat3(instanceMatrix);
vec3 norm=normalize(m*(normal/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]))));
n=normalMatrix*norm;
base=instanceColor;
vec4 p=instanceMatrix*vec4(position,1.);
p.xyz+=norm*${outline ? ".020" : "0."};
gl_Position=projectionMatrix*modelViewMatrix*p;}`,
    fragmentShader: `varying vec3 n,base;
void main(){
vec3 v=normalize(n);
float d=dot(v,normalize(vec3(-.54,.82,.43)));
float light=.36+.47*smoothstep(-.16,-.08,d)+.34*smoothstep(.46,.53,d);
float spec=.45*smoothstep(.94,.97,d)+.14*smoothstep(.66,.71,d)*(1.-smoothstep(.72,.76,d));
vec3 rgb=base*light+vec3(1.,.84,.75)*spec;
gl_FragColor=vec4(${outline ? "vec3(.013,.004,.031)" : "rgb"},1.);
${finish}
}`,
  });
}
// Atlas pixel rectangles use the original 512x640 mobs.png. No resampled face assets.
function portrait(jelly: boolean, atlas: T.Texture) {
  return new T.ShaderMaterial({
    transparent: true,
    uniforms: { atlas: { value: atlas } },
    vertexShader: `varying vec2 q;varying vec3 data;varying float rim;varying vec3 eye;
void main(){
data=instanceColor;
vec3 p=position;q=uv;rim=1.;
${
  jelly
    ? `
float y=p.y*.5+.5;
float wobble=sin(data.y+8.*p.y+3.*p.x)*(.013+.05*abs(data.z));
p.xz*=1.-.125*p.y+wobble;
p.x+=.022*sin(data.y*.45+4.*y)*y;
p.y=pow(y,1.44)*(1.+wobble*.46);
vec3 gaze=normalize(cameraPosition-instanceMatrix[3].xyz);
vec3 side=normalize(cross(vec3(0.,1.,0.),gaze));
vec3 local=vec3(dot(position,side),dot(position,cross(gaze,side)),dot(position,gaze));
q=vec2(.5+local.x*.46,.49+local.y*.46);
rim=local.z;
`
    : ""
}
eye=(modelViewMatrix*instanceMatrix*vec4(p,1.)).xyz;gl_Position=projectionMatrix*vec4(eye,1.);}`,
    fragmentShader: `
uniform sampler2D atlas;varying vec2 q;varying vec3 data;varying float rim;varying vec3 eye;
void main(){
vec4 rect=${jelly ? "data.x<.5?vec4(233,3,192,176):data.x<1.5?vec4(3,89,192,176):vec4(201,185,192,160)" : "data.x<.5?vec4(3,483,112,92):data.x<1.5?vec4(121,483,112,92):vec4(141,351,112,92)"};
vec2 coord=rect.xy+vec2(q.x,1.-q.y)*rect.zw;
vec4 c=texture2D(atlas,vec2(coord.x/512.,1.-coord.y/640.),-.48);
${
  jelly
    ? `
vec3 purple=mix(vec3(.16,.013,.42),vec3(.56,.16,.95),q.y);
c.rgb=mix(purple,c.rgb,smoothstep(.32,.95,c.a));
float facing=dot(normalize(cross(dFdx(eye),dFdy(eye))),normalize(-eye));float edge=smoothstep(.25,.355,facing);
c.rgb=mix(vec3(.023,.003,.072),c.rgb*(.85+.19*rim)+vec3(.26,.11,.51)*exp(-160.*pow(abs(facing-.37),2.)),edge);
for(int i=0;i<4;i++){
float k=float(i);
vec2 center=vec2(i%2==0?.155:.84,.26+.47*fract(.013*data.y+.31*k));
float d=length(q-center);
float rad=.021+.008*sin(k+data.y*.12);
c.rgb+=vec3(.41,.24,.54)*edge*(1.-smoothstep(.001,.006,abs(d-rad)));
}
c.a=1.-edge*.07;
`
    : "if(c.a<.32)discard;"
}
c.rgb=mix(c.rgb,vec3(1.),max(0.,data.z));
gl_FragColor=c;
${finish}
}`,
  });
}
class Batch {
  mesh: T.InstancedMesh;
  shell?: T.InstancedMesh;
  constructor(scene: T.Scene, g: T.BufferGeometry, m: T.Material, max: number, border?: T.Material) {
    const main = (this.mesh = new T.InstancedMesh(g, m, max));
    main.instanceMatrix.setUsage(T.DynamicDrawUsage);
    main.setColorAt(0, new T.Color());
    main.instanceColor!.setUsage(T.DynamicDrawUsage);
    main.count = 0;
    main.frustumCulled = false;
    main.renderOrder = 20;
    scene.add(main);
    if (border) {
      const b = (this.shell = new T.InstancedMesh(g, border, 1));
      b.instanceMatrix = main.instanceMatrix;
      b.instanceColor = main.instanceColor;
      b.count = 0;
      b.frustumCulled = false;
      b.renderOrder = 19.5;
      scene.add(b);
    }
  }
  put(matrix: T.Matrix4, color: T.Color) {
    const m = this.mesh;
    if (m.count >= m.instanceMatrix.count) return;
    const i = m.count++;
    m.setMatrixAt(i, matrix);
    m.setColorAt(i, color);
  }
  flush() {
    const m = this.mesh;
    if (this.shell) this.shell.count = m.count;
    if (!m.count) return;
    m.instanceMatrix.needsUpdate = true;
    m.instanceColor!.needsUpdate = true;
  }
}
const up = new T.Vector3(0, 1, 0);
export class MobStage {
  private all: Batch[] = [];
  private cube!: Batch;
  private ball!: Batch;
  private shaft!: Batch;
  private bell!: Batch;
  private ring!: Batch;
  private tube!: Batch;
  private window!: Batch;
  private slime!: Batch;
  private waves!: Batch;
  private atlas?: T.Texture;
  private root = new T.Object3D();
  private part = new T.Object3D();
  private world = new T.Matrix4();
  private tone = new T.Color();
  private axis = new T.Vector3();
  private white = 0;
  constructor(private scene: T.Scene) {}
  async init() {
    const atlas = (this.atlas = await texture("/assets/mobs/mobs.png"));
    const metal = enamel(false),
      outline = enamel(true);
    const add = (g: T.BufferGeometry, n: number, m: T.Material = metal, b = true) => {
      const a = new Batch(this.scene, g, m, n, b ? outline : undefined);
      this.all.push(a);
      return a;
    };
    this.cube = add(housing(), 2048);
    this.ball = add(new T.SphereGeometry(1, 10, 7), 1536);
    this.shaft = add(new T.CylinderGeometry(1, 1, 1, 8), 3072);
    this.tube = add(new T.CylinderGeometry(1, 1, 1, 18), 1024);
    this.bell = add(
      new T.LatheGeometry(
        [
          [0.105, -0.27],
          [0.15, -0.2],
          [0.175, -0.04],
          [0.25, 0.11],
          [0.35, 0.23],
          [0.35, 0.27],
          [0.29, 0.27],
          [0.23, 0.18],
          [0.13, 0.07],
          [0, 0.07],
        ].map(([x, y]) => new T.Vector2(x, y)),
        24,
      ),
      160,
    );
    this.ring = add(new T.TorusGeometry(1, 0.085, 7, 24), 768, metal, false);
    this.window = add(new T.PlaneGeometry(1, 1), 160, portrait(false, atlas), false);
    this.slime = add(new T.SphereGeometry(1, 40, 28), 160, portrait(true, atlas), false);
    this.waves = add(
      new T.TorusGeometry(1, 0.04, 5, 22),
      320,
      new T.MeshBasicMaterial({
        color: 0xffef9b,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        fog: false,
      }),
      false,
    );
  }
  dispose() {
    this.atlas?.dispose();
  }
  begin() {
    for (const a of this.all) a.mesh.count = 0;
  }
  end() {
    for (const a of this.all) a.flush();
  }
  private pivot(x: number, y: number, z: number, pitch = 0, yaw = 0, roll = 0) {
    const o = this.root;
    o.position.set(x, y, z);
    o.rotation.set(pitch, yaw, roll, "YXZ");
    o.updateMatrix();
  }
  private paint(batch: Batch, c: number) {
    this.part.updateMatrix();
    this.world.multiplyMatrices(this.root.matrix, this.part.matrix);
    if (c >= 0) this.tone.setHex(c).lerp(white, this.white);
    batch.put(this.world, this.tone);
  }
  private shape(
    b: Batch,
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    rz = 0,
  ) {
    const o = this.part;
    o.position.set(x, y, z);
    o.scale.set(w, h, d);
    o.rotation.set(rx, 0, rz);
    this.paint(b, c);
  }
  private rod(c: number, x: number, y: number, z: number, u: number, v: number, w: number, r: number) {
    const a = this.axis.set(u - x, v - y, w - z),
      o = this.part;
    o.scale.set(r, a.length(), r);
    o.position.set((x + u) / 2, (y + v) / 2, (z + w) / 2);
    o.quaternion.setFromUnitVectors(up, a.normalize());
    this.paint(this.shaft, c);
  }
  gel(
    x: number,
    z: number,
    t: number,
    id: number,
    hit: number,
    h: number,
    aim: number,
    rest: number,
    dx: number,
    dz: number,
  ) {
    const phase = t * 8 + id,
      shake = aim > 0 ? 0.017 * Math.sin(t * 95) * aim : 0;
    const wave = rest >= 0 ? Math.exp(-rest * 10) * Math.sin(rest * 33) : 0;
    const r = 0.745 / Math.sqrt(h);
    this.pivot(x + shake, 0, z);
    this.tone.setRGB(
      hit < 0.155 ? 2 : aim > 0 ? 1 : 0,
      t * 14 + id,
      hit < 0.055 ? 0.72 : hit < 0.18 ? -0.85 : -Math.abs(wave),
    );
    this.shape(this.slime, -1, 0, 0, 0, r * (1 + 0.09 * wave), 1.075 * h, r * 0.88);
    const m = this.slime.mesh.instanceMatrix.array,
      i = (this.slime.mesh.count - 1) * 16;
    m[i + 4] = dx * 0.079 + 0.09 * wave + 0.019 * Math.sin(phase);
    m[i + 6] = dz * 0.079;
  }
  bug(x: number, z: number, t: number, id: number, hit: number, near: boolean, dx: number, dz: number) {
    const ph = t * 23 + id,
      tilt = hit < 0.16 ? 0.21 * Math.cos(hit * 65) : 0;
    const height = 0.48 + 0.035 * Math.sin(2 * ph);
    this.white = hit < 0.048 ? 0.78 : 0;
    this.pivot(x, 0, z);
    for (let side = -1; side <= 1; side += 2)
      for (let k = 0; k < 3; k++) {
        const p = stridePhase(ph, side, k),
          a = 0.379 * side,
          b = (k - 1) * 0.157;
        const step = 0.105 * Math.cos(p),
          lift = 0.14 * Math.max(0, Math.sin(p));
        const u = a * 1.44 + dx * step * 0.55,
          v = height - 0.115 + lift * 0.3,
          w = b * 1.28 + dz * step * 0.55;
        const fx = side * (k === 1 ? 0.68 : 0.59) + step * dx,
          fz = b * 2.2 + step * dz;
        this.rod(red, a * 0.91, height - 0.15, b * 0.36, u, v, w, 0.055);
        this.rod(0x782244, u, v, w, fx, lift + 0.052, fz, 0.047);
        this.shape(this.ball, ink, u, v, w, 0.067, 0.067, 0.067);
        this.shape(this.ball, 0xfe4057, u, v + 0.02, w + 0.023, 0.049, 0.042, 0.046);
        this.shape(this.ball, navy, fx, lift + 0.042, fz, 0.057, 0.042, 0.067);
      }
    this.pivot(
      x + tilt * 0.34,
      height,
      z,
      -0.52 + dz * 0.12 + 0.053 * Math.sin(ph),
      dx * 0.31,
      -dx * 0.14 + tilt + 0.04 * Math.cos(ph),
    );
    if (hit < 0.16) this.shape(this.cube, 0x362044, -0.16 + tilt * 0.3, 0.093, -0.155, 0.91, 0.74, 0.095);
    this.shape(this.cube, 0x681239, 0, 0, 0, 0.892, 0.714, 0.226);
    this.shape(this.cube, red, 0, 0.24, 0, 0.897, 0.2, 0.23);
    this.tone.setRGB(hit < 0.155 ? 2 : near ? 1 : 0, 0, this.white);
    this.shape(this.window, -1, 0, 0, 0.121, 0.949, 0.78, 1);
  }
  turret(x: number, z: number, t: number, hit: number, fire: number, charge: number, angle: number) {
    const kick = recoil(fire),
      shake = fire < 0.13 ? 0.031 * Math.sin(fire * 98) : 0.012 * charge * Math.sin(t * 97);
    this.white = hit < 0.06 ? 0.77 : 0;
    const h = 0.447 - 0.105 * charge - 0.49 * kick + shake;
    this.pivot(x, 0, z);
    for (let i = 0; i < 4; i++) {
      const a = pi * 0.25 + i * pi * 0.5,
        u = Math.sin(a),
        v = Math.cos(a);
      this.rod(navy, 0.25 * u, h, 0.25 * v, 0.52 * u, h * 0.75, 0.52 * v, 0.087);
      this.rod(orange, 0.52 * u, h * 0.75, 0.52 * v, 0.646 * u, 0.1, 0.646 * v, 0.094);
      this.shape(this.ball, orange, 0.52 * u, h * 0.75, 0.52 * v, 0.113, 0.109, 0.113);
      this.shape(this.cube, ink, 0.646 * u, 0.074, 0.646 * v, 0.22, 0.14, 0.21);
      this.shape(this.cube, orange, 0.646 * u, 0.147, 0.646 * v, 0.195, 0.053, 0.19);
    }
    this.pivot(x, h, z, 0, 0, hit < 0.16 ? 0.14 * Math.cos(hit * 64) : shake);
    this.shape(this.tube, navy, 0, -0.067, 0, 0.449, 0.22, 0.449);
    this.shape(this.tube, 0x717195, 0, 0.039, 0, 0.4, 0.075, 0.4);
    this.shape(this.tube, ink, 0, 0.116, 0, 0.258, 0.14, 0.258);
    for (let i = 0; i < 8; i++) {
      const a = (i * pi) / 4,
        u = 0.439 * Math.sin(a),
        v = 0.439 * Math.cos(a);
      this.shape(this.ball, lamp, u, -0.049, v, 0.066, 0.049, 0.066);
    }
    this.pivot(x, h + 0.358, z, -0.095 + shake, angle, hit < 0.16 ? 0.19 * Math.cos(hit * 60) : 0);
    this.shape(this.cube, navy, 0, -0.137, 0, 0.256, 0.298, 0.317);
    this.shape(this.tube, orange, 0, 0, -0.18 - kick, 0.182, 0.438, 0.182, pi / 2);
    this.shape(this.tube, navy, 0, 0, -0.19 - kick, 0.213, 0.143, 0.213, pi / 2);
    this.shape(this.tube, navy, 0, 0, -0.4 - kick, 0.129, 0.045, 0.129, pi / 2);
    this.shape(this.tube, orange, 0, 0, -0.43 - kick, 0.079, 0.026, 0.079, pi / 2);
    this.shape(this.ring, ink, 0, 0, -0.081 - kick, 0.178, 0.178, 0.2);
    this.shape(this.bell, orange, 0, 0, 0.185 - kick, 1, 1, 1, pi / 2);
    this.shape(this.ring, ink, 0, 0, 0.445 - kick, 0.36, 0.36, 0.32);
    this.shape(this.ring, 0xffde8e, 0, 0, 0.374 - kick, 0.306, 0.306, 0.24);
    this.shape(this.ring, 0xffbf47, 0, 0, 0.45 - kick, 0.334, 0.334, 0.42);
    this.shape(this.tube, ink, 0, 0, 0.301 - kick, 0.207, 0.046, 0.207, pi / 2);
    this.shape(
      this.ball,
      charge > 0.6 || fire < 0.14 ? 0xffec78 : charge > 0.18 ? 0xff9336 : 0x776697,
      0,
      0,
      0.341 - kick,
      0.105,
      0.105,
      0.083,
    );
    this.shape(this.ball, 0xfff5cf, -0.033, 0.046, 0.413 - kick, 0.039, 0.04, 0.024);
    if (fire < 0.18)
      for (let j = 0; j < 2; j++) {
        const u = fire / 0.18 - j * 0.23;
        if (u < 0) continue;
        const r = 0.28 + u * 0.35;
        this.shape(this.waves, 0xffffff, 0, 0, 0.45 + u * 0.62, r, r, r);
      }
  }
}
const white = new T.Color(0xffffff);
