// Hair, brows and beards grown as strips of strands from the sculpted scalp.
import * as THREE from 'three';
import { clamp, lerp, seeded, smooth } from '../core/court.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** The skull as a radius for every direction, so hair can lie on any head. */
export class Skull {
  constructor(positions, scalp, centre) {
    this.centre = centre;
    this.w = 40;
    this.h = 22;
    const n = this.w * (this.h + 1);
    const sum = new Float32Array(n);
    const weight = new Float32Array(n);
    const d = V();
    for (let i = 0; i < positions.length / 3; i++) {
      if (scalp[i * 4 + 2] < 128) continue;
      d.fromArray(positions, i * 3).sub(centre);
      const r = d.length();
      const [u, v] = this.uv(d);
      const iu = Math.floor(u);
      const iv = Math.floor(v);
      for (let a = -1; a <= 2; a++)
        for (let b = -1; b <= 2; b++) {
          const y = iv + b;
          if (y < 0 || y > this.h) continue;
          const x = (((iu + a) % this.w) + this.w) % this.w;
          const k = Math.exp(-((iu + a - u) ** 2 + (y - v) ** 2) * 2.2);
          sum[y * this.w + x] += r * k;
          weight[y * this.w + x] += k;
        }
    }
    this.r = sum;
    let fallback = 0.1;
    for (let i = 0; i < n; i++) {
      if (weight[i] > 1e-4) fallback = this.r[i] = sum[i] / weight[i];
      else this.r[i] = fallback;
    }
  }
  uv(d) {
    const l = d.length() || 1;
    return [
      ((Math.atan2(d.x, -d.z) / (Math.PI * 2) + 1) % 1) * this.w,
      (Math.acos(clamp(d.y / l, -1, 1)) / Math.PI) * this.h,
    ];
  }
  radius(d) {
    const [u, v] = this.uv(d);
    const x = Math.floor(u);
    const y = Math.min(this.h - 1, Math.floor(v));
    const fx = u - x;
    const fy = v - y;
    const at = (a, b) => this.r[b * this.w + (a % this.w)];
    return lerp(
      lerp(at(x, y), at(x + 1, y), fx),
      lerp(at(x, y + 1), at(x + 1, y + 1), fx),
      fy,
    );
  }
  /** Keep a point at least `gap` above the scalp. */
  clear(p, gap) {
    const d = p.clone().sub(this.centre);
    const r = this.radius(d) + gap;
    if (d.length() < r) p.copy(d.setLength(r).add(this.centre));
    return p;
  }
  /** Point on the scalp from azimuth (0 front, ±1 back) and height (0..1). */
  point(azimuth, up, gap = 0) {
    const e = lerp(-0.6, Math.PI / 2, up);
    const d = V(
      Math.sin(azimuth * Math.PI) * Math.cos(e),
      Math.sin(e),
      -Math.cos(azimuth * Math.PI) * Math.cos(e),
    );
    return d.setLength(this.radius(d) + gap).add(this.centre);
  }
}

const HAIRLINE = [
  [0, 0.8],
  [0.2, 0.805],
  [0.32, 0.72],
  [0.4, 0.58],
  [0.46, 0.44],
  [0.52, 0.52],
  [0.62, 0.4],
  [0.76, 0.22],
  [1, 0.12],
];
export function hairline(azimuth, recede = 0) {
  let i = 1;
  while (i < HAIRLINE.length - 1 && HAIRLINE[i][0] < azimuth) i++;
  const [a, x] = HAIRLINE[i - 1];
  const [b, y] = HAIRLINE[i];
  const t = clamp((azimuth - a) / (b - a), 0, 1);
  return lerp(x, y, t) + recede * 0.1 * smooth((0.42 - azimuth) / 0.2);
}
/** How much of the scalp shows hair colour under the strands, 0..1. */
export function scalpCover(style, azimuth, up, recede = 0) {
  if (style === 'bald') return 0;
  const edge = smooth((up - hairline(azimuth, recede) + 0.02) / 0.05);
  if (style === 'fringe') return edge * smooth((0.72 - up) / 0.08);
  if (style === 'mohawk') return edge * 0.55;
  if (style === 'buzz') return edge * 0.8;
  return edge;
}

