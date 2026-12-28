// Every surface is painted here at load time: no image files, no licences to track.
import * as THREE from 'three';
import { seeded } from '../core/court.js';

export const DISPLAY = '"Anybody Variable", "Arial Black", Arial, sans-serif';
export const PX = 200; // floor and wall texture density, pixels per metre

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}
export function toTexture(c, { srgb = true, repeat, anisotropy = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}
/** Display type at a chosen width: 50 is squashed, 150 stretched. */
export function setType(g, size, { width = 100, weight = 900 } = {}) {
  const names = [
    [50, 'ultra-condensed'],
    [62.5, 'extra-condensed'],
    [75, 'condensed'],
    [87.5, 'semi-condensed'],
    [100, 'normal'],
    [112.5, 'semi-expanded'],
    [125, 'expanded'],
    [150, 'extra-expanded'],
  ];
  const stretch = names.reduce((a, b) =>
    Math.abs(b[0] - width) < Math.abs(a[0] - width) ? b : a,
  )[1];
  g.font = `${weight} ${size}px ${DISPLAY}`;
  if ('fontStretch' in g) g.fontStretch = stretch;
}

export function floorTexture(theme) {
  const W = Math.round(6.4 * PX);
  const H = Math.round(9.75 * PX);
  const [c, g] = canvas(W, H);
  const rand = seeded(21);
  const base = new THREE.Color(theme.color);
  const hsl = base.getHSL({}, THREE.SRGBColorSpace);
  const tone = (l, s = 0) =>
    `hsl(${(hsl.h * 360).toFixed(1)} ${((hsl.s + s) * 100).toFixed(1)}% ${((hsl.l + l) * 100).toFixed(1)}%)`;
  g.fillStyle = tone(0);
  g.fillRect(0, 0, W, H);
  if (theme.type === 'wood') {
    const board = 19;
    for (let x = 0; x < W; x += board) {
      let y = -rand() * 420;
      while (y < H) {
        const len = 260 + rand() * 300;
        g.fillStyle = tone((rand() - 0.5) * 0.09, (rand() - 0.5) * 0.06);
        g.fillRect(x, y, board, len);
        g.strokeStyle = tone(-0.1);
        g.globalAlpha = 0.13;
        g.lineWidth = 1;
        for (let i = 0; i < 4; i++) {
          const gx = x + 2 + rand() * (board - 4);
          g.beginPath();
          g.moveTo(gx, y);
          g.bezierCurveTo(
            gx + rand() * 6 - 3,
            y + len * 0.3,
            gx + rand() * 6 - 3,
            y + len * 0.7,
            gx + rand() * 3 - 1.5,
            y + len,
          );
          g.stroke();
        }
        g.globalAlpha = 0.28;
        g.fillStyle = tone(-0.25);
        g.fillRect(x, y, board, 1.2);
        g.globalAlpha = 1;
        y += len;
      }
      g.globalAlpha = 0.2;
      g.fillStyle = tone(-0.25);
      g.fillRect(x, 0, 1, H);
      g.globalAlpha = 1;
    }
  } else {
    // Painted show-court floor: near flat, with a trace of the sprung panels.
    for (let y = 0; y < H; y += PX * 1.22) {
      g.fillStyle = tone(-0.035);
      g.fillRect(0, y, W, 1.6);
    }
    for (let x = 0; x < W; x += PX * 0.61) {
      g.globalAlpha = 0.5;
      g.fillStyle = tone(-0.03);
      g.fillRect(x, 0, 1.4, H);
      g.globalAlpha = 1;
    }
    if (theme.front) {
      g.fillStyle = theme.front;
      g.fillRect(0, 0, W, 5.49 * PX);
    }
  }
  // Wear where feet live: around the T and into the back corners.
  for (const [x, z, r] of [
    [3.2, 5.9, 1.7],
    [1.1, 8.2, 1.1],
    [5.3, 8.2, 1.1],
  ]) {
    const w = g.createRadialGradient(x * PX, z * PX, 0, x * PX, z * PX, r * PX);
    w.addColorStop(
      0,
      theme.type === 'wood' ? 'rgba(255,248,226,.16)' : 'rgba(255,255,255,.05)',
    );
    w.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = w;
    g.fillRect(0, 0, W, H);
  }
  if (theme.mark) {
    g.save();
    g.translate(W / 2, 3.1 * PX);
    g.globalAlpha = theme.markAlpha ?? 0.16;
    g.fillStyle = theme.markColor || '#000';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    setType(g, 0.92 * PX, { width: 150 });
    g.fillText(theme.mark, 0, 0);
    g.restore();
  }
  g.strokeStyle = theme.line;
  g.lineWidth = 0.05 * PX;
  g.lineCap = 'butt';
  const L = (...p) => {
    g.beginPath();
    p.forEach(([x, z], i) =>
      i ? g.lineTo(x * PX, z * PX) : g.moveTo(x * PX, z * PX),
    );
    g.stroke();
  };
  L([0, 5.49], [6.4, 5.49]);
  L([3.2, 5.49], [3.2, 9.75]);
  L([1.6, 5.49], [1.6, 7.09], [0, 7.09]);
  L([4.8, 5.49], [4.8, 7.09], [6.4, 7.09]);
  return toTexture(c, { anisotropy: 16 });
}

/** Front or side wall. Texture spans the wall; `lines` draws the squash markings. */
export function wallTexture({ w, h, color, scuffs = 0, front, theme, glass }) {
  const [c, g] = canvas(Math.round(w * PX), Math.round(h * PX));
  const rand = seeded(front ? 5 : 9);
  if (!glass) {
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 900; i++) {
      g.fillStyle =
        rand() > 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(60,50,30,.028)';
      const r = 10 + rand() * 70;
      g.beginPath();
      g.ellipse(
        rand() * c.width,
        rand() * c.height,
        r,
        r * 0.6,
        rand() * 3,
        0,
        7,
      );
      g.fill();
    }
  }
  // Years of ball marks, thickest at drive height.
  for (let i = 0; i < scuffs; i++) {
    const x = rand() * c.width;
    const y = c.height - (0.6 + Math.pow(rand(), 0.7) * 2.4) * PX;
    const r = 3 + rand() * 6;
    g.save();
    g.translate(x, y);
    g.rotate(rand() * 3);
    g.fillStyle = `rgba(25,24,22,${0.05 + rand() * 0.13})`;
    g.beginPath();
    g.ellipse(0, 0, r, r * (0.4 + rand() * 0.5), 0, 0, 7);
    g.fill();
    g.restore();
  }
  if (front) {
    const y = (m) => c.height - m * PX;
    if (theme.wallMark) {
      g.save();
      g.globalAlpha = theme.wallMarkAlpha ?? 0.9;
      g.fillStyle = theme.wallMarkColor || theme.line;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      setType(g, 0.78 * PX, { width: 150 });
      g.fillText(theme.wallMark, c.width / 2, y(3.32));
      if (theme.wallSub) {
        setType(g, 0.2 * PX, { width: 125, weight: 700 });
        g.fillText(theme.wallSub, c.width / 2, y(2.72));
      }
      g.restore();
    }
    g.fillStyle = theme.line;
    g.fillRect(0, y(1.83), c.width, 0.05 * PX);
    g.fillRect(0, y(4.62), c.width, 0.05 * PX);
  }
  return toTexture(c, { anisotropy: 16 });
}

