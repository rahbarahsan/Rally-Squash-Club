// A squash player on screen: a sculpted human body, dressed, shaded, given hair and
// a racket, then moved by AthletePose.
import * as THREE from 'three';
import { clamp, lerp, smooth } from '../core/court.js';
import { asset, assetImage, parseRoster } from './assets.js';
import {
  Skull,
  browPatch,
  growBeard,
  growHair,
  hairMaterial,
  scalpCover,
} from './hair.js';
import { AthletePose, RACKET, measure } from './pose.js';
import { setType } from './textures.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const SRGB = THREE.SRGBColorSpace;

export const DEFAULT_LOOK = {
  person: 'you-1',
  skin: '#d9a077',
  hair: '#2b1d16',
  eyes: '#5b3d25',
  style: 'short',
  beard: null,
  sleeves: true,
  skirt: false,
  kit: {
    main: '#d5fa68',
    trim: '#14332d',
    pattern: 'panel',
    number: '7',
    name: '',
    shorts: '#15303a',
    socks: '#f3efe2',
    shoes: '#f6f3ea',
    sole: '#c98b52',
  },
  gear: {},
  racket: {
    frame: '#1c2b2a',
    accent: '#d5fa68',
    strings: '#eef3e4',
    grip: '#f1ede0',
  },
};
export function fullLook(look = {}) {
  const d = DEFAULT_LOOK;
  return {
    ...d,
    ...look,
    kit: { ...d.kit, ...look.kit },
    gear: { ...look.gear },
    racket: { ...d.racket, ...look.racket },
  };
}

let roster = null;
let foldImage = null;
/** Load everyone's bodies once, before building any athlete. */
export async function loadRoster(buffer) {
  if (!roster) {
    roster = parseRoster(buffer || (await asset('models/athletes.bin')));
    foldImage = await assetImage('models/folds.webp', 'image/webp').catch(
      () => null,
    );
  }
  return roster;
}

/** One person's sculpted shape, unpacked from the shared file. */
function person(id) {
  const r = roster;
  const i = Math.max(0, r.names.indexOf(id));
  const info = r.people[r.names[i]];
  const slice = (all, n) => {
    const out = new Float32Array(n * 3);
    const from = all.subarray(i * n * 3, (i + 1) * n * 3);
    for (let k = 0; k < out.length; k++) out[k] = from[k] / r.scale;
    return out;
  };
  const joints = {};
  r.joints.forEach(
    (name, k) => (joints[name] = V().fromArray(info.joints, k * 3)),
  );
  return {
    joints,
    info,
    skin: slice(r.data['people.skin'], r.counts.skin),
    cloth: slice(r.data['people.cloth'], r.counts.cloth),
  };
}

// ------------------------------------------------------------------- kit artwork
const SHEET = 2048;
/** Paints a kit on the layout baked into the clothes (see build.py `sheet`). */
function kitSheet(kit) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = SHEET;
  const g = c.getContext('2d');
  const S = SHEET;
  const metre = (0.5 / 0.66) * S;
  g.fillStyle = kit.main;
  g.fillRect(0, 0, S, S * 0.825);
  g.fillStyle = kit.trim;
  const H = S * 0.645;
  for (const [cx, front] of [
    [S * 0.25, true],
    [S * 0.75, false],
  ]) {
    g.save();
    g.beginPath();
    g.rect(cx - S * 0.25, 0, S * 0.5, H);
    g.clip();
    g.translate(cx, 0);
    const m = metre;
    const w = 0.33 * m;
    switch (kit.pattern) {
      case 'panel':
        for (const s of [-1, 1]) {
          g.beginPath();
          g.moveTo(s * w, 0.2 * m);
          g.lineTo(s * 0.155 * m, 0.24 * m);
          g.quadraticCurveTo(s * 0.12 * m, 0.42 * m, s * 0.15 * m, 0.7 * m);
          g.lineTo(s * w, 0.7 * m);
          g.fill();
        }
        break;
      case 'hoops':
        for (let y = 0.16; y < 0.7; y += 0.105)
          g.fillRect(-w, y * m, 2 * w, 0.05 * m);
        break;
      case 'half':
        g.fillRect(front ? 0 : -w, 0, w, H);
        break;
      case 'yoke':
        g.beginPath();
        g.moveTo(-w, 0);
        g.lineTo(w, 0);
        g.lineTo(w, 0.18 * m);
        g.quadraticCurveTo(0, 0.25 * m, -w, 0.18 * m);
        g.fill();
        break;
      case 'band':
        g.fillRect(-w, 0.21 * m, 2 * w, 0.1 * m);
        break;
      case 'stripes':
        for (let x = -0.32; x < 0.33; x += 0.04)
          g.fillRect(x * m, 0, 0.0085 * m, H);
        break;
      case 'sash': {
        const s = front ? 1 : -1;
        g.beginPath();
        g.moveTo(-s * 0.2 * m, 0.04 * m);
        g.lineTo(-s * 0.09 * m, 0.0);
        g.lineTo(s * 0.24 * m, 0.58 * m);
        g.lineTo(s * 0.12 * m, 0.66 * m);
        g.fill();
        break;
      }
      case 'fade': {
        const f = g.createLinearGradient(0, 0.16 * m, 0, 0.66 * m);
        f.addColorStop(0, kit.main);
        f.addColorStop(1, kit.trim);
        g.fillStyle = f;
        g.fillRect(-w, 0, 2 * w, H);
        g.fillStyle = kit.trim;
        break;
      }
      default:
    }
    const light = new THREE.Color(kit.main).getHSL({}, SRGB).l > 0.55;
    if (front) {
      // Two yellow dots over the heart: every squash player knows them.
      g.fillStyle = kit.mark || '#ffd84a';
      g.strokeStyle = light ? 'rgba(20,30,25,.55)' : 'rgba(0,0,0,.35)';
      g.lineWidth = 0.0022 * m;
      for (const dx of [0, 0.021]) {
        g.beginPath();
        g.arc((0.066 + dx) * m, 0.185 * m, 0.0078 * m, 0, 7);
        g.fill();
        g.stroke();
      }
    } else {
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      const ink = light ? '#15231e' : '#fbf8ec';
      const edge = light ? 'rgba(255,255,255,.75)' : 'rgba(0,0,0,.45)';
      if (kit.name) {
        setType(g, 0.05 * m, { width: 100, weight: 800 });
        while (g.measureText(kit.name).width > 0.27 * m)
          g.font = g.font.replace(
            /(\d+(?:\.\d+)?)px/,
            (_, n) => `${n * 0.94}px`,
          );
        g.lineWidth = 0.007 * m;
        g.strokeStyle = edge;
        g.strokeText(kit.name, 0, 0.135 * m);
        g.fillStyle = ink;
        g.fillText(kit.name, 0, 0.135 * m);
      }
      if (kit.number) {
        setType(g, 0.2 * m, { width: 100, weight: 900 });
        while (g.measureText(kit.number).width > 0.25 * m)
          g.font = g.font.replace(
            /(\d+(?:\.\d+)?)px/,
            (_, n) => `${n * 0.94}px`,
          );
        g.lineWidth = 0.014 * m;
        g.strokeStyle = edge;
        g.strokeText(kit.number, 0, 0.27 * m);
        g.fillStyle = ink;
        g.fillText(kit.number, 0, 0.27 * m);
      }
    }
    g.restore();
  }
  // Sleeves follow the shirt where the pattern asks for it.
  const sleeve =
    { yoke: kit.trim, half: null, fade: kit.main }[kit.pattern] ?? kit.main;
  g.fillStyle = sleeve;
  g.fillRect(0, S * 0.652, S, S * 0.172);
  if (kit.pattern === 'half') {
    g.fillStyle = kit.main;
    g.fillRect(0, S * 0.652, S, S * 0.172);
    g.fillStyle = kit.trim;
    g.fillRect(S * 0.25, S * 0.652, S * 0.5, S * 0.172);
  }
  if (kit.pattern === 'hoops') {
    g.fillStyle = kit.trim;
    g.fillRect(0, S * 0.7, S, S * 0.028);
  }
  g.fillStyle = kit.shorts;
  g.fillRect(0, S * 0.825, S, S * 0.165);
  g.fillStyle = kit.trim;
  for (const cx of [S * 0.25, S * 0.75])
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(cx + s * 0.158 * S, S * 0.83);
      g.lineTo(cx + s * 0.17 * S, S * 0.83);
      g.lineTo(cx + s * 0.225 * S, S * 0.99);
      g.lineTo(cx + s * 0.205 * S, S * 0.99);
      g.fill();
    }
  g.fillStyle = '#fff';
  g.fillRect(S * 0.99, S * 0.99, S * 0.01 + 1, S * 0.01 + 1);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = SRGB;
  map.flipY = false;
  map.anisotropy = 8;
  return map;
}
let folds;
function foldMap() {
  if (!folds && foldImage) {
    folds = new THREE.Texture(foldImage);
    folds.flipY = false;
    folds.needsUpdate = true;
    folds.generateMipmaps = true;
  }
  return folds || null;
}

