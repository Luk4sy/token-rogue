import { Profile, Slide, SLIDE_HEAD } from "./profile";
import { Running } from "./running";
import { SoftPart, type SoftName } from "./softPart";
import { Assets, Container, defaultFilterVert, Filter, GlProgram, Point, Rectangle, Sprite, Texture } from "pixi.js";
import { ARENA_HEIGHT, ARENA_WIDTH, type RenderFrame } from "../contract/types";
import { sampleStep } from "./gait";
import { FACE_FRONT, HeroMotion } from "./heroMotion";
import { hurtFlash } from "./hurtFlash";
import { cutReactions, Reactions, type ReactionAtlas } from "./reactions";

/** 侧身用到的图集零件。profile 只取脸的锚点。 */
const layers = ["hair_back", "tail", "leg_l", "arm_l", "arm_l_fist", "profile", "ahoge"] as const;
type Part = (typeof layers)[number];
type Region = { x: number; y: number; w: number; h: number; left: number; top: number; pivot: [number, number] };
type Atlas = Record<Part, Region>;
const SCALE = 110 / 1222;
/** 侧脸图里头部中心的位置，和趴滑整图取同一处。 */
const FACE_CENTER = { x: 150, y: 150 };

const mipmap = (texture: Texture) => {
  texture.source.autoGenerateMipmaps = true;
  texture.source.updateMipmaps();
};

export async function loadHero(base: string) {
  const image = (path: string) => Assets.load<Texture>(base + path + ".png");
  const [atlas, front, sheet, frontSheet, water, sides] = await Promise.all([
    Assets.load<Atlas>(base + "hero/hero.json"),
    Assets.load<ReactionAtlas>(base + "hero/reactions.json"),
    image("hero/hero"),
    image("hero/reactions"),
    Promise.all(["wave", "wake", "splash", "ring"].map((name) => image("water/" + name))),
    Promise.all(
      ["stand", "support", "bent", "calm", "blink", "shout", "hit", "surf"].map((name) => image("hero/" + name)),
    ),
  ]);
  for (const texture of [sheet, frontSheet, ...sides]) mipmap(texture);
  const cut = {} as Record<Part, Texture>;
  for (const name of layers) {
    const { left, top, w, h } = atlas[name];
    cut[name] = new Texture({ source: sheet.source, frame: new Rectangle(left, top, w, h) });
  }
  const frontParts = cutReactions(front, frontSheet.source);
  const [stand, support, bent, calm, blink, shout, hit, surf] = sides as [
    Texture, Texture, Texture, Texture, Texture, Texture, Texture, Texture,
  ];
  const [wave, wake, splash, ring] = water as [Texture, Texture, Texture, Texture];
  // Assets 持有共享原图。这里只释放本次挂载创建的子纹理。
  return {
    parts: { ...cut, stand, support, bent, calm, blink, shout, hit, surf },
    atlas,
    front,
    frontParts,
    wave,
    wake,
    splash,
    ring,
    destroy() {
      for (const tex of [...Object.values(cut), ...Object.values(frontParts)]) tex.destroy(false);
    },
  };
}

type Art = Awaited<ReturnType<typeof loadHero>>;

