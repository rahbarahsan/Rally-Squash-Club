// Seven places to play. Each is a court theme, a lighting plan and a set.
import * as THREE from 'three';
import { seeded } from '../core/court.js';
import { Crowd, endStand, stand } from './crowd.js';
import { Props } from './props.js';
import {
  boardTexture,
  brickTexture,
  canvas,
  signTexture,
  setType,
  skyTexture,
  stoneTexture,
  toTexture,
  towerTexture,
} from './textures.js';

const PI = Math.PI;
const lambert = (map, extra = {}) =>
  new THREE.MeshStandardMaterial({ map, roughness: 0.95, ...extra });

/** Raked seating with a fascia, plus the people in it. */
function bleachers(
  p,
  { side, x = 4.5, z0 = 0.4, z1 = 9.4, rows = 5, color, seat, rise = 0.42 },
) {
  const mid = (z0 + z1) / 2;
  const len = z1 - z0 + 1;
  for (let r = 0; r < rows; r++) {
    p.box(0.8, 0.26 + r * rise, len, color, [
      side * (x + r * 0.8),
      (0.26 + r * rise) / 2 - 0.15,
      mid,
    ]);
    p.box(0.36, 0.06, len - 0.3, seat, [
      side * (x + r * 0.8 + 0.1),
      0.2 + r * rise,
      mid,
    ]);
  }
}
function boards(set, { bg, fg, accent, x = 3.95, both = true, glow = 1.15 }) {
  const maps = [boardTexture(bg, fg, accent), boardTexture(bg, fg, accent, 3)];
  (both ? [-1, 1] : [1]).forEach((s, i) => {
    const map = maps[i];
    const m = new THREE.MeshBasicMaterial({ map });
    m.color.setScalar(glow);
    set.p.plane(9.4, 0.62, m, [s * x, 0.24, 4.9], {
      rot: [0, -s * PI * 0.5, 0],
      receive: false,
    });
    set.tick((t) => (map.offset.x = (t * 0.012 * (i ? -1 : 1)) % 1));
  });
}
function plant(
  p,
  x,
  z,
  { pot = '#274c40', leaf = ['#4d7a55', '#3a6547', '#5d8f5e'], size = 1 } = {},
) {
  const rand = seeded(Math.round((x * 31 + z * 17) * 100));
  p.tube(0.24 * size, 0.17 * size, 0.42 * size, pot, [x, 0.06 * size, z]);
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4;
    const lean = 0.25 + rand() * 0.55;
    p.ball(
      1,
      leaf[i % leaf.length],
      [
        x + Math.sin(a) * 0.2 * size,
        (0.55 + rand() * 0.5) * size,
        z + Math.cos(a) * 0.2 * size,
      ],
      {
        sides: 7,
        rows: 5,
        scale: [0.09 * size, 0.42 * size, 0.03 * size],
        rot: [Math.cos(a) * lean, a, -Math.sin(a) * lean],
      },
    );
  }
}
function pendant(
  p,
  x,
  y,
  z,
  {
    shade = '#22302c',
    color = '#ffdf9e',
    drop = 3,
    beam = 0.07,
    size = 0.34,
  } = {},
) {
  p.tube(0.012, 0.012, drop, '#1a1a1a', [x, y + drop / 2, z], { sides: 5 });
  p.tube(0.07, size, 0.26, shade, [x, y, z], { sides: 18, open: true });
  p.ball(0.1, color, [x, y - 0.1, z], { glow: 2.4 });
  p.halo(color, 1.7, [x, y - 0.12, z], 0.5);
  if (beam) p.beam(color, 1.7, y + 0.1, [x, y - 0.1, z], { opacity: beam });
}
function stars(count, radius) {
  const rand = seeded(12);
  const a = new Float32Array(count * 3);
  const c = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const t = rand() * PI * 2;
    const y = Math.pow(rand(), 1.4) * 0.95 + 0.02;
    const r = Math.sqrt(1 - y * y);
    a.set(
      [Math.cos(t) * r * radius, y * radius, Math.sin(t) * r * radius],
      i * 3,
    );
    const b = 0.35 + rand() * 0.9;
    c.set([b, b, b * 1.08], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a, 3));
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return new THREE.Points(
    g,
    new THREE.PointsMaterial({
      size: 1.7,
      sizeAttenuation: false,
      vertexColors: true,
      fog: false,
    }),
  );
}
function dome(stops, radius = 120) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 24, 16),
    new THREE.MeshBasicMaterial({
      map: skyTexture(stops),
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  m.renderOrder = -10;
  return m;
}
function ground(p, color, { size = 90, roughness = 0.9, y = -0.3 } = {}) {
  return p.plane(
    size,
    size,
    new THREE.MeshStandardMaterial({ color, roughness }),
    [0, y, 0],
    { rot: [-PI / 2, 0, 0] },
  );
}

const SETS = {
  cellar(s) {
    const { p } = s;
    ground(p, '#4b4136');
    const brick = brickTexture('#94573e', '#5d4334', [7, 3]);
    p.plane(26, 11, lambert(brick), [0, 4.6, -2.4]);
    for (const x of [-1, 1])
      p.plane(
        24,
        11,
        lambert(brickTexture('#7f4b37', '#523b2e', [6, 3])),
        [x * 8.4, 4.6, 7],
        { rot: [0, -x * PI * 0.5, 0] },
      );
    // The honours board every old club has.
    const [c, g] = canvas(1024, 640);
    g.fillStyle = '#3a2114';
    g.fillRect(0, 0, 1024, 640);
    g.strokeStyle = '#d9b25c';
    g.lineWidth = 10;
    g.strokeRect(26, 26, 972, 588);
    g.fillStyle = '#e4c06a';
    g.textAlign = 'center';
    setType(g, 62, { width: 125, weight: 800 });
    g.fillText('CLUB CHAMPIONS', 512, 110);
    setType(g, 36, { width: 100, weight: 500 });
    [
      '1961  R. TINDALL',
      '1974  M. APPLEWHITE',
      '1982  M. APPLEWHITE',
      '1988  M. APPLEWHITE',
      '1997  G. OYELARAN',
      '2009  P. LINDQVIST',
      '2021  D. MALHOTRA',
    ].forEach((t, i) => g.fillText(t, 512, 190 + i * 58));
    p.sign(toTexture(c), 2.9, 1.8, [-4.7, 5.5, -2.3]);
    p.sign(
      signTexture('COURT 3', { fg: '#f2e6c8', bg: '#7c2d22', size: 0.6 }),
      1.9,
      0.5,
      [4.3, 6.0, -2.3],
    );
    p.tube(0.46, 0.46, 0.08, '#efe6d2', [0, 6.15, -2.32], {
      rot: [PI / 2, 0, 0],
      sides: 28,
    });
    p.tube(0.5, 0.5, 0.05, '#2b1c14', [0, 6.15, -2.35], {
      rot: [PI / 2, 0, 0],
      sides: 28,
    });
    p.box(0.035, 0.3, 0.02, '#1d1512', [0, 6.27, -2.26]).box(
      0.24,
      0.035,
      0.02,
      '#1d1512',
      [0.1, 6.15, -2.26],
    );
    for (let i = 0; i < 3; i++)
      p.box(0.66, 0.5, 0.05, '#2b1c14', [2.2 + i * 0.86, 5.1, -2.3]).box(
        0.54,
        0.38,
        0.06,
        ['#b9a888', '#8b9a90', '#c2ad92'][i],
        [2.2 + i * 0.86, 5.1, -2.29],
      );
    for (const [y, r] of [
      [7.6, 0.11],
      [7.95, 0.07],
    ])
      p.bar(
        [-9, y, -1.6],
        [9, y, -1.6],
        r,
        y > 7.8 ? '#9b5a35' : '#5e564b',
      ).bar([-7.7, y, -2], [-7.7, y, 14], r, '#6b6153');
    for (const x of [-1, 1]) {
      pendant(p, x * 5.4, 4.6, 1.2);
      pendant(p, x * 5.4, 4.6, 6.4);
      p.box(0.5, 0.08, 4.4, '#8a6137', [x * 5.6, 0.36, 5.2]);
      for (const z of [3.3, 7.1])
        p.box(0.4, 0.62, 0.08, '#37302a', [x * 5.6, 0.02, z]);
    }
    for (let i = 0; i < 9; i++) {
      const z = 0.2 + i * 0.78;
      p.box(0.5, 1.9, 0.74, i % 3 ? '#47695c' : '#c9bfa2', [-7.95, 0.7, z]);
      p.box(0.02, 0.08, 0.3, '#20302a', [-7.69, 1.35, z]);
    }
    p.box(0.9, 2.1, 1.1, '#b8322e', [7.7, 0.75, 1.4]).box(
      0.04,
      1.3,
      0.72,
      '#fff3d0',
      [7.24, 0.95, 1.3],
      { glow: 1.5 },
    );
    p.box(0.5, 0.3, 0.8, '#2c4a66', [5.55, 0.55, 6.2]).box(
      0.44,
      0.26,
      0.7,
      '#d9674a',
      [-5.6, 0.54, 4.1],
    );
    s.crowd(
      [
        ...stand({
          x: 5.6,
          z0: 3.9,
          z1: 6.9,
          rows: 1,
          side: 1,
          y: 0.28,
          gap: 0.82,
        }),
        ...stand({
          x: 5.6,
          z0: 4.9,
          z1: 7.1,
          rows: 1,
          side: -1,
          y: 0.28,
          gap: 0.82,
        }),
      ],
      { fill: 0.8 },
    );
  },
  riverside(s) {
    const { p } = s;
    s.group.add(
      dome([
        [0, '#6fb6e8'],
        [0.45, '#bfe2f3'],
        [0.52, '#eaf5ee'],
        [1, '#cfe3d6'],
      ]),
    );
    ground(p, '#7fa3ab');
    // A glazed end wall looking on to trees.
    p.plane(
      80,
      40,
      new THREE.MeshStandardMaterial({ color: '#7fb06f', roughness: 1 }),
      [0, -0.6, -25],
      { rot: [-PI / 2, 0, 0] },
    );
    for (let i = 0; i < 90; i++) {
      const r = seeded(i + 40);
      const z = -8 - r() * 14;
      const x = -22 + r() * 44;
      const k = 0.7 + r() * 0.8;
      p.tube(0.12 * k, 0.16 * k, 1.6 * k, '#7a5a3c', [x, 0.2 * k, z], {
        sides: 6,
      });
      for (let j = 0; j < 3; j++)
        p.ball(
          1,
          ['#5f9a5c', '#79b06a', '#4c8453', '#93c07d'][(i + j) % 4],
          [x + (r() - 0.5) * k, (1.5 + j * 0.5) * k, z + (r() - 0.5) * k],
          { scale: (1.05 - j * 0.2) * k, sides: 8, rows: 6 },
        );
    }
    for (let x = -13; x <= 13; x += 2.6)
      p.box(0.12, 9, 0.16, '#f5f8f7', [x, 4.3, -5]);
    for (const y of [0.1, 3, 6, 8.6])
      p.box(27, 0.12, 0.16, '#f5f8f7', [0, y, -5]);
    p.plane(
      27,
      9,
      new THREE.MeshBasicMaterial({
        color: '#dff2f7',
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      }),
      [0, 4.3, -5.05],
      { receive: false },
    );
    for (const z of [-3.4, 1.2, 5.8, 10.4]) {
      p.bar([-13, 8.6, z], [13, 8.6, z], 0.09, '#eef3f2').bar(
        [-13, 7.7, z],
        [13, 7.7, z],
        0.06,
        '#eef3f2',
      );
      for (let x = -13; x < 13; x += 1.3)
        p.bar([x, 7.7, z], [x + 0.65, 8.6, z], 0.035, '#eef3f2', {
          sides: 5,
        }).bar([x + 0.65, 8.6, z], [x + 1.3, 7.7, z], 0.035, '#eef3f2', {
          sides: 5,
        });
    }
    // The pool next door.
    p.box(9, 0.22, 17, '#d5dfdc', [10.4, -0.28, 5]);
    const water = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader:
        'varying vec2 vP; void main(){ vP=(modelMatrix*vec4(position,1.)).xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform float uTime; varying vec2 vP;
        void main(){ vec2 q=vP*1.6; float w=0.; for(int i=0;i<4;i++){ q+=vec2(sin(q.y*1.3+uTime*.7),cos(q.x*1.1+uTime*.6)); w+=abs(.12/sin(q.x+q.y)); }
          vec3 c=mix(vec3(.1,.55,.66),vec3(.42,.86,.9),clamp(w*.32,0.,1.)); gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`,
    });
    p.plane(7, 15, water, [10.8, -0.12, 5], {
      rot: [-PI / 2, 0, 0],
      receive: false,
    });
    s.tick((t) => (water.uniforms.uTime.value = t));
    for (const x of [9, 10.8, 12.6])
      for (let z = -2; z < 12.4; z += 0.32)
        p.ball(
          0.055,
          Math.floor(z / 0.96) % 2 ? '#e2574c' : '#f7f7f2',
          [x, -0.09, z],
          { sides: 6, rows: 4 },
        );
    for (const z of [2.2, 2.9])
      p.bar([6.5, -0.2, z], [6.9, 1.9, z], 0.035, '#e9eef0');
    p.box(0.6, 0.08, 0.7, '#e2574c', [6.75, 1.35, 2.55]).box(
      0.08,
      0.6,
      0.7,
      '#e2574c',
      [7.05, 1.7, 2.55],
    );
    bleachers(p, { side: -1, rows: 4, color: '#5f8a96', seat: '#f0c24b' });
    p.sign(
      signTexture('RIVERSIDE LEISURE CENTRE', {
        w: 2048,
        fg: '#1f5f84',
        bg: '#f7faf9',
        size: 0.5,
        width: 125,
      }),
      6.2,
      0.78,
      [0, 5.75, -1.2],
    );
    p.box(6.3, 0.88, 0.06, '#1f5f84', [0, 5.75, -1.25]);
    for (const [x, z] of [
      [-4.2, -1.4],
      [4.3, -1.3],
      [5.2, 10.6],
    ])
      plant(p, x, z, { pot: '#f2f2ec', size: 1.35 });
    s.crowd(stand({ x: 4.5, z0: 0.6, z1: 9.2, rows: 4, side: -1, y: 0.2 }), {
      fill: 0.5,
    });
  },
  club(s) {
    const { p } = s;
    ground(p, '#1d3b34', { roughness: 0.6 });
    for (let x = -12; x <= 12; x += 0.34)
      p.box(0.16, 9, 0.12, x % 0.68 ? '#8a6540' : '#7a5836', [x, 4.2, -3.2]);
    p.box(26, 9.4, 0.1, '#16302a', [0, 4.2, -3.35]);
    for (const x of [-1, 1]) p.box(0.1, 9, 22, '#1a3a32', [x * 11, 4.2, 6]);
    p.sign(
      signTexture('RALLY', { fg: '#e9ff9c', size: 0.86, width: 150 }),
      4.4,
      1.1,
      [0, 6.15, -3.05],
      [0, 0, 0],
      1.7,
    );
    p.halo('#d5fa68', 6.5, [0, 6.15, -2.7], 0.32);
    for (const dx of [2.62, 3.02])
      p.ball(0.13, '#ffd84a', [dx, 6.13, -3], { glow: 2.2 });
    // The bar.
    p.box(1, 1.12, 5.2, '#2d5648', [-7.4, 0.25, 3.4]).box(
      1.25,
      0.09,
      5.5,
      '#d9b583',
      [-7.35, 0.85, 3.4],
    );
    for (let i = 0; i < 5; i++)
      p.tube(0.2, 0.2, 0.07, '#e26e54', [-6.35, 0.52, 1.5 + i * 0.95])
        .tube(0.03, 0.03, 0.75, '#c8b48c', [-6.35, 0.13, 1.5 + i * 0.95])
        .tube(0.17, 0.19, 0.03, '#c8b48c', [-6.35, -0.26, 1.5 + i * 0.95]);
    for (const y of [1.7, 2.35, 3]) {
      p.box(0.35, 0.05, 4.8, '#d9b583', [-10.7, y, 3.4]);
      for (let i = 0; i < 17; i++)
        p.tube(
          0.05,
          0.06,
          0.34,
          ['#d5fa68', '#e26e54', '#f2f0e7', '#6fae9b', '#e3b341'][
            (i * 3 + Math.round(y)) % 5
          ],
          [-10.66, y + 0.2, 1.15 + i * 0.28],
          { sides: 8 },
        );
    }
    for (let i = 0; i < 4; i++)
      pendant(p, -7.4, 3, 1.6 + i * 1.25, {
        shade: '#d5fa68',
        beam: 0,
        size: 0.24,
        drop: 5,
      });
    for (const x of [-1, 1])
      for (const z of [0.6, 8.8])
        pendant(p, x * 4.9, 5.4, z, {
          shade: '#e26e54',
          beam: 0.05,
          size: 0.42,
        });
    bleachers(p, { side: 1, rows: 3, color: '#24493f', seat: '#d9b583' });
    for (const [x, z, k] of [
      [-4.3, -1.6, 1.5],
      [4.4, -1.6, 1.5],
      [-4.6, 10.8, 1.6],
      [5, 11, 1.4],
      [-5.2, 7.4, 1.1],
      [7.6, -1.9, 1.7],
      [-7.6, -1.9, 1.8],
    ])
      plant(p, x, z, { size: k, pot: '#d9cdb0' });
    s.crowd(
      [
        ...stand({ x: 4.5, z0: 0.6, z1: 9.2, rows: 3, side: 1, y: 0.2 }),
        ...stand({
          x: 6.35,
          z0: 1.5,
          z1: 5.4,
          rows: 1,
          side: -1,
          y: 0.42,
          gap: 0.95,
        }),
      ],
      {
        fill: 0.72,
        colors: [
          '#e9e2d0',
          '#e26e54',
          '#cfe59a',
          '#2f5d52',
          '#e3b341',
          '#f2f0e7',
          '#24413a',
        ],
      },
    );
  },
  station(s) {
    const { p } = s;
    ground(p, '#b9a88c', { roughness: 0.35 });
    const stone = stoneTexture('#c9b48f', [6, 3]);
    const wall = new THREE.Shape();
    wall.moveTo(-22, 0);
    wall.lineTo(22, 0);
    wall.lineTo(22, 17);
    wall.lineTo(-22, 17);
    const hole = (cx, half, base, spring) => {
      const h = new THREE.Path();
      h.moveTo(cx - half, base);
      h.lineTo(cx + half, base);
      h.lineTo(cx + half, spring);
      h.absarc(cx, spring, half, 0, PI, false);
      h.lineTo(cx - half, base);
      wall.holes.push(h);
    };
    const bays = [-13.6, -6.8, 0, 6.8, 13.6];
    for (const x of bays) hole(x, 2.45, 2.2, 6.6);
    const wallGeo = new THREE.ShapeGeometry(wall, 24);
    const uv = wallGeo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, uv.getX(i) / 7, uv.getY(i) / 7);
    const stoneNear = stoneTexture('#c9b48f', [1, 1]);
    const front = new THREE.Mesh(wallGeo, lambert(stoneNear));
    front.position.set(0, -0.3, -9);
    s.group.add(front);
    // Late sun through the great windows.
    const sky = new THREE.MeshBasicMaterial({
      map: skyTexture([
        [0, '#ffe2a6'],
        [0.5, '#ffcf87'],
        [1, '#ffb36b'],
      ]),
      fog: false,
    });
    sky.color.setScalar(1.25);
    for (const x of bays) {
      p.plane(5.2, 9.6, sky, [x, 6.2, -9.3], { receive: false });
      for (let i = -2; i <= 2; i++)
        p.box(0.09, 9.2, 0.12, '#4a3b28', [x + i * 0.98, 6.2, -9.15]);
      for (const y of [3.3, 4.9, 6.5, 7.9])
        p.box(4.9, 0.08, 0.12, '#4a3b28', [x, y, -9.15]);
      p.halo('#ffcb7d', 13, [x, 6.4, -8.6], 0.17);
    }
    for (const x of [-10.2, -3.4, 3.4, 10.2])
      p.box(1.05, 16, 0.5, '#d3c09c', [x, 7.5, -8.8]).box(
        1.35,
        0.5,
        0.75,
        '#e0cfae',
        [x, 6.7, -8.75],
      );
    for (const x of [-1, 1]) {
      p.plane(34, 17, lambert(stone), [x * 15, 8, 6], {
        rot: [0, -x * PI * 0.5, 0],
      });
      for (const z of [-4, 3, 10]) {
        p.box(0.7, 16, 1.2, '#d3c09c', [x * 14.6, 7.5, z]);
        // Chandeliers.
        const cx = x * 6.6;
        p.tube(0.02, 0.02, 7, '#6b5530', [cx, 11.4, z], { sides: 5 });
        p.tube(0.9, 0.9, 0.09, '#b98f45', [cx, 7.9, z], { sides: 26 });
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * PI * 2;
          p.ball(
            0.1,
            '#ffe6b0',
            [cx + Math.cos(a) * 0.9, 8.06, z + Math.sin(a) * 0.9],
            { glow: 2.3, sides: 8, rows: 6 },
          );
        }
        p.halo('#ffd68f', 4.4, [cx, 8, z], 0.4);
      }
    }
    // The clock everyone meets under.
    p.tube(1.02, 1.02, 0.22, '#8c6a32', [0, 12.6, -8.6], {
      rot: [PI / 2, 0, 0],
      sides: 36,
    });
    p.tube(0.88, 0.88, 0.24, '#fff6df', [0, 12.6, -8.58], {
      rot: [PI / 2, 0, 0],
      sides: 36,
      glow: 1.15,
    });
    p.box(0.08, 0.6, 0.05, '#2b2115', [0, 12.85, -8.42]).box(
      0.46,
      0.08,
      0.05,
      '#2b2115',
      [0.18, 12.6, -8.42],
    );
    const [c, g] = canvas(1024, 256);
    g.fillStyle = '#0e1316';
    g.fillRect(0, 0, 1024, 256);
    setType(g, 40, { width: 75, weight: 700 });
    [
      ['19:42', 'SQUASH FINAL', 'NOW PLAYING'],
      ['20:10', 'NORTHERN SLEEPER', 'ON TIME'],
      ['20:25', 'COAST EXPRESS', 'DELAYED'],
    ].forEach((row, i) => {
      g.fillStyle = i ? '#f5c66a' : '#d5fa68';
      row.forEach((t, k) => g.fillText(t, [40, 200, 700][k], 78 + i * 66));
    });
    p.sign(toTexture(c), 4.6, 1.15, [-6.8, 1.35, -8.6], [0, 0, 0], 1.3);
    for (const sd of [-1, 1])
      bleachers(p, { side: sd, rows: 6, color: '#6b5338', seat: '#7c1f2b' });
    boards(s, { bg: '#0d2140', fg: '#ffffff', accent: '#ffd84a' });
    s.crowd([
      ...stand({ x: 4.5, z0: 0.5, z1: 9.4, rows: 6, side: 1, y: 0.2 }),
      ...stand({ x: 4.5, z0: 0.5, z1: 9.4, rows: 6, side: -1, y: 0.2 }),
      ...endStand({ z: -1.9, x0: -3.6, x1: 3.6, rows: 5, dir: -1, y: 0.15 }),
    ]);
  },
  desert(s) {
    const { p } = s;
    s.group.add(
      dome([
        [0, '#080b26'],
        [0.28, '#171a48'],
        [0.4, '#3d2a63'],
        [0.47, '#8d4a74'],
        [0.51, '#e08a63'],
        [0.56, '#d98a5c'],
        [1, '#7a4f3e'],
      ]),
    );
    s.group.add(stars(900, 100));
    p.box(24, 6, 27, '#8a6a48', [0, -3.3, 5.6]);
    p.plane(
      24,
      27,
      new THREE.MeshStandardMaterial({ color: '#a27a50', roughness: 0.95 }),
      [0, -0.29, 5.6],
      { rot: [-PI / 2, 0, 0] },
    );
    for (const x of [-1, 1])
      p.box(0.5, 0.7, 27, '#b98d5e', [x * 11.8, 0.05, 5.6]);
    p.box(24, 0.7, 0.5, '#b98d5e', [0, 0.05, -7.8]);
    const plain = p.plane(
      420,
      420,
      new THREE.MeshStandardMaterial({ color: '#8f6547', roughness: 1 }),
      [0, -15, -60],
      { rot: [-PI / 2, 0, 0] },
    );
    plain.receiveShadow = false;
    // Pyramids, floodlit from the sand up, seen from the terrace.
    const lit = (warm, height) =>
      new THREE.ShaderMaterial({
        uniforms: {
          uWarm: { value: new THREE.Color(warm) },
          uH: { value: height },
        },
        vertexShader:
          'varying float vY; varying vec3 vN; varying vec3 vW; void main(){ vY=position.y; vN=normalize(mat3(modelMatrix)*normal); vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `uniform vec3 uWarm; uniform float uH; varying float vY; varying vec3 vN; varying vec3 vW;
        void main(){ float h=clamp((vY+uH*.5)/uH,0.,1.); float course=step(.14,fract(vW.y*1.25)); float block=step(.07,fract((vW.x+vW.z)*.42+floor(vW.y*1.25)*.5));
          float face=.3+.7*max(0.,dot(vN,normalize(vec3(-.6,.25,.8)))); vec3 c=uWarm*(1.7*pow(1.-h,1.2)+.34)*face*(.8+.2*course*block);
          gl_FragColor=vec4(c+vec3(.06,.04,.13)*h,1.);
          #include <colorspace_fragment>
        }`,
      });
    for (const [x, z, h, w, turn] of [
      [-19, -34, 18.5, 27, 0.2],
      [18, -46, 21, 31, -0.12],
      [2.5, -78, 17, 25, 0.1],
      [38, -30, 8, 12, 0.3],
      [-41, -52, 9, 13, 0],
    ]) {
      const g = new THREE.ConeGeometry(w * 0.707, h, 4, 1);
      g.rotateY(PI / 4 + turn);
      const flat = g.toNonIndexed();
      flat.computeVertexNormals();
      const m = new THREE.Mesh(flat, lit('#ffb35c', h));
      m.position.set(x, h / 2 - 15, z);
      s.group.add(m);
      p.halo('#ff9d4d', w * 1.9, [x, -13, z + w * 0.55], 0.26).renderOrder = -5;
    }
    p.ball(2.3, '#fff3d6', [30, 34, -88], { glow: 1.1, sides: 24, rows: 18 });
    p.halo('#ffe9c0', 26, [30, 34, -87], 0.3);
    const rand = seeded(6);
    for (const [x, z] of [
      [-10.4, -6.6],
      [-8.2, -6.9],
      [10.6, -6.4],
      [8.6, -6.9],
      [-10.9, 3],
      [10.9, 6.5],
    ]) {
      const h = 5 + rand() * 2.4;
      const lean = (rand() - 0.5) * 1.2;
      let last = [x, -0.3, z];
      for (let i = 1; i <= 6; i++) {
        const t = i / 6;
        const next = [x + lean * t * t, -0.3 + h * t, z];
        p.bar(last, next, 0.16 - t * 0.06, i % 2 ? '#6a4a30' : '#5c3f29', {
          sides: 7,
        });
        last = next;
      }
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * PI * 2;
        for (const [d, y, r] of [
          [0.75, 0.24, -0.15],
          [1.65, -0.12, -0.72],
        ])
          p.box(
            1.15,
            0.03,
            0.26,
            i % 2 ? '#3d6b45' : '#4d7f4c',
            [last[0] + Math.cos(a) * d, last[1] + y, last[2] + Math.sin(a) * d],
            { rot: [0, -a, r] },
          );
      }
    }
    for (const sd of [-1, 1]) {
      bleachers(p, { side: sd, rows: 5, color: '#5a3f30', seat: '#c98b4e' });
      for (const z of [-0.8, 10.6]) {
        p.tube(0.05, 0.07, 1.5, '#3a2a20', [sd * 4.2, 0.45, z]);
        p.tube(0.2, 0.12, 0.2, '#3a2a20', [sd * 4.2, 1.3, z]);
        const flame = p.halo('#ff9a3c', 1.5, [sd * 4.2, 1.62, z], 0.9);
        const core = p.halo('#fff0b0', 0.62, [sd * 4.2, 1.58, z], 1);
        const seed = z * 3 + sd;
        s.tick((t) => {
          const f =
            1 +
            Math.sin(t * 13 + seed) * 0.1 +
            Math.sin(t * 29 + seed * 2) * 0.07;
          flame.scale.set(1.35 * f, 1.8 * f, 1);
          core.scale.set(0.5 * f, 0.85 * f, 1);
        });
      }
      p.bar([sd * 8.9, -0.3, -1.4], [sd * 8.9, 8.2, -1.4], 0.08, '#2b2422')
        .bar([sd * 8.9, -0.3, 11], [sd * 8.9, 8.2, 11], 0.08, '#2b2422')
        .bar([sd * 8.9, 8.1, -1.4], [sd * 8.9, 8.1, 11], 0.08, '#2b2422');
      for (const z of [0, 3.2, 6.4, 9.6])
        p.box(0.34, 0.26, 0.4, '#1b1716', [sd * 8.7, 7.9, z]).box(
          0.05,
          0.2,
          0.3,
          '#fff0d0',
          [sd * 8.52, 7.86, z],
          { glow: 2.4 },
        );
    }
    boards(s, { bg: '#2c1420', fg: '#ffe3b8', accent: '#ff9b52' });
    s.crowd(
      [
        ...stand({ x: 4.5, z0: 0.5, z1: 9.4, rows: 5, side: 1, y: 0.2 }),
        ...stand({ x: 4.5, z0: 0.5, z1: 9.4, rows: 5, side: -1, y: 0.2 }),
      ],
      {
        colors: [
          '#f2e3c4',
          '#e08a4a',
          '#c44f45',
          '#3d6f8e',
          '#f7f1e2',
          '#7f4a72',
          '#d9b25c',
        ],
      },
    );
  },
  rooftop(s) {
    const { p } = s;
    s.group.add(
      dome([
        [0, '#070818'],
        [0.36, '#15133b'],
        [0.47, '#4a1f63'],
        [0.51, '#a83273'],
        [0.54, '#2a1540'],
        [1, '#0a0a18'],
      ]),
    );
    s.group.add(stars(260, 100));
    ground(p, '#1a1d2b', { roughness: 0.25, size: 26 });
    const cyan = towerTexture('#7fe3ff');
    const pink = towerTexture('#ff9ad5');
    const rand = seeded(9);
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 74; i++) {
      const a = PI * (1.04 + (i / 74) * 0.92) + (rand() - 0.5) * 0.03;
      const d = 34 + rand() * 48;
      const w = 4 + rand() * 6;
      const h = 14 + rand() * 26 + (rand() > 0.9 ? 16 : 0);
      const map = (i % 2 ? cyan : pink).clone();
      map.repeat.set(
        Math.max(1, Math.round(w / 4)),
        Math.max(1, Math.round(h / 8)),
      );
      map.offset.set(rand(), 0);
      map.needsUpdate = true;
      const m = new THREE.Mesh(
        box,
        new THREE.MeshBasicMaterial({ map, fog: true }),
      );
      m.material.color.setScalar(1.15);
      m.scale.set(w, h, w);
      m.position.set(Math.cos(a) * d, h / 2 - 20, Math.sin(a) * d + 4);
      s.group.add(m);
      if (rand() > 0.72)
        p.ball(0.18, '#ff4d5e', [m.position.x, h - 19.6, m.position.z], {
          glow: 2.5,
          sides: 6,
          rows: 4,
        });
    }
    // Neon.
    const neon = (text, w, h, at, fg, rot = [0, 0, 0]) => {
      const m = p.sign(
        signTexture(text, { fg, size: 0.74, width: 150 }),
        w,
        h,
        at,
        rot,
        2.1,
      );
      p.halo(fg, w * 1.35, [at[0], at[1], at[2] + 0.3], 0.28);
      return m;
    };
    neon('HOT BALL', 7.4, 1.8, [-10.4, 6.4, -15], '#ff5fb7', [0, 0.25, 0]);
    const flicker = neon(
      'OPEN LATE',
      5.2,
      1.3,
      [10.6, 4.7, -13],
      '#63f2ff',
      [0, -0.3, 0],
    );
    s.tick(
      (t) =>
        (flicker.material.opacity =
          Math.sin(t * 2.1) > 0.97 && Math.sin(t * 47) > 0 ? 0.25 : 1),
    );
    neon('RALLY', 6, 1.5, [0, 7.4, -17], '#ffe66b');
    for (const [x, z, w, d] of [
      [0, -4, 26, 0.3],
      [-12.9, 5, 0.3, 18],
      [12.9, 5, 0.3, 18],
    ])
      p.box(w, 0.9, d, '#2a2d3f', [x, 0.1, z]).box(
        w,
        0.05,
        d + 0.04,
        '#ff5fb7',
        [x, 0.56, z],
        { glow: 1.5 },
      );
    // Festoon lights.
    for (const sd of [-1, 1]) {
      bleachers(p, {
        side: sd,
        rows: 4,
        color: '#23263a',
        seat: sd > 0 ? '#ff5fb7' : '#35c8dc',
      });
      for (const z of [-1.4, 11])
        p.bar([sd * 8.4, -0.3, z], [sd * 8.4, 5.6, z], 0.05, '#101222');
      let last = null;
      for (let i = 0; i <= 18; i++) {
        const t = i / 18;
        const at = [sd * 8.4, 5.5 - Math.sin(t * PI) * 0.8, -1.4 + t * 12.4];
        if (last) p.bar(last, at, 0.012, '#101222', { sides: 4 });
        p.ball(0.075, '#ffe2a8', [at[0], at[1] - 0.09, at[2]], {
          glow: 2.4,
          sides: 7,
          rows: 5,
        });
        if (i % 3 === 1) p.halo('#ffcf87', 1.1, at, 0.4);
        last = at;
      }
      p.box(1.8, 1.1, 1.5, '#343850', [sd * 10.8, 0.25, -1.4]);
      p.tube(0.5, 0.5, 0.1, '#1b1d2d', [sd * 10.8, 0.84, -1.4], { sides: 18 });
    }
    boards(s, { bg: '#12092b', fg: '#7ff0ff', accent: '#ff5fb7' });
    s.crowd(
      [
        ...stand({ x: 4.5, z0: 0.5, z1: 9.4, rows: 4, side: 1, y: 0.2 }),
        ...stand({ x: 4.5, z0: 0.5, z1: 9.4, rows: 4, side: -1, y: 0.2 }),
      ],
      {
        colors: [
          '#ff5fb7',
          '#35c8dc',
          '#f2f0ff',
          '#6b4bd6',
          '#ffe66b',
          '#23263a',
          '#ff8a5c',
        ],
      },
    );
  },
  arena(s) {
    const { p } = s;
    ground(p, '#0b0f18', { roughness: 0.3 });
    for (const sd of [-1, 1])
      bleachers(p, {
        side: sd,
        rows: 12,
        color: '#141b2a',
        seat: '#1f3a6b',
        rise: 0.46,
        z0: -2,
        z1: 11.6,
      });
    for (let r = 0; r < 11; r++)
      p.box(9.4, 0.3 + r * 0.5, 0.8, '#141b2a', [
        0,
        r * 0.25 - 0.15,
        -2 - r * 0.8,
      ]);
    // Rig, spotlights and beams.
    for (const z of [-1, 4.8, 10.6])
      p.bar([-9, 9.4, z], [9, 9.4, z], 0.1, '#0c0f16').bar(
        [-9, 9.9, z],
        [9, 9.9, z],
        0.07,
        '#0c0f16',
      );
    for (const x of [-7.5, 7.5])
      p.bar([x, 9.4, -1], [x, 9.4, 10.6], 0.1, '#0c0f16');
    const beams = [];
    for (const [i, x] of [-6.4, -3.2, 0, 3.2, 6.4].entries())
      for (const z of [-1, 10.6]) {
        p.tube(0.16, 0.24, 0.4, '#0a0c12', [x, 9.1, z]);
        p.ball(0.15, '#dff0ff', [x, 8.92, z], { glow: 2.6 });
        p.halo('#bfe0ff', 2, [x, 8.9, z], 0.55);
        beams.push([
          p.beam(i % 2 ? '#8fc4ff' : '#ffffff', 1.9, 11, [x, 8.9, z], {
            opacity: 0.075,
          }),
          i + z,
        ]);
      }
    s.tick((t, dt, mood) => {
      for (const [m, k] of beams) {
        const wild = 0.12 + mood * 0.5;
        m.rotation.z = Math.sin(t * 0.5 + k) * wild;
        m.rotation.x =
          Math.cos(t * 0.4 + k * 1.7) * wild * 0.8 + (k > 5 ? 0.25 : -0.25);
      }
    });
    // Big screens and a ribbon of light.
    const [c, g] = canvas(1024, 512);
    const f = g.createLinearGradient(0, 0, 1024, 512);
    f.addColorStop(0, '#13306b');
    f.addColorStop(1, '#0a1533');
    g.fillStyle = f;
    g.fillRect(0, 0, 1024, 512);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    setType(g, 150, { width: 150 });
    g.fillText('RALLY', 512, 250);
    setType(g, 58, { width: 125, weight: 700 });
    g.fillStyle = '#d5fa68';
    g.fillText('WORLD FINAL', 512, 350);
    g.fillStyle = '#ffd84a';
    for (const x of [480, 544]) {
      g.beginPath();
      g.arc(x, 420, 18, 0, 7);
      g.fill();
    }
    const screen = toTexture(c);
    for (const x of [-7.4, 7.4])
      p.sign(
        screen,
        4.6,
        2.3,
        [x, 7.4, -6.6],
        [0.1, x > 0 ? -0.35 : 0.35, 0],
        1.25,
      );
    for (const sd of [-1, 1]) {
      const m = new THREE.MeshBasicMaterial({
        map: boardTexture('#0a1a3d', '#ffffff', '#d5fa68', 2),
      });
      m.color.setScalar(1.35);
      p.plane(14, 0.55, m, [sd * 14.2, 6.3, 4.6], {
        rot: [0, -sd * PI * 0.5, 0],
        receive: false,
      });
    }
    boards(s, { bg: '#0a1a3d', fg: '#ffffff', accent: '#d5fa68', glow: 1.4 });
    s.crowd(
      [
        ...stand({
          x: 4.5,
          z0: -1.8,
          z1: 11.4,
          rows: 12,
          side: 1,
          rise: 0.46,
          y: 0.2,
        }),
        ...stand({
          x: 4.5,
          z0: -1.8,
          z1: 11.4,
          rows: 12,
          side: -1,
          rise: 0.46,
          y: 0.2,
        }),
        ...endStand({
          z: -2,
          x0: -4.2,
          x1: 4.2,
          rows: 11,
          dir: -1,
          rise: 0.5,
          y: 0.2,
        }),
      ],
      { limit: 1100 },
    );
    // Phone lights in the dark.
    const seats = 90;
    const twinkle = [];
    const r = seeded(77);
    for (let i = 0; i < seats; i++) {
      const sd = r() > 0.5 ? 1 : -1;
      const row = Math.floor(r() * 12);
      twinkle.push(
        p.halo(
          '#ffffff',
          0.2,
          [sd * (4.4 + row * 0.8), 1.2 + row * 0.46, -1.6 + r() * 12.8],
          0,
        ),
      );
    }
    s.tick((t, dt, mood) =>
      twinkle.forEach(
        (h, i) =>
          (h.material.opacity =
            Math.max(0, Math.sin(t * 1.7 + i * 2.3) - 0.72 + mood * 0.5) * 2),
      ),
    );
  },
};

export const VENUES = {
  cellar: {
    name: 'The Cellar',
    place: 'Court 3, down the stairs',
    pace: 'Cold and slow',
    physics: { floor: 0.5, back: 0.55 },
    room: 0.9,
    crowd: 0.12,
    ball: '#ff6a2b',
    line: '#c23b2e',
    floor: { type: 'wood', color: '#b98a55', mark: '', line: '#a8261b' },
    wall: { kind: 'plaster', color: '#ece2cb', scuffs: 420, cap: '#7b5a3a' },
    tin: { color: '#6e2a20', text: 'MIND THE STEP', fg: '#e8d3a8' },
    frame: '#5b4a38',
    plinth: '#4a3c2e',
    light: {
      bg: '#2a1f18',
      fog: ['#2a1f18', 22, 60],
      sky: '#ffe9c4',
      ground: '#6b4a30',
      hemi: 1.15,
      key: ['#ffdca6', 2.5, [-3.5, 9, 7]],
      fill: ['#ffb877', 0.7, [6, 5, -3]],
      exposure: 1.08,
      env: ['#ffd9a0', '#3a2a1e'],
    },
  },
  riverside: {
    name: 'Riverside Leisure',
    place: 'Between the pool and the vending machine',
    pace: 'Honest bounce',
    physics: {},
    room: 0.7,
    crowd: 0.3,
    ball: '#ff5a1f',
    line: '#cf3a30',
    floor: { type: 'wood', color: '#cda56b', line: '#b92a22' },
    wall: { kind: 'plaster', color: '#e6eae4', scuffs: 190, cap: '#1f6f9a' },
    tin: { color: '#1f5f84', text: 'NO BLACK-SOLED SHOES', fg: '#dff2f7' },
    frame: '#8fb0ba',
    plinth: '#9fb4b6',
    light: {
      bg: '#9fd0ea',
      fog: ['#bcdcea', 60, 170],
      sky: '#e2f1fb',
      ground: '#7f9a88',
      hemi: 0.8,
      key: ['#fff0d0', 2.5, [-6, 11, 5]],
      fill: ['#d5efff', 0.4, [7, 6, -6]],
      exposure: 0.72,
      env: ['#b9d4de', '#5f8a96'],
    },
  },
  club: {
    name: 'The Rally Club',
    place: 'Members, guests and one very good coffee machine',
    pace: 'True and warm',
    physics: {},
    room: 0.6,
    crowd: 0.45,
    ball: '#ff6326',
    line: '#e26e54',
    floor: {
      type: 'wood',
      color: '#c59a62',
      line: '#c43d25',
      mark: 'RALLY',
      markColor: '#4a3a1c',
      markAlpha: 0.13,
    },
    wall: {
      kind: 'glass',
      color: '#dfe7d4',
      tint: '#a9dccd',
      base: 0.05,
      scuffs: 60,
      mark: {
        wallMark: 'RALLY',
        wallSub: 'SQUASH CLUB',
        wallMarkColor: '#2d5648',
        wallMarkAlpha: 0.85,
      },
    },
    tin: { color: '#1d4238', text: 'RALLY  SQUASH  CLUB', fg: '#d5fa68' },
    frame: '#163029',
    plinth: '#2d5648',
    light: {
      bg: '#10241f',
      fog: ['#132d27', 24, 66],
      sky: '#f6f6e6',
      ground: '#2c5648',
      hemi: 1.1,
      key: ['#fff1d6', 2.4, [-4, 10, 7]],
      fill: ['#b9e5d6', 0.8, [8, 6, -4]],
      exposure: 0.94,
      env: ['#dfeac0', '#1d4238'],
    },
  },
  station: {
    name: 'Grand Terminus',
    place: 'Main concourse, under the clock',
    pace: 'Quick glass',
    physics: { front: 0.67, floor: 0.55 },
    room: 1.7,
    crowd: 0.75,
    ball: '#ffffff',
    line: '#f7f3e6',
    floor: {
      type: 'paint',
      color: '#1f4a86',
      front: '#2f69b0',
      line: '#f7f3e6',
      mark: 'RALLY',
      markColor: '#ffffff',
      markAlpha: 0.12,
    },
    wall: {
      kind: 'glass',
      color: '#17335f',
      tint: '#c6dcf2',
      mark: {
        wallMark: 'RALLY',
        wallSub: 'TERMINUS OPEN',
        wallMarkColor: '#f7f3e6',
        wallMarkAlpha: 0.9,
      },
    },
    tin: { color: '#0d2140', text: 'TERMINUS OPEN', fg: '#ffd84a' },
    frame: '#20242c',
    plinth: '#3a2f22',
    light: {
      bg: '#5b4326',
      fog: ['#7a5a34', 26, 80],
      sky: '#ffe9c6',
      ground: '#7d5f3a',
      hemi: 1.3,
      key: ['#ffe0aa', 2.9, [-5, 12, -1]],
      fill: ['#c9dcff', 0.8, [5, 8, 12]],
      exposure: 1.02,
      env: ['#ffdf9f', '#3a4a6b'],
    },
  },
  desert: {
    name: 'Court of the Pyramids',
    place: 'Glass, sand and stars',
    pace: 'Hot and lively',
    physics: { floor: 0.59, back: 0.64 },
    room: 0.25,
    crowd: 0.7,
    ball: '#ffffff',
    line: '#ffe7bd',
    floor: {
      type: 'paint',
      color: '#0f5c68',
      front: '#15808c',
      line: '#ffe7bd',
      mark: 'RALLY',
      markColor: '#ffe7bd',
      markAlpha: 0.13,
    },
    wall: {
      kind: 'glass',
      color: '#0c3c48',
      tint: '#bfeef0',
      mark: {
        wallMark: 'RALLY',
        wallSub: 'DESERT CLASSIC',
        wallMarkColor: '#ffe7bd',
        wallMarkAlpha: 0.92,
      },
    },
    tin: { color: '#2c1420', text: 'DESERT CLASSIC', fg: '#ff9b52' },
    frame: '#1d1a20',
    plinth: '#5a3f30',
    light: {
      bg: '#d98a5c',
      fog: ['#c87a58', 70, 230],
      sky: '#9aa4ff',
      ground: '#a8643a',
      hemi: 0.85,
      key: ['#ffe2b8', 3, [-4, 11, 6]],
      fill: ['#ff9a5a', 1.1, [7, 4, -5]],
      exposure: 1.08,
      env: ['#ffcf94', '#20204e'],
    },
  },
  rooftop: {
    name: 'Neon Roof',
    place: '48 floors up, no lift after ten',
    pace: 'Fast and slick',
    physics: { front: 0.69, floor: 0.56, back: 0.62 },
    room: 0.2,
    crowd: 0.7,
    ball: '#fff36b',
    line: '#7ff0ff',
    floor: {
      type: 'paint',
      color: '#33268a',
      front: '#3f2fa6',
      line: '#7ff0ff',
      mark: 'RALLY',
      markColor: '#ff5fb7',
      markAlpha: 0.3,
    },
    wall: {
      kind: 'glass',
      color: '#1b1450',
      tint: '#b9a8ff',
      mark: {
        wallMark: 'RALLY',
        wallSub: 'NEON NIGHTS',
        wallMarkColor: '#ff7cc6',
        wallMarkAlpha: 0.95,
      },
    },
    tin: { color: '#12092b', text: 'NEON NIGHTS', fg: '#7ff0ff' },
    frame: '#0e0c20',
    plinth: '#1b1d2d',
    light: {
      bg: '#15133b',
      fog: ['#2a1648', 46, 130],
      sky: '#8f86ff',
      ground: '#c23b8c',
      hemi: 0.95,
      key: ['#e6ecff', 2.7, [-4, 11, 6]],
      fill: ['#ff5fb7', 1.6, [7, 4, -4]],
      exposure: 1.08,
      env: ['#ff8fd0', '#1f3a7a'],
    },
  },
  arena: {
    name: 'World Final',
    place: 'Twelve rows deep and very loud',
    pace: 'Championship',
    physics: { front: 0.67 },
    room: 1.3,
    crowd: 1,
    ball: '#ffffff',
    line: '#eaf4ff',
    floor: {
      type: 'paint',
      color: '#142a52',
      front: '#1a3870',
      line: '#eaf4ff',
      mark: 'RALLY',
      markColor: '#d5fa68',
      markAlpha: 0.3,
    },
    wall: {
      kind: 'glass',
      color: '#0c1a38',
      tint: '#cfe2ff',
      mark: {
        wallMark: 'RALLY',
        wallSub: 'WORLD FINAL',
        wallMarkColor: '#ffffff',
        wallMarkAlpha: 0.95,
      },
    },
    tin: { color: '#0a1022', text: 'WORLD FINAL', fg: '#d5fa68' },
    frame: '#0b0e16',
    plinth: '#10182a',
    light: {
      bg: '#05070d',
      fog: ['#070b16', 20, 58],
      sky: '#bcd2ff',
      ground: '#1b2c55',
      hemi: 0.75,
      key: ['#ffffff', 3.5, [-2.5, 12, 6]],
      fill: ['#7fb0ff', 1.2, [6, 7, -4]],
      exposure: 1.12,
      env: ['#cfe2ff', '#0a1430'],
    },
  },
};
export const VENUE_ORDER = Object.keys(VENUES);

export class Venue {
  constructor(id, { crowd = 1 } = {}) {
    this.id = id;
    this.theme = VENUES[id];
    this.group = new THREE.Group();
    this.p = new Props(this.group);
    this.ticks = [];
    this.time = 0;
    this.mood = 0;
    this.density = crowd;
    SETS[id](this);
    this.p.finish();
  }
  tick(fn) {
    this.ticks.push(fn);
  }
  crowd(seats, options = {}) {
    this.people = new Crowd(seats, {
      ...options,
      fill: (options.fill ?? 0.93) * this.density,
    });
    this.group.add(this.people.group);
  }
  excite(amount) {
    this.people?.excite(amount);
    this.mood = Math.max(this.mood, amount);
  }
  /** Turn the stands down during a rally: 1 is full light. */
  dim(level, dt) {
    const u = this.people?.uniforms.uDim;
    if (u) u.value += (level - u.value) * (1 - Math.exp(-dt * 3));
  }
  update(dt) {
    this.time += dt;
    this.mood = Math.max(0, this.mood - dt * 0.3);
    for (const f of this.ticks) f(this.time, dt, this.mood);
    this.people?.update(dt);
  }
  dispose() {
    this.group.traverse((o) => {
      o.geometry?.dispose();
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) {
        m?.map?.dispose();
        m?.dispose();
      }
    });
  }
}