// --------------------------------------------------------------------- materials
function skinMaterial(shared) {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.56,
    envMapIntensity: 0.55,
  });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim;')
      // Light bleeds red round the edge of shadow, as it does through skin.
      .replace(
        '#include <lights_physical_pars_fragment>',
        THREE.ShaderChunk.lights_physical_pars_fragment.replace(
          'vec3 irradiance = dotNL * directLight.color;',
          'float wrapNL = saturate((dot(geometryNormal, directLight.direction) + 0.32) / 1.32); vec3 irradiance = mix(vec3(dotNL), vec3(wrapNL * wrapNL), vec3(0.62, 0.26, 0.16)) * directLight.color;',
        ),
      )
      .replace(
        '#include <opaque_fragment>',
        `float edge = 1.0 - saturate(dot(normalize(normal), normalize(vViewPosition)));
        outgoingLight += uRim * edge * edge * edge * (0.3 + diffuseColor.rgb) + diffuseColor.rgb * vec3(0.5, 0.2, 0.12) * edge * edge * 0.12;
        #include <opaque_fragment>`,
      );
  };
  return m;
}
/** Metres of depth that a full `extra.w` lifts a piece of clothing. */
const LAYER = 0.04;
function clothMaterial(kit, shared, trim) {
  const m = new THREE.MeshStandardMaterial({
    map: kitSheet(kit),
    normalMap: foldMap(),
    vertexColors: true,
    roughness: 0.84,
    side: THREE.DoubleSide,
    envMapIntensity: 0.35,
  });
  m.normalScale.set(0.85, 0.85);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, {
      uTrim: { value: new THREE.Color(trim) },
    });
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 extra; uniform vec3 uSway; varying float vTrim;',
      )
      .replace(
        '#include <skinning_vertex>',
        '#include <skinning_vertex>\ntransformed += uSway * extra.y; vTrim = extra.x;',
      )
      // Outer layers win by a few centimetres, so a twisting hip never cuts through
      // the shirt that hangs over it.
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 layered = projectionMatrix * vec4(mvPosition.xy, mvPosition.z + extra.w * ${LAYER}, 1.0);
        gl_Position.z = layered.z / layered.w * gl_Position.w;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uRim; uniform vec3 uTrim; varying float vTrim;',
      )
      .replace(
        '#include <color_fragment>',
        `float band = 1.0 - smoothstep(0.24, 0.3, vTrim);
        diffuseColor.rgb = mix(diffuseColor.rgb, uTrim, band);
        #include <color_fragment>`,
      )
      .replace(
        '#include <opaque_fragment>',
        `float edge = 1.0 - saturate(dot(normalize(normal), normalize(vViewPosition)));
        outgoingLight += (uRim * 0.7 + diffuseColor.rgb * 0.22) * edge * edge * edge;
        #include <opaque_fragment>`,
      );
  };
  return m;
}

