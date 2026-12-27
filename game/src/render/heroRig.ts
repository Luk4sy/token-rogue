import { Profile, Slide } from "./profile";
import { Running } from "./running";
import { SoftPart, type SoftName } from "./softPart";
import { Assets, Container, defaultFilterVert, Filter, GlProgram, Rectangle, Sprite, Texture } from "pixi.js";
import { ARENA_HEIGHT, ARENA_WIDTH, type RenderFrame } from "../contract/types";
import { HeroMotion } from "./heroMotion";

const layers = [
  "hair_back",
  "tail",
  "leg_l",
  "leg_r",
  "skirt",
  "torso",
  "arm_l",
  "arm_l_fist",
  "frill",
  "arm_r",
  "head",
  "profile",
  "dress",
  "eyes_closed",
  "eyes_hit",
  "eyes_happy",
  "eyes_dizzy",
  "eyes_win",
  "ahoge",
  "leg_sit",
  "cup",
  "dash",
] as const;
type Part = (typeof layers)[number];
type Region = { x: number; y: number; w: number; h: number; left: number; top: number; pivot: [number, number] };
type Atlas = Record<Part, Region>;
const SCALE = 110 / 1222;

export async function loadHero(base: string) {
  const [atlas, sheet, wave, wake, splash, ring, stand, support, bent, calm, blink, shout, surf] =
    await Promise.all([
      Assets.load<Atlas>(base + "hero/hero.json"),
      ...[
        "hero/hero",
        "water/wave",
        "water/wake",
        "water/splash",
        "water/ring",
        "hero/stand",
        "hero/support",
        "hero/bent",
        "hero/calm",
        "hero/blink",
        "hero/shout",
        "hero/surf",
      ].map((path) => Assets.load<Texture>(base + path + ".png")),
    ] as const);
  for (const texture of [stand!, support!, bent!, calm!, blink!, shout!, surf!]) {
    texture.source.autoGenerateMipmaps = true;
    texture.source.updateMipmaps();
  }
  const source = sheet!.source;
  source.autoGenerateMipmaps = true;
  source.updateMipmaps();
  const parts = {} as Record<Part, Texture>;
  for (const name of layers) {
    const { left, top, w, h } = atlas[name];
    parts[name] = new Texture({ source, frame: new Rectangle(left, top, w, h) });
  }
  // Assets 持有共享原图。这里只释放本次挂载创建的子纹理。
  return {
    parts: {
      ...parts,
      stand: stand!,
      support: support!,
      bent: bent!,
      calm: calm!,
      blink: blink!,
      shout: shout!,
      surf: surf!,
    },
    atlas,
    wave: wave!,
    wake: wake!,
    splash: splash!,
    ring: ring!,
    destroy() {
      for (const tex of Object.values(parts)) tex.destroy(false);
    },
  };
}

type Art = Awaited<ReturnType<typeof loadHero>>;

// 合成角色轮廓后再描边，关节交叠处不会出现白缝。采样间距为逻辑像素。
function outline() {
  return new Filter({
    resolution: "inherit",
    antialias: "on",
    padding: 4,
    glProgram: GlProgram.from({
      vertex: defaultFilterVert,
      fragment: `
      in vec2 vTextureCoord;
      out vec4 finalColor;
      uniform sampler2D uTexture;
      uniform highp vec4 uInputSize;
      uniform vec4 uInputClamp;
      uniform vec4 uInputPixel;
      float edge(vec2 v) {
        return texture(uTexture,clamp(vTextureCoord+v*uInputSize.zw,uInputClamp.xy,uInputClamp.zw)).a;
      }
      void main(){
        vec4 c=texture(uTexture,vTextureCoord);
        vec2 px=uInputPixel.zw;
        vec3 around=texture(uTexture,vTextureCoord+vec2(px.x,0.)).rgb+texture(uTexture,vTextureCoord-vec2(px.x,0.)).rgb+texture(uTexture,vTextureCoord+vec2(0.,px.y)).rgb+texture(uTexture,vTextureCoord-vec2(0.,px.y)).rgb;
        c.rgb=clamp(c.rgb+mix(1.38,0.87,step(1.5,uInputPixel.x*uInputSize.z))*(c.rgb-around*.25)*smoothstep(.85,1.,c.a),vec3(0.),vec3(c.a));
        float outer=0.,inner=0.;
        for(int i=0;i<8;i++){
          float a=float(i)*0.785398;
          vec2 v=vec2(cos(a),sin(a));
          inner=max(inner,edge(v*0.82));
          outer=max(outer,edge(v*1.72));
        }
        vec4 rim=mix(vec4(0.94,0.98,1.,1.),vec4(0.035,0.065,0.18,1.),inner);
        finalColor=c+rim*max(inner,outer)*(1.-c.a);
      }`,
    }),
  });
}