let sheet;
/** Four strand textures side by side: fine, wispy, dense and curl. */
function strandSheet() {
  if (sheet || typeof document === 'undefined') return sheet;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  const rand = seeded(17);
  for (let k = 0; k < 4; k++) {
    const x0 = k * 128;
    const count = [46, 26, 74, 40][k];
    for (let i = 0; i < count; i++) {
      const x = x0 + 9 + rand() * 110;
      const tip = 256 * (k === 2 ? 0.8 + rand() * 0.2 : 0.55 + rand() * 0.45);
      const tone = 150 + rand() * 105;
      const w = k === 2 ? 3.4 + rand() * 3 : 1.6 + rand() * 2.6;
      const bend = (rand() - 0.5) * (k === 3 ? 30 : 14);
      const f = g.createLinearGradient(0, 0, 0, tip);
      f.addColorStop(0, `rgba(${tone},${tone},${tone},1)`);
      f.addColorStop(0.75, `rgba(${tone},${tone},${tone},1)`);
      f.addColorStop(1, `rgba(${tone},${tone},${tone},0)`);
      g.strokeStyle = f;
      g.lineWidth = w;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, -4);
      g.quadraticCurveTo(
        x + bend,
        tip * 0.5,
        clamp(x + bend * 0.4, x0 + 4, x0 + 124),
        tip,
      );
      g.stroke();
    }
  }
  // The last tile is a tangle of curls for tight hair.
  g.clearRect(384, 0, 128, 256);
  for (let i = 0; i < 90; i++) {
    const x = 384 + 16 + rand() * 96;
    const y = 22 + rand() * 212;
    const tone = 150 + rand() * 105;
    g.strokeStyle = `rgb(${tone},${tone},${tone})`;
    g.lineWidth = 2.6 + rand() * 2;
    g.beginPath();
    const r = 5 + rand() * 7;
    const a = rand() * 6.3;
    g.ellipse(x, y, r, r * 1.6, a, 0, 4.2 + rand() * 1.8);
    g.stroke();
  }
  sheet = new THREE.CanvasTexture(c);
  sheet.colorSpace = THREE.SRGBColorSpace;
  sheet.flipY = false;
  sheet.anisotropy = 4;
  return sheet;
}

/** Collects strips, each a short ribbon with a strand direction. */
export class Strands {
  constructor(centre) {
    this.centre = centre;
    this.position = [];
    this.normal = [];
    this.tangent = [];
    this.uv = [];
    this.color = [];
    this.index = [];
  }
  /** `path` is an array of points from root to tip. */
  strip(
    path,
    width,
    color,
    { sheet: k = 0, out, shade = 1, taper = 0.75, flat = 0.75 } = {},
  ) {
    const base = this.position.length / 3;
    const n = path.length;
    const side = V();
    const t = V();
    const nrm = V();
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      t.copy(path[Math.min(n - 1, i + 1)])
        .sub(path[Math.max(0, i - 1)])
        .normalize();
      nrm
        .copy(out || path[i])
        .sub(out ? V() : this.centre)
        .normalize();
      side.crossVectors(t, nrm).normalize();
      const face = V().crossVectors(side, t).normalize();
      nrm.lerp(face, 1 - flat).normalize();
      const w = width * 0.5 * lerp(1, taper, f);
      const tone = shade * lerp(0.62, 1.12, smooth(f * 1.4));
      for (const s of [-1, 1]) {
        this.position.push(
          path[i].x + side.x * w * s,
          path[i].y + side.y * w * s,
          path[i].z + side.z * w * s,
        );
        const lean = nrm
          .clone()
          .addScaledVector(side, s * 0.35)
          .normalize();
        this.normal.push(lean.x, lean.y, lean.z);
        this.tangent.push(t.x, t.y, t.z);
        this.uv.push((k + 0.5 + s * 0.47) / 4, f * 0.97 + 0.01);
        this.color.push(color.r * tone, color.g * tone, color.b * tone);
      }
      if (i) {
        const a = base + i * 2;
        this.index.push(a - 2, a - 1, a, a - 1, a + 1, a);
      }
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(this.position, 3),
    );
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('strand', new THREE.Float32BufferAttribute(this.tangent, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setIndex(this.index);
    return g;
  }
}

export function hairMaterial(shared) {
  const m = new THREE.MeshStandardMaterial({
    map: strandSheet(),
    vertexColors: true,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.62,
    envMapIntensity: 0.5,
  });
  m.alphaToCoverage = true;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 strand; varying vec3 vStrand;',
      )
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\nvStrand = normalMatrix * strand;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uKey; uniform vec3 uRim; varying vec3 vStrand;',
      )
      // Keep strands their full width as they shrink with distance.
      .replace(
        '#include <alphatest_fragment>',
        `vec2 hs = vMapUv * vec2(512., 256.);
        vec2 hx = dFdx(hs), hy = dFdy(hs);
        float mip = max(0., .5 * log2(max(dot(hx, hx), dot(hy, hy))));
        diffuseColor.a *= 1. + mip * .3;
        diffuseColor.a = clamp((diffuseColor.a - alphaTest) / max(fwidth(diffuseColor.a), .0001) + .5, 0., 1.);
        if (diffuseColor.a < .02) discard;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `vec3 hv = normalize(vViewPosition);
        vec3 ht = normalize(vStrand);
        float th = dot(ht, normalize(uKey + hv));
        float band = pow(max(0.0, sqrt(max(0.0, 1.0 - th * th))), 70.0) * saturate(dot(normalize(normal), uKey) * 0.7 + 0.3);
        outgoingLight += (diffuseColor.rgb * 1.6 + 0.05) * band * 0.75;
        float he = 1.0 - saturate(abs(dot(normalize(normal), hv)));
        outgoingLight += uRim * he * he * he * (0.25 + diffuseColor.rgb);
        #include <opaque_fragment>`,
      );
  };
  return m;
}

