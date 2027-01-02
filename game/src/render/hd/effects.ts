import * as T from "three";

// 同一批图案供贴地光环、竖直屏障和弹体共用。
function paint(draw: (g: CanvasRenderingContext2D) => void, width = 256) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.translate(width / 2, 128);
  draw(g);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}
const tau = Math.PI * 2;
function polygon(g: CanvasRenderingContext2D, n: number, r: number, inner = r) {
  g.beginPath();
  for (let i = 0; i < 2 * n; i++) {
    const a = (i * Math.PI) / n,
      d = i % 2 ? inner : r;
    g.lineTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  g.closePath();
}
export function stamps() {
  return {
    glint: paint((g) => {
      polygon(g, 4, 110, 31);
      g.lineWidth = 14;
      g.strokeStyle = "#fff";
      g.stroke();
    }),
    cap: paint((g) => {
      g.beginPath();
      g.arc(0, 0, 122, -Math.PI / 2, Math.PI / 2);
      g.fillStyle = "#ff393e62";
      g.fill();
      g.lineWidth = 11;
      g.strokeStyle = "#ff5c42";
      g.stroke();
    }),
    hex: paint((g) => {
      polygon(g, 6, 120);
      g.fillStyle = "#09745c3a";
      g.fill();
      g.lineWidth = 10;
      g.strokeStyle = "#043242";
      g.stroke();
      g.lineWidth = 6;
      g.strokeStyle = "#76ffcf";
      g.stroke();
      polygon(g, 6, 102);
      g.setLineDash([32, 15]);
      g.strokeStyle = "#ebfff3";
      g.lineWidth = 3;
      g.stroke();
    }),
    rune: paint((g) => {
      for (let i = 0; i < 12; i++) {
        g.rotate(tau / 12);
        g.beginPath();
        g.arc(0, 0, 111, 0.03, 0.43);
        g.strokeStyle = "#ffffff";
        g.lineWidth = 5;
        g.stroke();
        g.fillStyle = "white";
        g.fillRect(90, -2, 12, 4);
      }
      polygon(g, 6, 85);
      g.stroke();
    }),
    honey: paint((g) => {
      const wash = g.createLinearGradient(0, -128, 0, 128);
      wash.addColorStop(0, "#e6ffff");
      wash.addColorStop(0.08, "#aafffbb5");
      wash.addColorStop(0.5, "#42c6ce71");
      wash.addColorStop(1, "#dcfffbeb");
      g.fillStyle = wash;
      g.fillRect(-512, -128, 1024, 256);
      for (let i = -8; i <= 8; i++)
        for (let j = -3; j <= 3; j++) {
          g.save();
          g.translate(i * 66, (j + Math.abs(i % 2) * 0.5) * 76.21);
          polygon(g, 6, 43);
          g.strokeStyle = "#cbffff";
          g.lineWidth = 3;
          g.stroke();
          if ((i + 3 * j) % 4 === 0) {
            g.fillStyle = "#ffffff45";
            g.fill();
          }
          g.restore();
        }
      g.fillStyle = "#fff";
      g.fillRect(-512, -128, 1024, 7);
      g.fillRect(-512, 118, 1024, 10);
    }, 1024),
    star: paint((g) => {
      polygon(g, 4, 113, 48);
      g.lineJoin = "round";
      g.strokeStyle = "#3b0e4e";
      g.lineWidth = 25;
      g.stroke();
      g.fillStyle = "#fff";
      g.fill();
      g.lineWidth = 11;
      g.strokeStyle = "#ff587b";
      g.stroke();
    }),
    shard: paint((g) => {
      polygon(g, 6, 110);
      g.strokeStyle = "#380529";
      g.lineWidth = 22;
      g.stroke();
      g.fillStyle = "#ff5961";
      g.fill();
      g.lineWidth = 9;
      g.strokeStyle = "#fff4ab";
      g.stroke();
      polygon(g, 6, 68);
      g.fillStyle = "#eeffce";
      g.fill();
    }),
    arc: paint((g) => {
      g.rotate(-1.1);
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.arc(0, 0, 118 - i * 13, 0, 2.6 - i * 0.3);
        g.arc(0, 0, 110 - i * 13, 2.6 - i * 0.3, 0, true);
        g.closePath();
        g.fillStyle = ["#ff4a32", "#ffbf46", "#fff8ac"][i]!;
        g.fill();
      }
    }),
    arrow: paint((g) => {
      g.beginPath();
      g.moveTo(-56, -95);
      g.lineTo(58, 0);
      g.lineTo(-56, 95);
      g.lineWidth = 64;
      g.strokeStyle = "#570e24";
      g.stroke();
      g.lineWidth = 35;
      g.strokeStyle = "white";
      g.stroke();
    }),
    beam: paint((g) => {
      const grad = g.createLinearGradient(0, -128, 0, 128);
      grad.addColorStop(0, "#ffffff00");
      grad.addColorStop(0.68, "#ffffff70");
      grad.addColorStop(1, "#fffffffa");
      g.fillStyle = grad;
      g.fillRect(-110, -128, 220, 256);
      g.fillStyle = "#ffffffbb";
      for (let i = -96; i < 100; i += 32) g.fillRect(i, Math.sin(i) * 58, 5, 200);
    }),
    danger: paint((g) => {
      g.beginPath();
      g.arc(0, 0, 120, 0, tau);
      g.strokeStyle = "#480323";
      g.lineWidth = 16;
      g.stroke();
      g.fillStyle = "#fd14322f";
      g.fill();
      g.lineWidth = 10;
      g.strokeStyle = "#ff463d";
      g.stroke();
      g.strokeStyle = "#fff4c1";
      g.lineWidth = 3;
      g.stroke();
      for (let i = 0; i < 8; i++) {
        g.rotate(tau / 8);
        g.beginPath();
        g.moveTo(95, 0);
        g.lineTo(112, -9);
        g.lineTo(112, 9);
        g.closePath();
        g.fillStyle = "#ffb55f";
        g.fill();
      }
    }),
  };
}
export function progressRing(scene: T.Scene) {
  const geometry = new T.RingGeometry(0.476, 0.5, 128, 1, Math.PI / 2);
  const m = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: T.DoubleSide,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 17;
  m.visible = false;
  scene.add(m);
  return m;
}