export class HeroRig {
  readonly view = new Container();
  readonly motion = new HeroMotion();
  private readonly body = new Container();
  private readonly head = new Container();
  private readonly face: Profile;
  private readonly slide: Slide;
  private readonly nodes = {} as Record<Part, Sprite>;
  private readonly soft = {} as Record<SoftName, SoftPart>;
  private readonly sitR: Sprite;
  private readonly water = new Container();
  private readonly wave: Sprite;
  private readonly wake: Sprite;

  private readonly rim = outline();

  readonly running: Running;
  constructor(art: Art) {
    this.running = new Running(art.parts);
    this.face = new Profile(art.parts);
    this.slide = new Slide(art.parts.surf);
    const silhouette = new Container();
    this.view.addChild(this.water, silhouette);
    silhouette.filters = [this.rim];
    silhouette.addChild(this.body, this.slide);
    for (const name of layers) {
      const m = art.atlas[name];
      if (name === "dress" || name === "dash") continue;
      if (name === "profile") {
        this.face.pivot.set((m.pivot[0] - m.x) / 2, (m.pivot[1] - m.y) / 2);
        this.face.scale.set(2);
        this.head.addChild(this.face);
        continue;
      }
      if (name === "skirt") this.body.addChild(this.running.lower);
      if (name === "hair_back" || name === "tail" || name === "skirt" || name === "ahoge") {
        const mesh = (this.soft[name] = new SoftPart(art.parts[name], name));
        mesh.pivot.set((m.pivot[0] - m.x) / 2, (m.pivot[1] - m.y) / 2);
        (name === "ahoge" ? this.head : this.body).addChild(mesh);

        continue;
      }
      const s = (this.nodes[name] = new Sprite(art.parts[name]));
      s.anchor.set((m.pivot[0] - m.x) / (2 * m.w), (m.pivot[1] - m.y) / (2 * m.h));
      s.scale.set(2);
      if (name === "head") {
        for (const layer of [this.running.lower, this.running.view]) {
          layer.position.set(580, 855);
          layer.scale.set(1 / SCALE);
        }
        this.body.addChild(this.running.view, this.head);
      }
      if (name === "head" || name.startsWith("eyes_")) {
        this.head.addChild(s);
        s.position.set(m.pivot[0] - 580, m.pivot[1] - 622);
      } else {
        this.body.addChild(s);
        s.position.set(...m.pivot);
      }
    }
    for (const [name, mesh] of Object.entries(this.soft)) {
      const [x, y] = art.atlas[name as SoftName].pivot;
      mesh.position.set(name === "ahoge" ? x - 580 : x, name === "ahoge" ? y - 622 : y);
      mesh.scale.set(2);
    }
    this.sitR = new Sprite(art.parts.leg_sit);
    this.sitR.anchor.copyFrom(this.nodes.leg_sit.anchor);
    this.sitR.scale.set(-2, 2);
    this.body.addChild(this.sitR);
    this.body.pivot.set(580, 831);
    this.wave = new Sprite(art.wave);
    this.wake = new Sprite(art.wake);
    this.water.addChild(this.wake);
    this.view.addChildAt(this.wave, 1);
    this.wave.anchor.set(0.5);
    this.wake.anchor.set(0.5);
  }

  get bodyActive() {
    return this.body.visible && this.running.view.visible;
  }

  destroy() {
    this.rim.destroy();
  }

  update(frame: RenderFrame, x: number, y: number) {
    const m = this.motion;
    m.update(frame);
    this.view.position.set(x, y);
    const tilt = -0.6 * m.dashY * m.dashFacing;
    this.slide.visible = m.dive >= 0.65;
    this.body.visible = !this.slide.visible;
    this.water.visible = this.wave.visible = m.slide > 0;
    if (m.slide > 0) {
      // 水浪自腹部向运动方向延伸，纵向保留透视倾角，左右镜像不翻转水面。
      const dir = Math.atan2(-m.dashY, Math.abs(m.dashX)) * m.dashFacing;
      const pitch = tilt * 0.91 + dir * 0.09;
      this.water.alpha = this.wave.alpha = m.slide * m.slide;
      const beat = Math.sin(m.clock * 0.043);
      this.water.rotation = this.wave.rotation = pitch;
      this.water.position.set(-11 * Math.sin(tilt), 11 * Math.cos(tilt));
      this.water.scale.x = m.dashFacing;
      this.wave.position.set(
        this.water.x - 51 * m.dashFacing * Math.cos(pitch),
        this.water.y - 51 * m.dashFacing * Math.sin(pitch),
      );
      this.wave.setSize(62 + beat * 5, 30 + beat * 4);
      this.wave.scale.x = Math.abs(this.wave.scale.x) * m.dashFacing;
      this.wake.position.set(63, 0);
      this.wake.setSize(100, 26);
    }
    if (this.slide.visible) {
      this.slide.glide(m.clock, m.dashFacing, tilt + 0.43 * (1 - m.dive) * m.dashFacing);
      return;
    }
    this.pose(x, y);
  }

