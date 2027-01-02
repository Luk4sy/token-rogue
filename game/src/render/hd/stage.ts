import { Indicators } from "./indicators";
import * as T from "three";
import type { StageRenderer } from "../../contract/types";
import { Book } from "./actor";
import { Battle } from "./combat";
import { Reef } from "./reef";
import { Camera } from "../camera";
import { fitCamera, followView, look, pick, X, Z } from "./camera";

export interface HdStageOptions {
  /** 仅在 Vitest 无 WebGL 测试模式下挂载占位画布；真实浏览器（dev/prod）恒为 false */
  headlessTestMode?: boolean;
}

export function hdStage(options: HdStageOptions = {}): StageRenderer {
  const headlessTestMode = import.meta.env.DEV && import.meta.env.MODE === "test" &&
    typeof process !== "undefined" && process.env.VITEST === "true" && options.headlessTestMode !== false;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(34, 1, 0.12, 145);
  const tracker = new Camera();
  let arrows: Indicators | undefined;
  const book = new Book();
  let host: HTMLElement | undefined,
    gl: T.WebGLRenderer | undefined,
    fallbackCanvas: HTMLCanvasElement | undefined,
    observer: ResizeObserver | undefined,
    reef: Reef | undefined,
    battle: Battle | undefined;
  let t = 0,
    run = -1,
    destroyed = false,
    panel: HTMLElement | undefined;
  let yaw = 0,
    pitch = 45,
    radius = 25,
    focus = "follow";
  let width = 0, height = 0, dpr = 0;
  let baseFogDensity: number | undefined;
  const updateView = () => {
    if (import.meta.env.DEV && panel) {
      const [cx, cz]: [number, number] =
        focus === "tank" ? [-8, 23.5] : focus === "edge" ? [2, 22] : [X(tracker.x), Z(tracker.y)];
      look(camera, cx, cz, yaw, pitch, radius);
      return;
    }
    const distance = followView(camera, tracker);
    // 拉远时保持战斗平面上的雾浓度，避免竖屏看不清炮台。
    if (scene.fog instanceof T.FogExp2) {
      baseFogDensity ??= scene.fog.density;
      scene.fog.density = baseFogDensity * 25 / distance;
    }
  };
  const resize = () => {
    if (destroyed || !host || !gl) return;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h || (w === width && h === height && dpr === window.devicePixelRatio)) return;
    width = w;
    height = h;
    dpr = window.devicePixelRatio;
    gl.setDrawingBufferSize(w, h, fitCamera(camera, w, h, dpr));
    updateView();
    // 指示层可从同一画布读取 CSS 尺寸与缓冲尺寸，draw 共享更新后的相机。
    arrows?.resize(gl.domElement);
  };
  const drop = async (files: FileList | null) => {
    if (!files?.length || !panel) return;
    const out = panel.querySelector("output")!;
    try {
      out.textContent = "已替换 " + (await book.files(Array.from(files)));
    } catch (e) {
      out.textContent = String(e);
    }
  };
  function controls() {
    panel = document.createElement("aside");
    panel.style.cssText =
      "position:fixed;z-index:999;left:12px;bottom:48px;display:flex;align-items:center;gap:9px;max-width:calc(100vw - 24px);flex-wrap:wrap;padding:10px;background:#062435dc;color:#d6ffff;border-radius:12px;font:13px system-ui;pointer-events:auto";
    panel.innerHTML =
      '<select aria-label="观察点"><option value="follow">跟随</option><option value="tank">培养缸</option><option value="edge">南侧断面</option></select><label>环绕<input type=range min=-180 max=180 value=0></label><label>俯角<input type=range min=12 max=75 value=45></label><label>距离<input type=range min=9 max=36 value=25></label><label style="cursor:pointer;color:#ffda91">载入整帧图<input type=file hidden multiple accept=".png,.webp,.json"></label><output>本地 JSON + PNG</output><button>收起</button>';
    const ranges = panel.querySelectorAll("input");
    panel.oninput = () => {
      focus = panel!.querySelector("select")!.value;
      yaw = +ranges[0]!.value;
      pitch = +ranges[1]!.value;
      radius = +ranges[2]!.value;
    };
    ranges[3]!.onchange = () => void drop(ranges[3]!.files);
    panel.ondragover = (e) => e.preventDefault();
    panel.ondrop = (e) => {
      e.preventDefault();
      void drop(e.dataTransfer?.files ?? null);
    };
    const key = new URLSearchParams(location.search).get("view");
    if (key === "tank" || key === "edge") {
      focus = key;
      panel.querySelector("select")!.value = key;
      yaw = key === "tank" ? -34 : 35;
      pitch = 22;
      radius = key === "tank" ? 16 : 19;
      [yaw, pitch, radius].forEach((v, i) => (ranges[i]!.value = String(v)));
    }
    const toggle = panel.querySelector("button")!;
    toggle.onclick = () => {
      const small = toggle.textContent === "收起";
      for (const el of panel!.children) if (el !== toggle) (el as HTMLElement).hidden = small;
      toggle.textContent = small ? "检视" : "收起";
    };
    document.body.append(panel);
  }
  function release() {
    battle?.dispose();
    book.dispose();
    reef?.glow.dispose();
    scene.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Sprite) {
        if (o instanceof T.InstancedMesh) o.dispose();
        if (!(o instanceof T.Sprite)) o.geometry.dispose();
        o.material.map?.dispose();
        o.material.dispose();
      }
    });
    gl?.dispose();
    gl?.domElement.remove();
    fallbackCanvas?.remove();
    arrows?.view.remove();
  }
  return {
    async mount(target) {
      host = target;
      if (headlessTestMode) {
        fallbackCanvas = document.createElement("canvas");
        fallbackCanvas.dataset.testid = "pixi-stage";
        fallbackCanvas.style.cssText = "display:block;width:100%;height:100%";
        host.append(fallbackCanvas);
        return;
      }
      gl = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
      arrows = new Indicators();
      gl.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
      gl.domElement.dataset.testid = "pixi-stage";
      host.append(gl.domElement, arrows.view);
      resize();
      observer = new ResizeObserver(resize);
      observer.observe(host);
      window.addEventListener("resize", resize);
      reef = new Reef(scene);
      battle = new Battle(scene, book, reef.glow);
      await Promise.all([book.init(), reef.init(), battle.init()]);
      if (destroyed) {
        release();
        return;
      }
      // Load all default sheets before play, including the large legacy attack/dash atlas.
      for (const sheet of book.images.values()) gl.initTexture(sheet);
      if (import.meta.env.DEV && new URLSearchParams(location.search).has("inspect")) controls();
    },
    render(frame) {
      if (destroyed || !gl || !reef || !battle || !arrows) return;
      const { state: s, alpha } = frame;
      if (run !== s.runId) {
        run = s.runId;
        t = 0;
      }
      if (s.phase !== "paused") t += Math.min(70, frame.deltaMs) / 1000;
      const hero = {
        x: T.MathUtils.lerp(s.player.prevX, s.player.x, alpha),
        y: T.MathUtils.lerp(s.player.prevY, s.player.y, alpha),
      };
      tracker.update(frame, hero);
      updateView();
      const x = X(hero.x), z = Z(hero.y);
      reef.step(t, x, z);
      battle.draw(frame, t, x, z);
      gl.render(scene, camera);
      arrows.draw(frame, camera, focus === "follow");
    },
    toArena(x, y) {
      if (destroyed || !gl) return null;
      // 输入事件可能早于 ResizeObserver。
      resize();
      return pick(camera, gl.domElement.getBoundingClientRect(), x, y);
    },
    destroy() {
      destroyed = true;
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      panel?.remove();
      release();
    },
  };
}