/** Evenly scattered points on the triangles where `mask(i)` is above zero. */
function scatter({ positions, normals, index, limit }, mask, count, rand) {
  const area = [];
  let total = 0;
  const a = V();
  const b = V();
  const c = V();
  for (let t = 0; t < limit; t += 3) {
    const [i, j, k] = [index[t], index[t + 1], index[t + 2]];
    const m = Math.min(mask(i), mask(j), mask(k));
    if (m <= 0) continue;
    a.fromArray(positions, i * 3);
    b.fromArray(positions, j * 3).sub(a);
    c.fromArray(positions, k * 3).sub(a);
    total += b.cross(c).length() * m;
    area.push([total, i, j, k]);
  }
  const out = [];
  if (!area.length) return out;
  for (let n = 0; n < count; n++) {
    const pick = ((n + rand()) / count) * total;
    let lo = 0;
    let hi = area.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (area[mid][0] < pick) lo = mid + 1;
      else hi = mid;
    }
    const [, i, j, k] = area[lo];
    let u = rand();
    let v = rand();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const p = V();
    const nn = V();
    for (const [q, w] of [
      [i, 1 - u - v],
      [j, u],
      [k, v],
    ]) {
      p.addScaledVector(a.fromArray(positions, q * 3), w);
      nn.addScaledVector(b.fromArray(normals, q * 3), w);
    }
    out.push({ p, n: nn.normalize(), i });
  }
  return out;
}

/**
 * Grow a hairstyle. Returns { head, tail } strands; the tail hangs from `tie`
 * and swings on its own.
 */