function smoothNormals(position, index, weld) {
  const n = position.length / 3;
  const acc = new Float32Array(position.length);
  const at = weld ? (i) => weld[i] : (i) => i;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
    const ux = position[b] - position[a];
    const uy = position[b + 1] - position[a + 1];
    const uz = position[b + 2] - position[a + 2];
    const vx = position[c] - position[a];
    const vy = position[c + 1] - position[a + 1];
    const vz = position[c + 2] - position[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const i of [index[t], index[t + 1], index[t + 2]]) {
      const k = at(i) * 3;
      acc[k] += nx;
      acc[k + 1] += ny;
      acc[k + 2] += nz;
    }
  }
  const out = new Float32Array(position.length);
  for (let i = 0; i < n; i++) {
    const k = at(i) * 3;
    const l = Math.hypot(acc[k], acc[k + 1], acc[k + 2]) || 1;
    out[i * 3] = acc[k] / l;
    out[i * 3 + 1] = acc[k + 1] / l;
    out[i * 3 + 2] = acc[k + 2] / l;
  }
  return out;
}

/** Skin colour for every vertex: lips, blush, shadow, stubble, scalp, lashes. */
function paintSkin(look, male) {
  const d = roster.data;
  const n = roster.counts.skin;
  const out = new Float32Array(n * 3);
  // Screen swatches read darker on a lit body than in a menu.
  const skin = new THREE.Color(look.skin).multiplyScalar(0.74);
  const depth = skin.getHSL({}, SRGB).l;
  const lip = skin
    .clone()
    .multiply(
      new THREE.Color().setRGB(
        0.92,
        lerp(0.62, 0.52, depth),
        lerp(0.64, 0.56, depth),
      ),
    );
  const warm = skin
    .clone()
    .multiply(new THREE.Color().setRGB(1.06, 0.72, 0.68));
  const hair = new THREE.Color(look.hair).multiplyScalar(0.6);
  const shadow = skin.clone().lerp(hair, 0.62).multiplyScalar(0.72);
  const lash = new THREE.Color('#120c0a');
  const stubble =
    look.beard === 'full'
      ? 1.1
      : look.beard === 'stubble'
        ? 0.75
        : look.beard
          ? 0.5
          : male
            ? 0.16
            : 0;
  const c = new THREE.Color();
  const mask = d['skin.mask'];
  const scalp = d['skin.scalp'];
  const kind = d['skin.kind'];
  for (let i = 0; i < n; i++) {
    c.copy(skin);
    if (kind[i]) c.copy(lash);
    else {
      const [lips, ao, beard, blush] = [
        mask[i * 4],
        mask[i * 4 + 1],
        mask[i * 4 + 2],
        mask[i * 4 + 3],
      ].map((v) => v / 255);
      c.lerp(warm, blush * 0.5);
      c.lerp(lip, smooth(lips * 1.5) * 0.85);
      c.lerp(shadow, smooth(beard * 1.2) * stubble * 0.55);
      if (scalp[i * 4 + 2] > 127) {
        c.lerp(
          hair,
          scalpCover(
            look.style,
            scalp[i * 4] / 255,
            scalp[i * 4 + 1] / 255,
            look.recede,
          ),
        );
      }
      const o = lerp(0.42, 1, ao);
      c.r *= Math.pow(o, 0.8);
      c.g *= o;
      c.b *= Math.pow(o, 1.08);
    }
    out.set([c.r, c.g, c.b], i * 3);
  }
  return out;
}