  private pose(x: number, y: number) {
    const m = this.motion,
      n = this.nodes;
    const { age, stride, fire, flip, clock, pose } = m;
    const dead = pose === "death",
      win = pose === "victory",
      cheer = pose === "celebrate";
    const sit = dead ? Math.min(1, age / 380) : 0;
    const fall = sit * sit * (3 - 2 * sit);
    const seated = sit > 0.54;
    const hit = m.hit;
    const raise = cheer ? Math.min(1, age / 116, (520 - age) / 110) : win ? Math.min(1, age / 210) : 0;
    const lift = raise * raise * (3 - 2 * raise);
    const hop = cheer
      ? Math.sin((Math.PI * age) / 520) ** 1.6
      : win
        ? Math.sin(Math.min(1, age / 460) * Math.PI) * 0.68
        : 0;
    const weight = m.run * m.run * (3 - 2 * m.run);
    const profile = !dead && !win && !cheer;
    const side = Number(profile);
    const look = side;
    this.running.view.visible = this.running.lower.visible = profile;
    const hip = profile ? this.running.draw(m, weight) : 0;
    const w = m.run * (1 - side) * 0.2;
    n.torso.visible = n.frill.visible = this.soft.skirt.visible = n.arm_r.visible = !profile;
    this.face.visible = profile;
    n.head.visible = !profile;
    this.soft.hair_back.x = 580 - (4 + 121 * m.run) * look + 216 * m.dive;
    this.soft.hair_back.y = 420 + hip * 7 * side + m.dive * 280;
    this.soft.tail.y = 1020 - 115 * side + 100 * m.dive + hip * 9 * side;

    this.soft.ahoge.x = -16 - 110 * look;
    this.soft.hair_back.scale.x = 2;
    this.soft.tail.x = 580 + 196 - 60 * side - 20 * m.dive;
    this.soft.tail.scale.x = 2;
    const step = Math.sin(stride) * w,
      pass = Math.cos(stride) * w;
    const breath = dead ? 0 : Math.sin(clock * 0.0028) * (1 - m.run);
    const shot = Math.min(m.shotAge, 300);
    const recoil = Math.sin((shot - 50) * 0.044) * Math.exp(-Math.max(0, shot - 85) / 63) * fire;
    const squash = Math.cos(stride * 2) * w * 0.046;
    const surf = Math.sin(clock * 0.045);
    const angle =
      -0.086 * m.lean.value -
      (1.4 + 0.06 * surf + 0.6 * m.dashY) * m.dive -
      0.14 * w +
      hit * 0.36 * m.knockX * flip -
      0.07 * fall;
    const bob =
      (63 + 17 * surf) * m.dive - 32 * Math.abs(step) - hop * 154 + fall * 106 - 55 * Math.sin(sit * Math.PI);
    const edgeX = dead ? Math.max(66, Math.min(ARENA_WIDTH - 66, x)) - x : 0;
    const edgeY = dead ? Math.max(83, Math.min(ARENA_HEIGHT - 46, y)) - y : 0;
    this.body.position.set(
      edgeX + hit * 5 * m.knockX + breath * 1.5 - 11 * m.dive * flip,
      edgeY + bob * SCALE + hit * 5 * m.knockY,
    );
    this.body.rotation = angle * flip;
    this.body.scale.set(
      SCALE * flip * (1 + hit * 0.09 + squash - 0.125 * m.turn),
      SCALE * (1 + breath * 0.018 - hit * 0.1 - 0.08 * fall - 0.1 * m.dive - squash + m.turn * 0.04),
    );
    // 每条腿经过身体下方时收起后脚，支撑脚伸直。前后摆幅随步态混合。
    n.leg_l.visible = n.leg_r.visible = !seated && !profile;
    n.leg_sit.visible = this.sitR.visible = seated;
    const settle = Math.min(1, Math.max(0, (sit - 0.54) / 0.46));
    n.leg_sit.position.set(482, 906 + 42 * (1 - settle));
    this.sitR.position.set(660, 906 + 42 * (1 - settle));
    n.leg_sit.rotation = -0.41 * (1 - settle);
    this.sitR.rotation = 0.41 * (1 - settle);
    n.leg_l.scale.y = n.leg_r.scale.y = 2 + 0.26 * Math.abs(step);
    n.leg_l.x = 454 + 88 * w;
    n.leg_r.x = 692 - 88 * w;
    n.leg_l.y = 880 - 88 * Math.max(0, pass) - 70 * hop;
    n.leg_r.y = 880 - 88 * Math.max(0, -pass);
    n.leg_l.rotation = 0.72 * step + 0.24 * hop + 0.52 * hit;
    n.leg_r.rotation = -0.72 * step - 0.28 * hop + 0.32 * hit;
    this.soft.skirt.rotation = step * 0.064;
    this.soft.skirt.scale.set(2 + fall * 0.22, 2 - 0.38 * w - 0.23 * fall);
    const pivot = hip / SCALE;
    n.torso.y = 790 + pivot;
    this.soft.skirt.y = 790 + pivot;
    this.soft.skirt.x = 600;
    n.frill.y = 692 + pivot;
    n.torso.rotation = recoil * 0.11 + step * 0.04 + m.turn * 0.13;
    this.head.position.set(
      580 + recoil * 24 - (-42 + 178 * m.run - 44 * m.turn) * look,
      605 + hip * 7 - 7 * look + breath * 7 + Math.sin(stride * 2 + 0.6) * 12 * w + fall * 38,
    );
    this.head.rotation = -0.1 * m.turn - angle * 0.45 + recoil * 0.09 + hop * 0.12 - 0.2 * fall + hit * 0.28;
    this.soft.hair_back.rotation =
      m.dive * (1.39 + surf * 0.09) +
      -0.24 * side -
      0.18 * w +
      Math.sin(stride * 2 - 0.8) * w * 0.09 +
      breath * 0.048 +
      0.15 * fall;
    this.soft.tail.rotation =
      m.dive * (1.56 + 0.18 * Math.cos(clock * 0.045)) +
      Math.sin(stride - 0.8) * 0.32 * w +
      breath * 0.12 +
      fall * 0.66 -
      hop * 0.42;
    this.soft.ahoge.rotation = -0.25 * m.dive - this.soft.hair_back.rotation * 0.65 * (1 - m.dive) - 0.51 * fall;
    this.soft.ahoge.scale.x = 2 + fall * 1.4;
    this.soft.hair_back.bend(m.hair.value * 34 + m.dive * 42, -m.hair.value * 42 + surf * m.dive * 42);
    this.soft.tail.bend(m.tail.value * 34, -m.tail.value * 54 + m.dive * surf * 39);
    this.soft.skirt.bend(m.skirt.value * 22, -m.skirt.value * 18);
    this.soft.ahoge.bend(m.curl.value * 13, m.curl.value * 19 + fall * 65);
    this.head.rotation += m.turn * 0.2 + m.dive * 0.65;
    this.face.express(Math.min(1, Math.max(m.dive * 2, fire * 1.5, hit * 2)), m.blinkAmount);
    n.eyes_closed.visible = false;
    n.eyes_hit.visible = false;
    n.eyes_dizzy.visible = dead;
    n.eyes_happy.visible = cheer;
    n.eyes_win.visible = win;
    const open = fire > 0.26 || pose === "hit";
    n.arm_l.visible = !profile && open;
    n.arm_l_fist.visible = !profile && !open;
    const arm = open ? n.arm_l : n.arm_l_fist;
    let left = -1.02 - step * 0.59 + breath * 0.044,
      right = 0.23 - step * 0.82;
    if (dead) {
      left = -1.24;
      right = 0.46;
    }
    if (pose === "hit") {
      left += hit * 1.4;
      right -= hit;
    }
    if (cheer || win) {
      left += (0.54 + hop * 0.14 - left) * lift;
      right += (-1.28 - hop * 0.15 - right) * lift;
    }
    arm.rotation = left * (1 - fire) + (m.aim - angle + recoil * 0.13) * fire;
    arm.x = 432 + recoil * 26 + Math.max(0, 1 - shot / 55) * 44;
    arm.y = 692 + pivot - 24 * Math.abs(step);
    n.arm_r.y = 692 + pivot - 24 * Math.abs(step);
    const glance = Math.max(0, 1 - Math.abs((clock % 5800) - 4300) / 500);
    if (pose === "idle") this.head.rotation += 0.11 * glance * glance;
    const swing = Math.sin(stride * 2 * Math.PI) * m.turn;
    arm.rotation += swing * 0.86;
    n.arm_r.rotation = right + swing * 0.78;
    n.arm_r.x = 712 + 40 * lift;
    n.arm_r.scale.set(2 + lift * 0.42);
    arm.scale.set(2 + lift * 0.18);
    n.cup.visible = win;
    n.cup.scale.set(2 * (0.4 + 0.6 * lift));
    n.cup.alpha = lift;
    n.cup.position.set(432 - 260 * Math.cos(left), 698 - 260 * Math.sin(left));
    n.cup.rotation = -0.12 + hop * 0.14;
  }
}