export function growHair(mesh, scalp, skull, look, detail = 1) {
  const rand = seeded(31);
  const base = new THREE.Color(look.hair);
  const { style } = look;
  const head = new Strands(skull.centre);
  const tail = new Strands(skull.centre);
  const recede = look.recede || 0;
  const cover = (i) =>
    scalp[i * 4 + 2] < 128
      ? 0
      : scalpCover(style, scalp[i * 4] / 255, scalp[i * 4 + 1] / 255, recede) >
          0.55
        ? 1
        : 0;
  const jitter = () => 0.86 + rand() * 0.28;
  const flow = (
    root,
    n,
    dir,
    length,
    steps,
    { gap = 0.004, gravity = 0.4, curl = 0, spin = 0, lift = 0.3 } = {},
  ) => {
    const p = root.clone().addScaledVector(n, 0.001);
    const d = dir.clone().addScaledVector(n, lift).normalize();
    const path = [p.clone()];
    const phase = rand() * 6.28;
    for (let s = 1; s <= steps; s++) {
      d.y -= gravity / steps;
      d.normalize();
      p.addScaledVector(d, length / steps);
      skull.clear(p, gap * Math.min(1, s / 2));
      const q = p.clone();
      if (curl) {
        const a = phase + (s / steps) * spin;
        const x = V().crossVectors(d, n).normalize();
        const y = V().crossVectors(d, x);
        q.addScaledVector(x, Math.cos(a) * curl).addScaledVector(
          y,
          Math.sin(a) * curl,
        );
      }
      path.push(q);
    }
    return path;
  };
  const tie = skull.point(1, style === 'bun' ? 0.78 : 0.62, 0.012);
  const count = (n) => Math.round(n * detail);
  if (style === 'bald' || style === 'buzz')
    return { head: null, tail: null, tie };

  if (['pony', 'braid', 'bun', 'long'].includes(style)) {
    // Swept back over the skull to the tie.
    const goal = tie.clone().sub(skull.centre).normalize();
    for (const { p } of scatter(mesh, cover, count(620), rand)) {
      const from = p.clone().sub(skull.centre).normalize();
      const angle = from.angleTo(goal);
      const steps = Math.max(3, Math.round(angle * 4.5));
      const path = [p.clone()];
      const lift = 0.002 + rand() * 0.0065;
      const q = new THREE.Quaternion().setFromUnitVectors(from, goal);
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        const d = from
          .clone()
          .applyQuaternion(new THREE.Quaternion().slerp(q, f));
        path.push(
          d
            .setLength(
              skull.radius(d) +
                lift * Math.sin(Math.min(1, f * 1.6) * 1.57) +
                0.004 * f,
            )
            .add(skull.centre),
        );
      }
      head.strip(path, 0.0135, base, {
        sheet: 2,
        shade: jitter() * 0.95,
        taper: 0.7,
        flat: 0.88,
      });
    }
    // Loose wisps at the hairline.
    for (const { p, n, i } of scatter(
      mesh,
      (k) =>
        cover(k) &&
        Math.abs(scalp[k * 4 + 1] / 255 - hairline(scalp[k * 4] / 255)) < 0.05
          ? 1
          : 0,
      count(34),
      rand,
    )) {
      const az = scalp[i * 4] / 255;
      head.strip(
        flow(
          p,
          n,
          V(Math.sign(p.x) * 0.4, -0.7, az < 0.3 ? -0.4 : 0.1),
          0.018 + rand() * 0.03,
          4,
          { gravity: 0.5, lift: 0.25 },
        ),
        0.005,
        base,
        { sheet: 1, shade: jitter() },
      );
    }
    if (style === 'bun') {
      for (let i = 0; i < count(120); i++) {
        const a = rand() * 6.28;
        const tilt = V(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
        const path = [];
        const r = 0.024 + rand() * 0.011;
        const x = V(1, 0, 0).cross(tilt).normalize();
        const y = V().crossVectors(tilt, x);
        const c = tie.clone().addScaledVector(goal, 0.02);
        for (let s = 0; s <= 6; s++) {
          const b = a + (s / 6) * 2.4;
          path.push(
            c
              .clone()
              .addScaledVector(x, Math.cos(b) * r)
              .addScaledVector(y, Math.sin(b) * r),
          );
        }
        const strands = head;
        const keep = strands.centre;
        strands.centre = c;
        strands.strip(path, 0.013, base, { sheet: 2, shade: jitter() });
        strands.centre = keep;
      }
    } else {
      const length = { pony: 0.25, braid: 0.3, long: 0.15 }[style];
      tail.centre = tie.clone().add(V(0, -length * 0.5, -0.03));
      if (style === 'braid') {
        for (let k = 0; k < 3; k++)
          for (let i = 0; i < count(18); i++) {
            const path = [];
            const off = (rand() - 0.5) * 0.011;
            const off2 = (rand() - 0.5) * 0.009;
            for (let s = 0; s <= 22; s++) {
              const f = s / 22;
              const a = f * Math.PI * 6 + (k * Math.PI * 2) / 3;
              const w = 0.0125 * (1 - f * 0.45);
              path.push(
                tie
                  .clone()
                  .add(
                    V(
                      Math.sin(a) * w + off * (1 - f * 0.4),
                      -f * length,
                      0.012 +
                        Math.sin(f * 2.4) * 0.026 +
                        Math.sin(a * 2) * w * 0.55 +
                        off2,
                    ),
                  ),
              );
            }
            tail.strip(path, 0.012, base, {
              sheet: 2,
              shade: jitter(),
              taper: 0.55,
            });
          }
      } else
        for (let i = 0; i < count(70); i++) {
          const spread = V((rand() - 0.5) * 0.05, 0, rand() * 0.034);
          const long = length * (0.72 + rand() * 0.34);
          const path = [];
          for (let s = 0; s <= 7; s++) {
            const f = s / 7;
            path.push(
              tie
                .clone()
                .add(
                  V(
                    spread.x * Math.sin(f * 2.2) * 1.15,
                    0.012 * Math.sin(f * 3.1) - f * long,
                    0.014 + Math.sin(f * 1.9) * 0.034 + spread.z * f,
                  ),
                ),
            );
          }
          tail.strip(path, 0.017, base, {
            sheet: i % 3 ? 0 : 2,
            shade: jitter(),
            taper: 0.5,
          });
        }
    }
    return { head, tail, tie };
  }
  if (style === 'bob') {
    const drop = skull.centre.y - 0.098;
    for (const { p, n, i } of scatter(mesh, cover, count(560), rand)) {
      const az = Math.min(0.999, scalp[i * 4] / 255);
      const sign = Math.sign(p.x) || 1;
      // Away from a side parting, then straight down past the ears.
      const part = 0.018;
      const s = p.x > part ? 1 : -1;
      const dir = V(s * 0.85, -0.25, az < 0.35 ? 0.3 : 0.15);
      const wantAz = Math.max(az, 0.36);
      const path = [p.clone()];
      const steps = 9;
      const from = p.clone().sub(skull.centre).normalize();
      const down = V(
        Math.sin(wantAz * Math.PI) * (az > 0.94 ? sign : s),
        -0.06,
        -Math.cos(wantAz * Math.PI),
      ).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(from, down);
      const swing = from.angleTo(down);
      const lift = 0.006 + rand() * 0.012;
      const round = swing * 0.1 + Math.max(0, p.y - (skull.centre.y - 0.01));
      const total =
        Math.max(0.04, round + (skull.centre.y - drop)) *
        (0.94 + rand() * 0.08);
      for (let k = 1; k <= steps; k++) {
        const f = k / steps;
        const along = f * total;
        if (along < round) {
          const d = from
            .clone()
            .applyQuaternion(new THREE.Quaternion().slerp(q, along / round));
          path.push(d.setLength(skull.radius(d) + lift).add(skull.centre));
        } else {
          const d = down.clone();
          const edge = d.setLength(skull.radius(d) + lift).add(skull.centre);
          edge.y -= along - round;
          const tuck = smooth((along - round) / 0.12) * 0.014;
          edge.x -= Math.sign(edge.x) * tuck * 0.7;
          path.push(edge);
        }
      }
      head.strip(path, 0.018, base, {
        sheet: 2,
        shade: jitter(),
        taper: 0.85,
        flat: 0.8,
      });
      void dir;
      void n;
    }
    // A soft fringe.
    for (const { p, n } of scatter(
      mesh,
      (k) =>
        cover(k) && scalp[k * 4] / 255 < 0.22 && scalp[k * 4 + 1] / 255 < 0.88
          ? 1
          : 0,
      count(60),
      rand,
    ))
      head.strip(
        flow(
          p,
          n,
          V((p.x > 0.018 ? 1 : -1) * 0.7, -0.4, -0.5),
          0.045 + rand() * 0.015,
          5,
          { gravity: 0.9, gap: 0.006 },
        ),
        0.013,
        base,
        { sheet: 0, shade: jitter() },
      );
    return { head, tail: null, tie };
  }
  if (style === 'afro' || style === 'curly') {
    const afro = style === 'afro';
    if (afro) {
      // A dark core, then fuzzy patches laid over a cloud-shaped shell.
      const puff = look.puff ?? 0.05;
      const A = 34;
      const U = 13;
      const core = head.position.length / 3;
      for (let u = 0; u <= U; u++)
        for (let a = 0; a <= A; a++) {
          const az = (a / A) * 2 - 1;
          const line = hairline(Math.abs(az), recede);
          const e = lerp(line * 0.9 - 0.42, 0.97, u / U);
          const grow = puff * 0.62 * smooth(u / 2.6);
          const q = skull.point(
            az,
            clamp(e, -0.2, 0.97),
            grow - 0.004 + 0.003 * Math.sin(a * 2.1 + u * 3),
          );
          const nn = q.clone().sub(skull.centre).normalize();
          head.position.push(q.x, q.y, q.z);
          head.normal.push(nn.x, nn.y, nn.z);
          head.tangent.push(0, 1, 0);
          head.uv.push(0.74, 0.03);
          head.color.push(base.r * 0.5, base.g * 0.5, base.b * 0.5);
          if (u && a) {
            const k = core + u * (A + 1) + a;
            head.index.push(k - A - 2, k - A - 1, k - 1, k - A - 1, k, k - 1);
          }
        }
      for (const { p, i } of scatter(mesh, cover, count(1150), rand)) {
        const up = scalp[i * 4 + 1] / 255;
        const az = scalp[i * 4] / 255;
        const near = clamp((up - hairline(az, recede)) / 0.14, 0.12, 1);
        const d = p.clone().sub(skull.centre);
        const r = d.length() + near * puff * Math.sqrt(0.3 + rand() * 0.75);
        d.normalize();
        const a = V(rand() - 0.5, rand() - 0.5, rand() - 0.5)
          .cross(d)
          .normalize();
        const path = [];
        for (let s = 0; s <= 2; s++)
          path.push(
            d
              .clone()
              .addScaledVector(a, ((s - 1) * 0.011) / r)
              .setLength(r - Math.abs(s - 1) * 0.0022)
              .add(skull.centre),
          );
        const depth = clamp((r - p.distanceTo(skull.centre)) / 0.05, 0, 1);
        head.strip(path, 0.024, base, {
          sheet: 3,
          shade: jitter() * lerp(0.7, 1.1, depth),
          taper: 1,
          flat: 0.95,
        });
      }
      return { head, tail: null, tie };
    }
    for (const { p, n, i } of scatter(mesh, cover, count(560), rand)) {
      const up = scalp[i * 4 + 1] / 255;
      const az = scalp[i * 4] / 255;
      const near = clamp((up - hairline(az, recede)) / 0.16, 0.25, 1);
      const length =
        (afro ? 0.05 + rand() * 0.018 : 0.026 + rand() * 0.02) *
        near *
        (afro ? 1 : lerp(0.6, 1.25, up));
      const d = n
        .clone()
        .add(
          V((rand() - 0.5) * 0.7, (rand() - 0.2) * 0.5, (rand() - 0.5) * 0.7),
        );
      head.strip(
        flow(p, n, d, length, 7, {
          gravity: afro ? 0 : 0.5,
          lift: 0.9,
          curl: afro ? 0.0045 : 0.0055,
          spin: afro ? 11 : 9,
          gap: 0.002,
        }),
        afro ? 0.0125 : 0.0105,
        base,
        { sheet: 3, shade: jitter() * 0.92, taper: 0.9, flat: 0.92 },
      );
    }
    return { head, tail: null, tie };
  }
  if (style === 'mohawk') {
    const strip = (i) => (cover0(i) ? 1 : 0);
    const cover0 = (i) =>
      scalp[i * 4 + 2] >= 128 &&
      scalpCover('short', scalp[i * 4] / 255, scalp[i * 4 + 1] / 255) > 0.5 &&
      Math.abs(mesh.positions[i * 3] - skull.centre.x) < 0.024 &&
      scalp[i * 4 + 1] / 255 > 0.36;
    for (const { p, n } of scatter(mesh, strip, count(260), rand)) {
      const crest = smooth((p.y - skull.centre.y + 0.02) / 0.09);
      head.strip(
        flow(
          p,
          n,
          V((rand() - 0.5) * 0.16, 0.9, -0.15),
          lerp(0.03, 0.078, crest) * (0.85 + rand() * 0.25),
          5,
          { gravity: -0.1, lift: 1.5, gap: 0.002 },
        ),
        0.016,
        base,
        { sheet: 0, shade: jitter(), taper: 0.6, flat: 0.5 },
      );
    }
    return { head, tail: null, tie };
  }
  // Short cuts: short back and sides, with the top swept by style.
  const quiff = style === 'quiff';
  const silver = style === 'fringe';
  for (const { p, n, i } of scatter(
    mesh,
    cover,
    count(silver ? 260 : 640),
    rand,
  )) {
    const up = scalp[i * 4 + 1] / 255;
    const az = scalp[i * 4] / 255;
    const top = smooth((up - 0.66) / 0.2);
    const sx = Math.sign(p.x) || 1;
    const front = smooth((0.45 - az) / 0.3);
    const low = V(sx * 0.12, -0.75, 0.55);
    const crown = quiff
      ? V(0.22, 0.55, 0.5).lerp(V(0.2, 0.95, -0.05), front)
      : V(0.55, 0.1, -0.72);
    const dir = low
      .lerp(crown, top)
      .add(
        V((rand() - 0.5) * 0.22, (rand() - 0.5) * 0.14, (rand() - 0.5) * 0.22),
      );
    const near = clamp((up - hairline(az, recede)) / 0.08, 0.45, 1);
    const length =
      lerp(0.014, quiff ? lerp(0.034, 0.056, front) : 0.034, top) *
      near *
      (0.85 + rand() * 0.35);
    head.strip(
      flow(p, n, dir, length, 4, {
        gravity: quiff ? -0.1 : 0.3,
        lift: quiff ? lerp(0.15, 1.1, top * front) : lerp(0.12, 0.5, top),
        gap: 0.0035,
      }),
      lerp(0.0095, 0.014, top),
      base,
      { sheet: top > 0.5 ? 0 : 2, shade: jitter(), taper: 0.65, flat: 0.8 },
    );
  }
  return { head, tail: null, tie };
}