function eyeball(radius, color) {
  const iris = new THREE.Color(color);
  const white = new THREE.Color('#e9e4dc');
  const rings = [
    [0, '#040303'],
    [10.5, '#040303'],
    [10.5, iris.clone().multiplyScalar(0.55)],
    [18, iris.clone().multiplyScalar(1.5)],
    [25, iris],
    [27.5, '#0c0907'],
    [30, '#1b1512'],
    [32.5, white],
    [60, white],
    [110, '#b98a7c'],
    [180, '#803a30'],
  ];
  const position = [];
  const colors = [];
  const index = [];
  const N = 20;
  const c = new THREE.Color();
  rings.forEach(([deg, tone], k) => {
    const a = (deg * Math.PI) / 180;
    for (let i = 0; i < N; i++) {
      const b = (i / N) * Math.PI * 2;
      const y = Math.sin(a) * Math.cos(b);
      // The cornea stands slightly proud; the upper lid shades the eye.
      const r = radius * (deg < 28 ? 1.035 : 1);
      position.push(Math.sin(a) * Math.sin(b) * r, y * r, -Math.cos(a) * r);
      c.set(tone).multiplyScalar(lerp(1, 0.42, smooth((y - 0.05) / 0.42)));
      colors.push(c.r, c.g, c.b);
      if (k) {
        const p = (k - 1) * N;
        const q = k * N;
        const j = (i + 1) % N;
        index.push(p + i, q + i, q + j, p + i, q + j, p + j);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function racketMesh(style) {
  const group = new THREE.Group();
  const mat = (color, roughness, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const frame = mat(style.frame, 0.3, 0.35);
  const accent = mat(style.accent, 0.38, 0.1);
  const grip = mat(style.grip, 0.92);
  const add = (geometry, material, y = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.y = y;
    m.castShadow = true;
    group.add(m);
    return m;
  };
  // Wrapped grip: overlapping turns of tape.
  const tape = [];
  for (let i = 0; i <= 22; i++)
    tape.push(
      new THREE.Vector2(
        0.0128 + (i % 2 ? 0.0009 : 0) + (i < 2 ? 0.002 : 0),
        i * 0.0098,
      ),
    );
  add(new THREE.LatheGeometry(tape, 12), grip, -0.105);
  add(new THREE.CylinderGeometry(0.0155, 0.0145, 0.012, 12), accent, -0.108);
  add(new THREE.CylinderGeometry(0.0082, 0.0118, 0.14, 10), frame, 0.175);
  const c = RACKET;
  const width = (y) => {
    const k = clamp((y - c) / 0.155, -1, 1);
    return (
      Math.sqrt(1 - k * k) *
      0.0985 *
      lerp(1, 0.5, smooth((c - 0.035 - y) / 0.13))
    );
  };
  const outline = [];
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    const y = c + Math.cos(a) * 0.155;
    outline.push(V(Math.sign(Math.sin(a)) * width(y), y, 0));
  }
  const curve = new THREE.CatmullRomCurve3(outline, true);
  const tube = new THREE.TubeGeometry(curve, 72, 0.0072, 7, true);
  tube.scale(1, 1, 1.35);
  add(tube, frame);
  for (const s of [-1, 1]) {
    const bar = new THREE.QuadraticBezierCurve3(
      V(s * 0.003, 0.24, 0),
      V(s * 0.016, 0.31, 0),
      V(s * 0.044, c - 0.115, 0),
    );
    add(new THREE.TubeGeometry(bar, 8, 0.0062, 7), accent);
  }
  const strings = [];
  for (let y = c - 0.145; y < c + 0.15; y += 0.0155) {
    const x = width(y) - 0.003;
    strings.push(-x, y, 0, x, y, 0);
  }
  for (let x = -0.0855; x <= 0.086; x += 0.0143) {
    let lo = c;
    let hi = c;
    while (lo > c - 0.155 && width(lo) > Math.abs(x)) lo -= 0.004;
    while (hi < c + 0.155 && width(hi) > Math.abs(x)) hi += 0.004;
    strings.push(x, lo, 0, x, hi, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(strings, 3));
  group.add(
    new THREE.LineSegments(
      g,
      new THREE.LineBasicMaterial({
        color: style.strings,
        transparent: true,
        opacity: 0.7,
      }),
    ),
  );
  return group;
}

/** Frame with y along `dir` and z leaning to `hint`, for twist-free limbs. */
const frameA = V();
const frameB = V();
const frameC = V();
const frameM = new THREE.Matrix4();
function frame(out, dir, hint) {
  frameA.copy(dir).normalize();
  frameB.copy(hint).addScaledVector(frameA, -hint.dot(frameA));
  if (frameB.lengthSq() < 1e-9) frameB.set(frameA.y, -frameA.x, 0);
  frameB.normalize();
  frameC.crossVectors(frameA, frameB);
  return out.setFromRotationMatrix(frameM.makeBasis(frameC, frameA, frameB));
}

export class Athlete {
  constructor(look, { detail = 1, seed = 1 } = {}) {
    this.look = fullLook(look);
    this.detail = detail;
    this.seed = seed;
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);
    this.rim = { value: new THREE.Color(0.12, 0.14, 0.13) };
    this.key = { value: V(-0.4, 0.8, 0.45).normalize() };
    this.sway = { value: V() };
    this.dress();
  }
  dress() {
    const { look } = this;
    const d = roster.data;
    const me = person(look.person);
    this.me = me;
    const J = me.joints;
    this.size = measure(J);
    this.height = J.top.y;

    // Skeleton. Bind orientation is identity, so only joint positions matter.
    const place = {
      pelvis: J.pelvis,
      spine: J.spine,
      chest: J.chest,
      neck: J.neck,
      head: J.head,
    };
    for (const s of 'LR')
      Object.assign(place, {
        [`clavicle${s}`]: J[`clavicle${s}`],
        [`arm${s}`]: J[`shoulder${s}`],
        [`fore${s}`]: J[`elbow${s}`],
        [`twist${s}`]: J[`elbow${s}`],
        [`hand${s}`]: J[`wrist${s}`],
        [`thigh${s}`]: J[`hip${s}`],
        [`shin${s}`]: J[`knee${s}`],
        [`foot${s}`]: J[`ankle${s}`],
        [`toe${s}`]: J[`toe${s}`],
        [`halfElbow${s}`]: J[`elbow${s}`],
        [`halfKnee${s}`]: J[`knee${s}`],
        [`halfShoulder${s}`]: J[`shoulder${s}`],
        [`halfHip${s}`]: J[`hip${s}`],
      });
    this.bone = {};
    const bones = roster.bones.map((name) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.copy(place[name]);
      this.bone[name] = b;
      this.body.add(b);
      return b;
    });
    const skeleton = new THREE.Skeleton(
      bones,
      roster.bones.map((name) =>
        new THREE.Matrix4().makeTranslation(place[name].clone().negate()),
      ),
    );
    this.skeleton = skeleton;

    // Limb frames in the sculpted pose, so posed limbs never twist at the joints.
    this.bind = {};
    const F = V(0, 0, -1);
    for (const s of 'LR') {
      const up = J[`elbow${s}`].clone().sub(J[`shoulder${s}`]);
      const fore = J[`wrist${s}`].clone().sub(J[`elbow${s}`]);
      const span = J[`wrist${s}`].clone().sub(J[`shoulder${s}`]).normalize();
      const bend = up.clone().addScaledVector(span, -up.dot(span));
      const thigh = J[`knee${s}`].clone().sub(J[`hip${s}`]);
      const shin = J[`ankle${s}`].clone().sub(J[`knee${s}`]);
      const inv = (dir, hint) =>
        frame(new THREE.Quaternion(), dir, hint).invert();
      this.bind[s] = {
        arm: inv(up, bend),
        fore: inv(fore, bend),
        thigh: inv(thigh, F),
        shin: inv(shin, F),
        foreDir: fore.clone().normalize(),
      };
    }
    const hands = me.info.hands;
    const hv = (k) => V().fromArray(hands, 9 + k * 3);
    const forward = hv(0);
    const across = hv(1);
    const palm = hv(2);
    const pose = new AthletePose(this.size, {
      seed: this.seed,
      grip: {
        axis: across
          .clone()
          .multiplyScalar(0.8)
          .addScaledVector(forward, 0.6)
          .normalize(),
        palm: palm.clone(),
        offset: forward
          .clone()
          .multiplyScalar(0.078)
          .addScaledVector(palm, 0.03),
      },
    });
    if (this.pose)
      Object.assign(pose, { yaw: this.pose.yaw, hipYaw: this.pose.hipYaw });
    this.pose = pose;

    const shared = { uRim: this.rim, uKey: this.key, uSway: this.sway };
    const mesh = (geometry, material, order = 0) => {
      const m = new THREE.SkinnedMesh(geometry, material);
      m.bind(skeleton, new THREE.Matrix4());
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      m.renderOrder = order;
      this.body.add(m);
      return m;
    };
    // ---- skin
    const [bodyRange, shoulderRange] = [
      roster.skinRanges.body,
      roster.skinRanges.shoulders,
    ];
    const skinIndex = d['skin.index'].subarray(
      0,
      look.sleeves ? bodyRange[1] : shoulderRange[0] + shoulderRange[1],
    );
    const skinNormals = smoothNormals(me.skin, d['skin.index']);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(me.skin, 3));
    sg.setAttribute('normal', new THREE.BufferAttribute(skinNormals, 3));
    sg.setAttribute(
      'color',
      new THREE.BufferAttribute(paintSkin(look, me.info.male > 0.5), 3),
    );
    sg.setAttribute('skinIndex', new THREE.BufferAttribute(d['skin.bones'], 4));
    sg.setAttribute(
      'skinWeight',
      new THREE.BufferAttribute(d['skin.weights'], 4, true),
    );
    sg.setIndex(new THREE.BufferAttribute(skinIndex, 1));
    sg.morphTargetsRelative = true;
    sg.morphAttributes.position = ['blink', 'smile', 'effort'].map((name) => {
      const move = new Float32Array(me.skin.length);
      const at = d[`morph.${name}.index`];
      const by = d[`morph.${name}.move`];
      at.forEach((v, i) => {
        for (let k = 0; k < 3; k++)
          move[v * 3 + k] = by[i * 3 + k] / roster.scale;
      });
      return new THREE.BufferAttribute(move, 3);
    });
    this.skin = mesh(sg, skinMaterial(shared));
    this.skin.updateMorphTargets();

    // ---- clothes
    const parts = [
      'shirt',
      look.skirt ? 'skirt' : 'shorts',
      'sock',
      'shoe',
      'sole',
      'lace',
    ];
    if (look.sleeves) parts.splice(1, 0, 'sleeves');
    const chunks = parts.map((p) =>
      d['cloth.index'].subarray(
        roster.clothRanges[p][0],
        roster.clothRanges[p][0] + roster.clothRanges[p][1],
      ),
    );
    const clothIndex = new Uint16Array(
      chunks.reduce((s, c) => s + c.length, 0),
    );
    chunks.reduce((o, c) => (clothIndex.set(c, o), o + c.length), 0);
    const { kit } = look;
    const tones = {
      shirt: '#ffffff',
      shorts: '#ffffff',
      skirt: '#ffffff',
      sock: kit.socks,
      shoe: kit.shoes,
      sole: kit.sole,
      lace: kit.trim,
    };
    const tint = roster.parts.map((p) => new THREE.Color(tones[p]));
    const heel = new THREE.Color(kit.trim);
    const cc = new Float32Array(roster.counts.cloth * 3);
    const extra = d['cloth.extra'].slice();
    const c = new THREE.Color();
    for (let i = 0; i < roster.counts.cloth; i++) {
      const p = roster.parts[d['cloth.part'][i]];
      c.copy(tint[d['cloth.part'][i]]);
      if (p === 'shoe') {
        const ankle = me.joints[me.cloth[i * 3] < 0 ? 'ankleL' : 'ankleR'];
        if (me.cloth[i * 3 + 2] > ankle.z + 0.012) c.copy(heel);
        else if (extra[i * 4] < 60) c.copy(heel);
      }
      if (!['shirt', 'shorts', 'skirt'].includes(p))
        extra[i * 4] = p === 'sock' && kit.sockTrim ? extra[i * 4] : 255;
      const ao = lerp(0.35, 1, extra[i * 4 + 2] / 255);
      cc.set([c.r * ao, c.g * ao, c.b * ao], i * 3);
      const hem = smooth(
        (me.joints.pelvis.y + 0.17 - me.cloth[i * 3 + 1]) / 0.1,
      );
      const over =
        p === 'shirt'
          ? lerp(0.01, 0.036, hem)
          : p === 'shorts' || p === 'skirt'
            ? 0.016
            : p === 'sock' || p === 'shoe'
              ? 0.006
              : 0;
      extra[i * 4 + 3] = (over / LAYER) * 255;
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(me.cloth, 3));
    cg.setAttribute(
      'normal',
      new THREE.BufferAttribute(
        smoothNormals(me.cloth, d['cloth.index'], d['cloth.weld']),
        3,
      ),
    );
    cg.setAttribute('uv', new THREE.BufferAttribute(d['cloth.uv'], 2, true));
    cg.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    cg.setAttribute('extra', new THREE.BufferAttribute(extra, 4, true));
    cg.setAttribute(
      'skinIndex',
      new THREE.BufferAttribute(d['cloth.bones'], 4),
    );
    cg.setAttribute(
      'skinWeight',
      new THREE.BufferAttribute(d['cloth.weights'], 4, true),
    );
    cg.setIndex(new THREE.BufferAttribute(clothIndex, 1));
    this.cloth = mesh(cg, clothMaterial(kit, shared, kit.trim));

    this.addHead(shared, me, skinNormals);
    this.racket = racketMesh(look.racket);
    this.body.add(this.racket);
    if (look.gear.wristband) this.addWristband(look.gear.wristband);
    this.tail ||= { x: 0, z: 0, vx: 0, vz: 0 };
    this.blink = 1.5 + (this.seed % 3);
    this.gaze = [0, 0];
    this.shake = V();
  }
  /** Everything fixed to the skull: hair, brows, eyes, headgear. */
  addHead(shared, me, normals) {
    const { look } = this;
    const d = roster.data;
    const J = me.joints;
    const head = this.bone.head;
    const fixed = new THREE.Group();
    fixed.position.copy(J.head).negate();
    head.add(fixed);
    this.headFixed = fixed;
    const add = (geometry, material, parent = fixed) => {
      const m = new THREE.Mesh(geometry, material);
      m.castShadow = true;
      m.frustumCulled = false;
      parent.add(m);
      return m;
    };
    const eye = J.eyeL.clone().add(J.eyeR).multiplyScalar(0.5);
    const centre = V(0, eye.y + 0.028, J.head.z + 0.004);
    const skull = new Skull(me.skin, d['skin.scalp'], centre);
    this.skull = skull;
    const source = {
      positions: me.skin,
      normals,
      index: d['skin.index'],
      limit: roster.skinRanges.body[1],
    };
    const mouth = V(0, eye.y - 0.066, 0);
    const material = hairMaterial(shared);
    this.hairMaterial = material;
    const {
      head: top,
      tail,
      tie,
    } = growHair(source, d['skin.scalp'], skull, look, this.detail);
    if (top) add(top.geometry(), material);
    const beard = growBeard(source, d['skin.mask'], skull, look, mouth);
    if (beard) add(beard.geometry(), material).castShadow = false;
    this.brows = browPatch(
      source,
      d['skin.scalp'],
      look,
      look.browWeight ?? lerp(0.72, 1, me.info.male),
    );
    this.brows.frustumCulled = false;
    this.brows.renderOrder = 2;
    fixed.add(this.brows);
    this.tailGroup = null;
    if (tail) {
      this.tailGroup = new THREE.Group();
      this.tailGroup.position.copy(tie);
      fixed.add(this.tailGroup);
      const m = add(tail.geometry(), material, this.tailGroup);
      m.position.copy(tie).negate();
      const band = add(
        new THREE.TorusGeometry(0.0125, 0.005, 6, 14),
        new THREE.MeshStandardMaterial({
          color: look.gear.tie || look.kit.trim,
          roughness: 0.8,
        }),
        this.tailGroup,
      );
      band.rotation.x = Math.PI / 2;
    }
    const e = me.info.eyes;
    const shine = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.06,
      envMapIntensity: 1.1,
    });
    this.eyes = [0, 4].map((o) => {
      const m = add(eyeball(e[o + 3] * 0.985, look.eyes), shine);
      m.position.set(e[o], e[o + 1], e[o + 2]);
      m.castShadow = false;
      return m;
    });
    this.addHeadgear(add, skull, me);
  }
  addHeadgear(add, skull, me) {
    const { gear, style } = this.look;
    const bulk =
      {
        bald: 0.002,
        buzz: 0.003,
        fringe: 0.003,
        short: 0.009,
        quiff: 0.008,
        curly: 0.013,
        afro: 0.02,
      }[style] ?? 0.008;
    /** A band of cloth round the skull between two heights. */
    const band = (
      rows,
      color,
      { from = -1, to = 1, steps = 48, roughness = 0.9 } = {},
    ) => {
      const position = [];
      const index = [];
      rows.forEach(([up, gap], r) => {
        for (let i = 0; i <= steps; i++) {
          const a = lerp(from, to, i / steps);
          const dip = 0.05 * Math.cos(a * Math.PI);
          position.push(...skull.point(a, up + dip, gap).toArray());
          if (r && i) {
            const q = r * (steps + 1) + i;
            const p = q - steps - 1;
            index.push(p - 1, q - 1, p, p, q - 1, q);
          }
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      g.setIndex(index);
      g.computeVertexNormals();
      return add(
        g,
        new THREE.MeshStandardMaterial({
          color,
          roughness,
          side: THREE.DoubleSide,
        }),
      );
    };
    if (gear.headband)
      band(
        [
          [0.31, bulk],
          [0.315, bulk + 0.005],
          [0.43, bulk + 0.005],
          [0.435, bulk],
        ],
        gear.headband,
      );
    if (gear.cap) {
      band(
        [
          [0.3, 0.008],
          [0.31, 0.013],
          [0.45, 0.016],
          [0.6, 0.017],
          [0.75, 0.017],
          [0.88, 0.016],
          [0.949, 0.015],
        ],
        gear.cap,
      );
      const brim = [];
      const index = [];
      const N = 18;
      for (let r = 0; r < 4; r++)
        for (let i = 0; i <= N; i++) {
          const a = lerp(-0.36, 0.36, i / N);
          const p = skull.point(a, 0.31 + 0.05 * Math.cos(a * Math.PI), 0.012);
          const out = (r / 3) * 0.072 * Math.cos((a / 0.36) * 1.35);
          brim.push(
            p.x * (1 + out * 1.5),
            p.y - out * 0.28 - a * a * 0.05 * (r / 3),
            p.z - out,
          );
          if (r && i) {
            const q = r * (N + 1) + i;
            index.push(q - N - 2, q - 1, q - N - 1, q - N - 1, q - 1, q);
          }
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(brim, 3));
      g.setIndex(index);
      g.computeVertexNormals();
      add(
        g,
        new THREE.MeshStandardMaterial({
          color: gear.cap,
          roughness: 0.85,
          side: THREE.DoubleSide,
        }),
      );
    }
    const J = me.joints;
    const e = me.info.eyes;
    const front = Math.min(e[2] - e[3], e[6] - e[7]) - 0.0125;
    if (gear.glasses) {
      const m = new THREE.MeshStandardMaterial({
        color: gear.glasses,
        roughness: 0.3,
        metalness: 0.2,
      });
      for (const o of [0, 4]) {
        const rim = add(new THREE.TorusGeometry(0.0225, 0.0017, 7, 28), m);
        rim.scale.y = 0.82;
        rim.position.set(e[o] * 1.04, e[o + 1] - 0.002, front);
        const s = Math.sign(e[o]);
        const arm = new THREE.QuadraticBezierCurve3(
          V(s * 0.0565, e[o + 1] + 0.002, front + 0.002),
          V(s * 0.077, e[o + 1] + 0.003, front + 0.03),
          V(s * 0.079, e[o + 1] - 0.002, J.head.z + 0.02),
        );
        add(new THREE.TubeGeometry(arm, 10, 0.0016, 6), m);
        const glass = add(
          new THREE.CircleGeometry(0.0215, 24),
          new THREE.MeshStandardMaterial({
            color: '#dfeeee',
            transparent: true,
            opacity: 0.14,
            roughness: 0.02,
            metalness: 0.4,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        glass.scale.y = 0.82;
        glass.position.copy(rim.position);
        glass.castShadow = false;
      }
      const bridge = new THREE.QuadraticBezierCurve3(
        V(-0.0105, e[1] + 0.002, front),
        V(0, e[1] + 0.0075, front - 0.002),
        V(0.0105, e[1] + 0.002, front),
      );
      add(new THREE.TubeGeometry(bridge, 8, 0.0015, 6), m);
    }
    if (gear.goggles) {
      const position = [];
      const index = [];
      const N = 26;
      const y = (e[1] + e[5]) / 2;
      [
        [-0.021, 0.93],
        [-0.016, 1],
        [0.018, 1.0],
        [0.024, 0.94],
      ].forEach(([dy, k], r) => {
        for (let i = 0; i <= N; i++) {
          const a = lerp(-1, 1, i / N);
          const nose =
            Math.exp(-((a / 0.12) ** 2)) *
            0.012 *
            (r === 0 ? 1 : r === 1 ? 0.7 : 0);
          position.push(
            Math.sin(a * 1.32) * 0.0785 * k,
            y + dy + nose,
            front - 0.004 + (1 - Math.cos(a * 1.32)) * 0.062 + (1 - k) * 0.03,
          );
          if (r && i) {
            const q = r * (N + 1) + i;
            index.push(q - N - 2, q - 1, q - N - 1, q - N - 1, q - 1, q);
          }
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      g.setIndex(index);
      g.computeVertexNormals();
      add(
        g,
        new THREE.MeshStandardMaterial({
          color: gear.goggles,
          transparent: true,
          opacity: 0.55,
          roughness: 0.05,
          metalness: 0.55,
          side: THREE.DoubleSide,
          envMapIntensity: 1.6,
        }),
      );
      const strap = [];
      for (let i = 0; i <= 20; i++) {
        const a = lerp(0.4, 1.6, i / 20);
        const p = skull.point(a > 1 ? a - 2 : a, 0.13, bulk + 0.003);
        strap.push(V(p.x, lerp(y, p.y, 0.4), p.z));
      }
      const tape = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(strap),
        40,
        0.0045,
        5,
      );
      add(
        tape,
        new THREE.MeshStandardMaterial({ color: '#15191a', roughness: 0.9 }),
      );
    }
  }
  addWristband(color) {
    const { joints: J, skin } = this.me;
    const dir = J.wristR.clone().sub(J.elbowR);
    const centre = J.elbowR.clone().addScaledVector(dir, 0.86);
    const axis = dir.clone().normalize();
    let r = 0;
    let n = 0;
    const p = V();
    for (let i = 0; i < skin.length; i += 3) {
      p.fromArray(skin, i).sub(centre);
      const t = p.dot(axis);
      if (Math.abs(t) < 0.012 && p.length() < 0.07) {
        r += p.addScaledVector(axis, -t).length();
        n++;
      }
    }
    r = n ? r / n : 0.03;
    const profile = [
      [-0.028, r + 0.001],
      [-0.026, r + 0.006],
      [0, r + 0.0075],
      [0.026, r + 0.006],
      [0.028, r + 0.001],
    ].map(([y, x]) => new THREE.Vector2(x, y));
    const m = new THREE.Mesh(
      new THREE.LatheGeometry(profile, 18),
      new THREE.MeshStandardMaterial({ color, roughness: 0.95 }),
    );
    m.quaternion.setFromUnitVectors(V(0, 1, 0), axis);
    m.position.copy(centre).sub(J.elbowR);
    m.castShadow = true;
    this.bone.twistR.add(m);
  }
  setLook(look) {
    this.clear();
    this.look = fullLook(look);
    this.dress();
  }
  update(p, ball, dt) {
    this.group.position.set(p.x, 0, p.z);
    this.pose.update(p, ball, dt);
    this.body.rotation.y = this.pose.yaw;
    this.apply(p, dt);
  }
  apply(p, dt) {
    const { pose, bone, bind } = this;
    const { joints: J, q } = pose;
    const quat = new THREE.Quaternion();
    const set = (name, position, quaternion) => {
      bone[name].position.copy(position);
      bone[name].quaternion.copy(quaternion);
    };
    set('pelvis', J.pelvis, q.pelvis);
    set('spine', J.spine, quat.copy(q.pelvis).slerp(q.chest, 0.55));
    set('chest', J.chest, q.chest);
    set('neck', J.neck, quat.copy(q.chest).slerp(q.head, 0.5));
    set('head', J.head, q.head);
    const dir = V();
    const bend = V();
    const span = V();
    const joint = {
      arm: new THREE.Quaternion(),
      fore: new THREE.Quaternion(),
      thigh: new THREE.Quaternion(),
      shin: new THREE.Quaternion(),
    };
    'LR'.split('').forEach((s, i) => {
      const b = bind[s];
      set(`clavicle${s}`, J.clavicles[i], q.clavicles[i]);
      // Arms bend in one plane; both halves share it so the elbow stays clean.
      span.copy(J.hands[i]).sub(J.shoulders[i]).normalize();
      dir.copy(J.elbows[i]).sub(J.shoulders[i]);
      bend.copy(dir).addScaledVector(span, -dir.dot(span));
      if (bend.length() < 0.012) bend.copy(J.elbowPoles[i]);
      frame(joint.arm, dir, bend).multiply(b.arm);
      dir.copy(J.hands[i]).sub(J.elbows[i]);
      frame(joint.fore, dir, bend).multiply(b.fore);
      set(`arm${s}`, J.shoulders[i], joint.arm);
      set(`fore${s}`, J.elbows[i], joint.fore);
      const hand = i ? q.racketHand : joint.fore;
      set(`hand${s}`, J.hands[i], hand);
      // Forearm bones roll over each other: share the wrist's turn along the arm.
      const rel = joint.fore.clone().invert().multiply(hand);
      const along =
        rel.x * b.foreDir.x + rel.y * b.foreDir.y + rel.z * b.foreDir.z;
      const twist = new THREE.Quaternion(
        b.foreDir.x * along,
        b.foreDir.y * along,
        b.foreDir.z * along,
        rel.w,
      ).normalize();
      set(
        `twist${s}`,
        J.elbows[i],
        quat
          .copy(joint.fore)
          .multiply(new THREE.Quaternion().slerp(twist, 0.6)),
      );
      set(
        `halfElbow${s}`,
        J.elbows[i],
        quat.copy(joint.arm).slerp(joint.fore, 0.5),
      );
      set(
        `halfShoulder${s}`,
        J.shoulders[i],
        quat.copy(q.clavicles[i]).slerp(joint.arm, 0.5),
      );
      dir.copy(J.knees[i]).sub(J.hips[i]);
      frame(joint.thigh, dir, J.kneePoles[i]).multiply(b.thigh);
      dir.copy(J.feet[i]).sub(J.knees[i]);
      frame(joint.shin, dir, J.kneePoles[i]).multiply(b.shin);
      set(`thigh${s}`, J.hips[i], joint.thigh);
      set(`shin${s}`, J.knees[i], joint.shin);
      set(
        `halfHip${s}`,
        J.hips[i],
        quat.copy(q.pelvis).slerp(joint.thigh, 0.5),
      );
      set(
        `halfKnee${s}`,
        J.knees[i],
        quat.copy(joint.thigh).slerp(joint.shin, 0.5),
      );
      set(`foot${s}`, J.feet[i], q.feet[i]);
      const toe = this.me.joints[`toe${s}`]
        .clone()
        .sub(this.me.joints[`ankle${s}`])
        .applyQuaternion(q.feet[i])
        .add(J.feet[i]);
      const flat = new THREE.Quaternion().setFromAxisAngle(
        V(1, 0, 0),
        pose.toe[i] * 0.85,
      );
      set(`toe${s}`, toe, quat.copy(q.feet[i]).multiply(flat));
    });
    frameM.makeBasis(
      V().crossVectors(J.racketAxis, J.racketFace).normalize(),
      J.racketAxis,
      J.racketFace,
    );
    this.racket.position.copy(J.racket);
    this.racket.quaternion.setFromRotationMatrix(frameM);

    // Face: blink, strain at contact, grin after a good one.
    this.blink -= dt;
    if (this.blink < -0.13)
      this.blink =
        1.4 + ((((this.blink * 7919 + this.seed * 13.7) % 3) + 3) % 3);
    const m = this.skin.morphTargetInfluences;
    if (m) {
      m[0] = this.blink < 0 ? Math.sin((-this.blink / 0.13) * Math.PI) : 0;
      m[1] = clamp(pose.joy * 0.9, 0, 1);
      m[2] = clamp((pose.effort - 0.25) * 1.15, 0, 1) * (1 - m[1]);
      this.brows.position.y = -0.0035 * m[2] + 0.001 * m[1];
    }
    this.gaze[0] +=
      (clamp(pose.s.lookX - 0.92 * pose.s.lookX, -0.3, 0.3) - this.gaze[0]) *
      Math.min(1, dt * 14);
    for (const e of this.eyes)
      e.rotation.set(
        clamp(pose.s.lookY * 0.35, -0.3, 0.2),
        this.gaze[0] * 2,
        0,
      );
    this.skin.material.roughness = lerp(0.58, 0.4, 1 - (p.stamina ?? 1));

    if (dt > 0) {
      const h = Math.min(dt, 1 / 30);
      // Loose cloth lags behind the body and settles.
      const cos = Math.cos(pose.yaw);
      const sin = Math.sin(pose.yaw);
      const ax = -pose.s.ax * 0.0021 - pose.s.vx * 0.0026;
      const az = -pose.s.az * 0.0021 - pose.s.vz * 0.0026;
      const goal = dir
        .set(
          ax * cos - az * sin,
          0.004 * Math.abs(pose.s.pace - 2) - 0.004,
          ax * sin + az * cos,
        )
        .clampLength(0, 0.045);
      if (p.dive) goal.y -= 0.03;
      this.shake
        .addScaledVector(bend.copy(goal).sub(this.sway.value), h * 260)
        .multiplyScalar(Math.exp(-h * 13));
      this.sway.value.addScaledVector(this.shake, h);
      const t = this.tail;
      const hx = pose.s.vx * cos - pose.s.vz * sin;
      const hz = pose.s.vx * sin + pose.s.vz * cos;
      const kick = pose.s.twist * 0.5 + pose.s.lookX * 0.4;
      t.vx += ((-hx * 0.09 - kick * 0.3 - t.x) * 70 - t.vx * 6) * h;
      t.vz +=
        ((hz * 0.1 + (pose.strideTwist || 0) * 0.08 - t.z) * 70 - t.vz * 6) * h;
      t.x = clamp(t.x + t.vx * h, -0.9, 0.9);
      t.z = clamp(t.z + t.vz * h, -0.7, 0.9);
    }
    if (this.tailGroup) {
      // Hang towards the floor whatever the head is doing.
      quat.copy(q.head).invert().slerp(new THREE.Quaternion(), 0.45);
      this.tailGroup.quaternion
        .setFromEuler(new THREE.Euler(this.tail.z, 0, this.tail.x))
        .premultiply(quat);
    }
  }
  /** World position of the centre of the strings. */
  stringBed(out = V()) {
    this.group.updateWorldMatrix(true, true);
    return this.racket.localToWorld(out.set(0, RACKET, 0));
  }
  clear() {
    this.body.traverse((o) => {
      if (o === this.body) return;
      o.geometry?.dispose();
      if (o.material) {
        if (o.material.map && o.material.map !== this.hairMaterial?.map)
          o.material.map.dispose();
        o.material.dispose();
      }
    });
    this.skeleton?.dispose();
    this.body.clear();
  }
  dispose() {
    this.clear();
    this.group.removeFromParent();
  }
}