export function brickTexture(color, mortar, repeat) {
  const [c, g] = canvas(512, 512);
  const rand = seeded(3);
  g.fillStyle = mortar;
  g.fillRect(0, 0, 512, 512);
  const base = new THREE.Color(color).getHSL({}, THREE.SRGBColorSpace);
  for (let row = 0; row < 16; row++)
    for (let col = -1; col < 9; col++) {
      g.fillStyle = `hsl(${base.h * 360 + rand() * 8 - 4} ${base.s * 100 + rand() * 8 - 4}% ${base.l * 100 + rand() * 9 - 4.5}%)`;
      g.fillRect(col * 64 + (row % 2) * 32 + 2, row * 32 + 2, 60, 28);
    }
  return toTexture(c, { repeat });
}
export function stoneTexture(color, repeat) {
  const [c, g] = canvas(512, 512);
  const rand = seeded(11);
  const base = new THREE.Color(color).getHSL({}, THREE.SRGBColorSpace);
  for (let row = 0; row < 4; row++)
    for (let col = -1; col < 3; col++) {
      const x = col * 256 + (row % 2) * 128;
      g.fillStyle = `hsl(${base.h * 360} ${base.s * 100}% ${base.l * 100 + rand() * 5 - 2.5}%)`;
      g.fillRect(x, row * 128, 256, 128);
      g.strokeStyle = 'rgba(40,30,20,.22)';
      g.lineWidth = 2;
      g.strokeRect(x, row * 128, 256, 128);
    }
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(50,35,20,.05)';
    g.fillRect(rand() * 512, rand() * 512, 2 + rand() * 5, 1 + rand() * 3);
  }
  return toTexture(c, { repeat });
}
/** Lit windows for a night skyline. */
export function towerTexture(tint) {
  const [c, g] = canvas(128, 256);
  const rand = seeded(8);
  g.fillStyle = '#05060d';
  g.fillRect(0, 0, 128, 256);
  for (let y = 4; y < 252; y += 9)
    for (let x = 4; x < 124; x += 10) {
      if (rand() < 0.52) continue;
      const warm = rand();
      g.globalAlpha = 0.35 + rand() * 0.65;
      g.fillStyle = warm > 0.6 ? '#ffd9a0' : warm > 0.25 ? tint : '#dfeaff';
      g.fillRect(x, y, 6, 5);
    }
  g.globalAlpha = 1;
  return toTexture(c, { repeat: [1, 1] });
}
export function skyTexture(stops) {
  const [c, g] = canvas(16, 512);
  const f = g.createLinearGradient(0, 0, 0, 512);
  for (const [at, color] of stops) f.addColorStop(at, color);
  g.fillStyle = f;
  g.fillRect(0, 0, 16, 512);
  return toTexture(c);
}
let glow;
export function glowTexture() {
  if (glow) return glow;
  const [c, g] = canvas(128, 128);
  const f = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  f.addColorStop(0, 'rgba(255,255,255,1)');
  f.addColorStop(0.18, 'rgba(255,255,255,.55)');
  f.addColorStop(0.45, 'rgba(255,255,255,.16)');
  f.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = f;
  g.fillRect(0, 0, 128, 128);
  glow = toTexture(c, { srgb: false });
  return glow;
}
export function signTexture(
  text,
  {
    w = 1024,
    h = 256,
    fg = '#fff',
    bg,
    size = 0.6,
    width = 125,
    weight = 900,
    sub,
    subSize = 0.18,
    border,
  } = {},
) {
  const [c, g] = canvas(w, h);
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  if (border) {
    g.strokeStyle = border;
    g.lineWidth = h * 0.05;
    g.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
  }
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let px = h * size;
  setType(g, px, { width, weight });
  while (g.measureText(text).width > w * 0.92 && px > 8) {
    px *= 0.94;
    setType(g, px, { width, weight });
  }
  g.fillText(text, w / 2, h * (sub ? 0.42 : 0.53));
  if (sub) {
    setType(g, h * subSize, { width: 100, weight: 600 });
    g.fillText(sub, w / 2, h * 0.8);
  }
  return toTexture(c);
}
/** Invented sponsors for the boards. All names are made up for this game. */
export const SPONSORS = [
  'RALLY',
  'DOUBLE YELLOW',
  'NICK & TIN',
  'LET CALL',
  'BOAST COFFEE',
  'GHOSTING CO.',
  'TIN CAN SODA',
  'HOT BALL RADIO',
];
export function boardTexture(bg, fg, accent, start = 0) {
  const [c, g] = canvas(2048, 128);
  g.fillStyle = bg;
  g.fillRect(0, 0, 2048, 128);
  g.textBaseline = 'middle';
  let x = 30;
  for (let i = start; x < 2048; i++) {
    const name = SPONSORS[i % SPONSORS.length];
    setType(g, 78, { width: i % 2 ? 75 : 150 });
    const w = g.measureText(name).width;
    if (x + w > 2040) break;
    g.fillStyle = i % 3 === 0 ? accent : fg;
    g.fillText(name, x, 68);
    x += w + 46;
    g.fillStyle = accent;
    for (const dx of [0, 20]) {
      g.beginPath();
      g.arc(x + dx, 64, 7, 0, 7);
      g.fill();
    }
    x += 66;
  }
  return toTexture(c, { repeat: [1, 1] });
}