let browSheet;
/** Hand-drawn brow hairs, inner end on the left. */
function browTexture() {
  if (browSheet || typeof document === 'undefined') return browSheet;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d');
  const rand = seeded(5);
  g.lineCap = 'round';
  for (let i = 0; i < 260; i++) {
    const u = rand();
    const row = rand() * 2 - 1;
    const thick =
      lerp(0.62, 0.16, smooth((u - 0.35) / 0.65)) * smooth(u / 0.07 + 0.35);
    const x = 14 + u * 214;
    const y = 50 + row * thick * 34;
    const lean = lerp(1.25, 0.12, smooth(u / 0.4)) + row * 0.35;
    const l = lerp(17, 26, rand());
    g.strokeStyle = `rgba(255,255,255,${0.35 + rand() * 0.5})`;
    g.lineWidth = 1.3 + rand() * 1.3;
    g.beginPath();
    g.moveTo(x, y + 4);
    g.quadraticCurveTo(
      x + Math.cos(lean) * l * 0.5,
      y + 4 - Math.sin(lean) * l * 0.62,
      x + Math.cos(lean) * l,
      y + 4 - Math.sin(lean) * l * 0.8,
    );
    g.stroke();
  }
  browSheet = new THREE.CanvasTexture(c);
  browSheet.flipY = false;
  browSheet.anisotropy = 4;
  return browSheet;
}