// 合成角色轮廓后再描边，关节交叠处不会出现白缝。采样间距为逻辑像素。
function outline() {
  return new Filter({
    resources: { flashUniforms: { uFlash: { value: 0, type: "f32" } } },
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
      uniform float uFlash;
      float edge(vec2 v) {
        return texture(uTexture,clamp(vTextureCoord+v*uInputSize.zw,uInputClamp.xy,uInputClamp.zw)).a;
      }
      void main(){
        vec4 c=texture(uTexture,vTextureCoord);
        vec2 px=uInputPixel.zw;
        vec3 around=texture(uTexture,vTextureCoord+vec2(px.x,0.)).rgb+texture(uTexture,vTextureCoord-vec2(px.x,0.)).rgb+texture(uTexture,vTextureCoord+vec2(0.,px.y)).rgb+texture(uTexture,vTextureCoord-vec2(0.,px.y)).rgb;
        c.rgb=clamp(c.rgb+mix(1.38,0.87,step(1.5,uInputPixel.x*uInputSize.z))*(c.rgb-around*.25)*smoothstep(.85,1.,c.a),vec3(0.),vec3(c.a));
        // 只换颜色不动透明度，外圈深色描边保持原样。
        c.rgb=mix(c.rgb,vec3(c.a),uFlash);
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
  readonly running: Running;
  readonly reactions: Reactions;
  /** 侧身骨骼、趴滑整图、正面三套，任何一帧只显示其中一个。 */
  readonly body = new Container();
  readonly slide: Slide;
  private readonly head = new Container();
  private readonly face: Profile;
  private readonly hair: SoftPart;
  private readonly tail: SoftPart;
  private readonly curl: SoftPart;
  private readonly water = new Container();
  private readonly wave: Sprite;
  private readonly wake: Sprite;
  private readonly rim = outline();
  private wasProne = false;
  private readonly carry = new Point();
  private readonly lastHead = new Point();
  private shown = 0;
  private rise = 1;
  private trail = 0;
  /** 翻身那一帧头的位置差，随后滑到位。 */
  private headCarry = 0;
  private headX = 0;
  private flip = 0;
  private clock = 0;

  constructor({ parts, atlas, front, frontParts, wave, wake }: Art) {
    this.running = new Running(parts);
    this.reactions = new Reactions(front, frontParts);
    this.slide = new Slide(parts.surf);
    const soft = (name: SoftName & Part) => {
      const mesh = new SoftPart(parts[name], name);
      const { x, y, pivot } = atlas[name];
      mesh.pivot.set((pivot[0] - x) / 2, (pivot[1] - y) / 2);
      mesh.scale.set(2);
      return mesh;
    };
    this.hair = soft("hair_back");
    this.tail = soft("tail");
    this.curl = soft("ahoge");
    this.curl.position.set(-126, atlas.ahoge.pivot[1] - 622);
    this.face = new Profile(parts);
    const { x, y, pivot } = atlas.profile;
    this.face.pivot.set((pivot[0] - x) / 2, (pivot[1] - y) / 2);
    this.face.scale.set(2);
    this.head.addChild(this.face, this.curl);
    for (const layer of [this.running.lower, this.running.view]) {
      layer.position.set(580, 855);
      layer.scale.set(1 / SCALE);
    }
    this.body.pivot.set(580, 831);
    this.body.addChild(this.hair, this.tail, this.running.lower, this.running.view, this.head);

    this.wave = new Sprite(wave);
    this.wake = new Sprite(wake);
    this.wave.anchor.set(0.5);
    this.wake.anchor.set(0.5);
    this.water.addChild(this.wake);
    const silhouette = new Container();
    silhouette.filters = [this.rim];
    silhouette.addChild(this.body, this.slide, this.reactions.view);
    this.view.addChild(this.water, this.wave, silhouette);
  }

  get bodyActive() {
    return this.body.visible;
  }

  destroy() {
    this.rim.destroy();
  }

  private reset() {
    this.running.reset();
    this.wasProne = false;
    this.carry.set(0, 0);
    this.lastHead.set(0, 0);
    this.rise = 1;
    this.shown = this.trail = this.headCarry = this.headX = this.flip = this.clock = 0;
  }

  update(frame: RenderFrame, x: number, y: number) {
    const m = this.motion;
    m.update(frame, x, y);
    if (m.fresh) this.reset();
    this.view.position.set(x, y);
    this.rim.resources.flashUniforms.uniforms.uFlash = hurtFlash(frame);
    const tilt = -0.6 * m.dashY * m.dashFacing;
    this.slide.visible = m.prone;
    this.reactions.view.visible = !this.slide.visible && m.frontal;
    this.body.visible = !this.slide.visible && !m.frontal;
    this.water.visible = this.wave.visible = m.slide > 0;
    if (m.slide > 0) this.splash(tilt);
    const lapse = Math.max(0, m.clock - this.shown);
    this.shown = m.clock;
    if (m.prone) {
      const rise = m.rise * m.rise * (3 - 2 * m.rise);
      // 压平时发尾落在后面，抬身时又被甩低，速度取自抬身的快慢。
      this.trail += ((lapse && (this.rise - rise) / lapse) * 34 - this.trail) * (1 - Math.exp(-lapse / 45));
      this.rise = rise;
      this.slide.glide(m.clock, m.dashFacing, tilt, rise, this.trail);
    } else if (m.frontal) this.react(x, y);
    else this.pose();
    if (!m.frontal) this.join(m.prone, lapse);
  }

  /** 侧身和趴滑互换的那一帧，头留在原处，差值随后滑掉。 */
  private join(prone: boolean, lapse: number) {
    const node = prone ? this.slide : this.body;
    if (prone !== this.wasProne) {
      const now = this.headAt(prone);
      const dx = this.lastHead.x - now.x,
        dy = this.lastHead.y - now.y;
      const keep = Math.min(1, 30 / Math.max(1, Math.hypot(dx, dy)));
      this.carry.set(dx * keep, dy * keep);
      this.wasProne = prone;
    } else {
      const fade = Math.exp(-lapse / 50);
      this.carry.set(this.carry.x * fade, this.carry.y * fade);
    }
    node.x += this.carry.x;
    node.y += this.carry.y;
    if (prone || this.motion.dive > 0) this.lastHead.copyFrom(this.headAt(prone));
  }

  private headAt(prone: boolean) {
    return prone ? this.view.toLocal(SLIDE_HEAD, this.slide) : this.view.toLocal(FACE_CENTER, this.face);
  }

  /** 水浪自腹部向运动方向延伸，纵向保留透视倾角，左右镜像不翻转水面。 */
  private splash(tilt: number) {
    const m = this.motion;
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

  private react(x: number, y: number) {
    const m = this.motion,
      r = this.reactions;
    r.update(m);
    // 以脚底为准压缩拉伸，离地时才整体抬高。贴边阵亡时顺势倒向场内。
    const feet = 34;
    const inside = m.pose === "death" ? Math.min(1, (m.age - FACE_FRONT) / 150) : 0;
    const safeX = Math.max(68, Math.min(ARENA_WIDTH - 68, x)) - x,
      safeY = Math.max(83, Math.min(ARENA_HEIGHT - 52, y)) - y;
    r.view.position.set(safeX * inside, safeY * inside + r.lift * SCALE + feet * (1 - r.scaleY));
    r.view.scale.set(SCALE * m.flip * r.scaleX, SCALE * r.scaleY);
    r.view.rotation = r.tilt * m.flip;
  }

  private pose() {
    const m = this.motion;
    const { stride, fire, flip, clock, dive } = m;
    const weight = m.run * m.run * (3 - 2 * m.run);
    const hip = this.running.draw(m, weight);
    const breath = Math.sin(clock * 0.0028) * (1 - m.run);
    const recoil = m.recoil.value;
    const hurt = m.hurt.value * m.knock * flip;
    const surf = Math.sin(clock * 0.045);
    const lean = m.ahead(m.lean),
      neck = m.ahead(m.neck);
    // 头比骨盆晚一点起伏，幅度也小一点，像顶在弹簧上。
    const nod = (sampleStep(stride - 0.04).hip * weight + m.crouch.value * 0.8 + dive * 5) * 8.6;

    const angle = -0.09 * lean + 0.05 * recoil + 0.22 * hurt - (1.4 + 0.06 * surf) * dive - 0.6 * m.dashY * Math.min(1, dive * 1.4);
    this.body.position.set(
      m.hurt.value * m.knock * 3 + breath * 1.5 - 11 * dive * flip,
      (63 + 17 * surf) * dive * SCALE + 34 * m.tuck.value,
    );
    this.body.rotation = angle * flip;
    this.body.scale.set(
      SCALE * flip * (1 - 0.125 * m.turn + 0.6 * m.tuck.value),
      SCALE * (1 + breath * 0.018 - 0.1 * dive + m.turn * 0.04 - m.tuck.value),
    );
    // 躯干前倾不带动脚，踩地的脚留在原处。
    this.running.lower.rotation = -angle * (1 - dive);

    const shift = 42 - 178 * neck + recoil * 30 + hurt * 60;
    const dt = Math.max(0, clock - this.clock);
    this.clock = clock;
    const swapped = this.flip !== 0 && this.flip !== flip;
    this.flip = flip;
    this.headCarry = swapped ? -this.headX - shift : this.headCarry * Math.exp(-dt / 45);
    this.headX = shift + this.headCarry;
    // 头先于身体转过去，后发跟着头的根部走。
    const gaze = m.look * flip;
    const glance = Math.max(0, 1 - Math.abs((clock % 5800) - 4300) / 500);
    this.head.position.set(580 + this.headX, 598 + nod + breath * 7);
    this.head.scale.x = gaze * (1 - 0.07 * m.turn);
    this.head.rotation =
      -angle * 0.45 +
      recoil * 0.11 +
      hurt * 0.12 +
      dive * 1.05 +
      gaze * (0.035 * Math.sin(m.wave + 0.9) * weight + 0.006 * m.crouch.value) +
      (m.pose === "idle" ? 0.11 * glance * glance : 0);

    // 转身和急停时发尾、尾巴由惯性甩过身后，再荡回来。
    const drift = m.ahead(m.hair, m.look),
      whip = m.ahead(m.tail);
    const root = 576 - 121 * neck + 216 * dive + this.headCarry - this.head.x;
    this.hair.position.set(this.head.x + gaze * root, 420 + nod * 0.9 + dive * 280);
    this.hair.scale.x = 2 * gaze;
    this.hair.rotation =
      dive * (1.39 + surf * 0.09) + gaze * (-0.24 - 0.42 * (drift - weight)) + breath * 0.048;
    this.hair.bend(
      drift * 34 + dive * 42,
      -drift * 42 + surf * dive * 42,
      8 + 20 * m.flutter,
      m.wave - 0.5,
    );
    this.tail.position.set(716 - 20 * dive, 905 + 100 * dive + hip * 9);
    this.tail.rotation =
      dive * (1.56 + 0.18 * Math.cos(clock * 0.045)) +
      breath * 0.12 +
      0.55 * (whip - weight) +
      0.1 * Math.sin(m.wave * 0.5 - 0.6) * m.flutter;
    this.tail.bend(whip * 20, -whip * 32 + dive * surf * 39, 9 + 17 * m.flutter, m.wave * 0.5 - 1.4);
    const spring = m.ahead(m.curl, m.look);
    this.curl.rotation = -0.25 * dive - gaze * this.hair.rotation * 0.65 * (1 - dive);
    this.curl.bend(
      spring * 13 + (spring - weight) * 16,
      spring * 19 + (spring - weight) * 22,
      5 + 9 * m.flutter,
      m.wave - 0.9,
    );
    this.face.express(Math.min(1, Math.max(dive * 2, fire * 1.5)), m.blinkAmount, m.hurting);
  }
}