/** Brows as a thin patch laid over the brow bone, so they never look like bristles. */
export function browPatch(mesh, scalp, look, heavy = 1) {
  const { positions, normals, index, limit } = mesh;
  // Fit the arch to this face.
  const m = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const r = [0, 0, 0];
  const hit = (i) => scalp[i * 4 + 3];
  for (let i = 0; i < positions.length / 3; i++) {
    const w = hit(i) / 255;
    if (w < 0.05) continue;
    const x = Math.abs(positions[i * 3]) * 20;
    const f = [1, x, x * x];
    for (let a = 0; a < 3; a++) {
      r[a] += w * f[a] * positions[i * 3 + 1];
      for (let b = 0; b < 3; b++) m[a][b] += w * f[a] * f[b];
    }
  }
  const det = (q) =>
    q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1]) -
    q[0][1] * (q[1][0] * q[2][2] - q[1][2] * q[2][0]) +
    q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0]);
  const D = det(m) || 1;
  const fit = [0, 1, 2].map(
    (k) => det(m.map((row, a) => row.map((v, b) => (b === k ? r[a] : v)))) / D,
  );
  const arch = (x) => fit[0] + fit[1] * x * 20 + fit[2] * x * x * 400;
  const near = [];
  for (let t = 0; t < limit; t += 3) {
    const tri = [index[t], index[t + 1], index[t + 2]];
    if (
      tri.every(
        (i) =>
          Math.abs(positions[i * 3 + 1] - arch(0.03)) < 0.034 &&
          Math.abs(positions[i * 3]) < 0.08 &&
          normals[i * 3 + 2] < 0.2,
      )
    )
      near.push(tri);
  }
  const project = (x, y) => {
    let best = null;
    for (const [a, b, c] of near) {
      const [ax, ay, bx, by, cx, cy] = [
        positions[a * 3],
        positions[a * 3 + 1],
        positions[b * 3],
        positions[b * 3 + 1],
        positions[c * 3],
        positions[c * 3 + 1],
      ];
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
      const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
      const w = 1 - u - v;
      if (u < -0.02 || v < -0.02 || w < -0.02) continue;
      const p = V();
      const n = V();
      for (const [i, k] of [
        [a, u],
        [b, v],
        [c, w],
      ]) {
        p.x += positions[i * 3] * k;
        p.y += positions[i * 3 + 1] * k;
        p.z += positions[i * 3 + 2] * k;
        n.x += normals[i * 3] * k;
        n.y += normals[i * 3 + 1] * k;
        n.z += normals[i * 3 + 2] * k;
      }
      if (!best || p.z < best.p.z) best = { p, n: n.normalize() };
    }
    return best;
  };
  const g = { position: [], normal: [], uv: [], index: [] };
  const N = 14;
  const tall = 0.0165 * heavy;
  for (const s of [-1, 1]) {
    let last = null;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const x = lerp(0.0085, 0.0565, u);
      const y = arch(x) - 0.0018;
      const rows = [0.5, 0, -0.5].map(
        (k) => project(s * x, y + k * tall) || last,
      );
      if (rows.some((q) => !q)) continue;
      last = rows[1];
      const base = g.position.length / 3;
      rows.forEach((q, k) => {
        const p = q.p.clone().addScaledVector(q.n, 0.0007);
        g.position.push(p.x, p.y, p.z);
        g.normal.push(q.n.x, q.n.y, q.n.z);
        g.uv.push(u, k / 2);
      });
      if (i && base >= 3)
        for (let k = 0; k < 2; k++) {
          const a = base - 3 + k;
          const quad = [a, base + k, a + 1, a + 1, base + k, base + k + 1];
          if (s > 0) quad.reverse();
          g.index.push(...quad);
        }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(g.position, 3),
  );
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(g.normal, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
  geometry.setIndex(g.index);
  const colour = new THREE.Color(look.brow || look.hair);
  if (!look.brow) colour.multiplyScalar(0.7);
  const material = new THREE.MeshStandardMaterial({
    color: colour,
    alphaMap: browTexture(),
    transparent: true,
    depthWrite: false,
    roughness: 0.8,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return new THREE.Mesh(geometry, material);
}

/** A beard, when there is one. */
export function growBeard(mesh, mask, skull, look, mouth) {
  if (!look.beard || look.beard === 'stubble') return null;
  const rand = seeded(53);
  const s = new Strands(skull.centre);
  const full = look.beard === 'full';
  const c = new THREE.Color(look.hair).multiplyScalar(0.9);
  const region = (i) => {
    if (mask[i * 4 + 2] < 105) return 0;
    if (full) return 1;
    const x = Math.abs(mesh.positions[i * 3]);
    const y = mesh.positions[i * 3 + 1] - mouth.y;
    return x < 0.032 && (y < -0.004 ? x < 0.029 : y < 0.02) ? 1 : 0;
  };
  const length = full ? (look.long ? 0.036 : 0.016) : 0.01;
  for (const { p, n } of scatter(mesh, region, full ? 720 : 300, rand)) {
    const chin = smooth((mouth.y - p.y) / 0.05);
    const d = V(p.x * 1.6, -1, -0.12 * chin)
      .normalize()
      .addScaledVector(n, lerp(0.3, 0.45, chin))
      .normalize();
    const l = length * lerp(0.55, 1.3, chin) * (0.8 + rand() * 0.35);
    const path = [p.clone().addScaledVector(n, -0.001)];
    for (let k = 1; k <= 3; k++) {
      path.push(path[k - 1].clone().addScaledVector(d, l / 3));
      d.addScaledVector(n, -0.1);
      d.y -= 0.1;
      d.normalize();
    }
    s.strip(path, full ? 0.0092 : 0.0066, c, {
      sheet: 2,
      out: n.clone(),
      shade: 0.72 + rand() * 0.3,
      taper: 0.7,
      flat: 0.9,
    });
  }
  return s;
}
