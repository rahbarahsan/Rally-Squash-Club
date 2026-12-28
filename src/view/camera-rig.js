// Camera work: a fitted gameplay view that always shows the whole court, plus the
// cinematic moves used between points, in menus and in replays.
import * as THREE from 'three';
import { clamp, lerp, smooth } from '../core/court.js';

export const FRAME = [
  [-3.24, 0, 0],
  [3.24, 0, 0],
  [-3.24, 4.55, 0],
  [3.24, 4.55, 0],
  [-3.26, 0, 9.78],
  [3.26, 0, 9.78],
].map((p) => new THREE.Vector3(...p));
/** Half the widest lens used on people, as a slope. */
const WIDEST = 0.62;
const v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export function bounds(camera, points = FRAME) {
  camera.updateMatrixWorld();
  const b = { left: 9, right: -9, top: -9, bottom: 9 };
  for (const p of points) {
    v.copy(p).project(camera);
    b.left = Math.min(b.left, v.x);
    b.right = Math.max(b.right, v.x);
    b.top = Math.max(b.top, v.y);
    b.bottom = Math.min(b.bottom, v.y);
  }
  return b;
}
/** Apply position, target, lens and an off-axis shift (in clip space). */
export function aimCamera(camera, view, aspect) {
  camera.position.copy(view.pos);
  if (view.up) camera.up.copy(view.up);
  else camera.up.set(0, 1, 0);
  camera.lookAt(view.look);
  if (view.roll) camera.rotateZ(view.roll);
  camera.fov = view.fov;
  camera.aspect = aspect;
  camera.near = view.near || 0.1;
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[8] += view.sx || 0;
  camera.projectionMatrix.elements[9] += view.sy || 0;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
/** Fit the whole court between the given pixel insets. */
export function fitCourt(width, height, insets = {}, style = 'tv') {
  const aspect = width / height;
  const wide = smooth((aspect - 0.62) / 1.0);
  const high = style === 'high' ? 0.6 : 0;
  const pos = new THREE.Vector3(
    0,
    lerp(15.4, 6.6, wide) + high * 9,
    lerp(17.2, 18.4, wide) - high * 3,
  );
  const look = new THREE.Vector3(0, 0.6, 4.6);
  const view = { pos, look, fov: 40, sx: 0, sy: 0 };
  const camera = new THREE.PerspectiveCamera();
  aimCamera(camera, view, aspect);
  const { top = 0, bottom = 0, left = 0, right = 0 } = insets;
  const rect = {
    left: -1 + (2 * left) / width,
    right: 1 - (2 * right) / width,
    top: 1 - (2 * top) / height,
    bottom: -1 + (2 * bottom) / height,
  };
  let b = bounds(camera);
  const zoom = Math.min(
    (rect.right - rect.left) / (b.right - b.left),
    (rect.top - rect.bottom) / (b.top - b.bottom),
  );
  view.fov = (Math.atan(Math.tan((20 * Math.PI) / 180) / zoom) * 360) / Math.PI;
  aimCamera(camera, view, aspect);
  b = bounds(camera);
  view.sx = (b.left + b.right - rect.left - rect.right) / 2;
  view.sy = (b.top + b.bottom - rect.top - rect.bottom) / 2;
  return view;
}

/**
 * The closest camera, for a fixed tilt and lens, that keeps every point in view.
 * `tan` holds how far each edge of the usable screen is from its middle.
 */
export function tightest(points, tilt, tan, prefer = 0) {
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  let [A, B, U, W] = [-1e9, -1e9, -1e9, -1e9];
  for (const [x, y, z] of points) {
    const up = y * c - z * s;
    const deep = -y * s - z * c;
    A = Math.max(A, x / tan.right - deep);
    B = Math.max(B, -x / tan.left - deep);
    U = Math.max(U, up / tan.up - deep);
    W = Math.max(W, -up / tan.down - deep);
  }
  const wide = A - (A - B) / (1 / tan.right + 1 / tan.left) / tan.right;
  const cy0 = (U - W) / (1 / tan.up + 1 / tan.down);
  const tall = U - cy0 / tan.up;
  const back = Math.max(wide, tall);
  return {
    x: clamp(prefer, tan.right * (A - back), tan.left * (back - B)),
    y: clamp(cy0, tan.up * (U - back), tan.down * (back - W)),
    back,
  };
}

export class CameraRig {
  constructor() {
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 260);
    this.now = {
      pos: new THREE.Vector3(10, 6, 16),
      look: new THREE.Vector3(0, 1, 4.6),
      fov: 40,
      sx: 0,
      sy: 0,
      up: new THREE.Vector3(0, 1, 0),
    };
    /** For the 'plan' view: where on screen the court should lie, and which way round. */
    this.plan = { x: 0, y: 0, w: 100, h: 100, wide: false };
    this.mode = 'menu';
    this.t = 0;
    this.shake = 0;
    this.style = 'court';
    this.insets = {};
    this.close = null;
    this.focus = 0;
    this.sway = new THREE.Vector3();
    /** The part of the window panels leave open, in pixels, or null for all of it. */
    this.free = null;
  }
  resize(width, height) {
    this.width = width;
    this.height = height;
    this.refit();
  }
  refit() {
    if (this.width)
      this.play = fitCourt(this.width, this.height, this.insets, this.style);
  }
  setInsets(insets) {
    this.insets = insets;
    this.refit();
  }
  /** True while the camera sits just behind the back wall. */
  get near() {
    return this.style !== 'tv' && ['play', 'point', 'dive'].includes(this.mode);
  }
  /** `cut` jumps straight there instead of gliding. */
  set(mode, { cut = false, target = 0 } = {}) {
    // Asking for the same shot twice in one frame must not turn a cut into a glide.
    this.cut = cut || (mode === this.mode && !!this.cut);
    if (mode !== this.mode) this.t = 0;
    this.mode = mode;
    this.target = target;
  }
  /**
   * Behind the players at head height or so, with the front wall across the top and
   * nearly all of the floor in view. It holds still for most of a rally: only a ball
   * dug out of a back corner, or a towering lob, makes it give a little.
   */
  courtView(scene, dt) {
    const { width: w, height: h, insets: n } = this;
    const aspect = w / h;
    const tall = smooth((1.25 - aspect) / 0.6);
    const near = this.style === 'close' ? 1 : 0;
    const fov = lerp(43, 54, tall);
    const tilt = lerp(lerp(0.3, 0.37, tall), 0.26, near);
    const half = Math.tan((fov * Math.PI) / 360);
    const tan = {
      up: half * (1 - (2 * (n.top || 0)) / h),
      down: half * (1 - (2 * (n.bottom || 0)) / h),
      left: half * aspect * (1 - (2 * (n.left || 0)) / w),
      right: half * aspect * (1 - (2 * (n.right || 0)) / w),
    };
    const wall = lerp(3.3, lerp(2.4, 1.8, near), tall);
    const floor = lerp(lerp(2.4, 1.4, tall), 0.6, near);
    const deep = lerp(9.1, 6.4, near);
    const points = [
      [-wall, 0, 0],
      [wall, 0, 0],
      [-wall * 0.7, 4.3, 0],
      [wall * 0.7, 4.3, 0],
      [-floor, 0, deep],
      [floor, 0, deep],
    ];
    const { players, ball: b, turn } = scene;
    let mid = 0;
    players.forEach((p, i) => {
      if (scene.hide?.[i]) return;
      points.push([p.x - 0.4, 0, p.z + 0.3], [p.x + 0.4, 0, p.z + 0.3]);
      // Look ahead to where the ball will be hit, so nobody runs out of shot.
      if (i === turn && p.target)
        points.push([
          p.target.x,
          clamp(p.target.y - 0.3, 0, 2.6),
          Math.min(9.3, p.target.z + 0.3),
        ]);
      mid += p.x * (i ? 0.1 : 0.22);
    });
    if (scene.phase !== 'ready')
      points.push([b.x, clamp(b.y - 0.15, 0, 4.8), Math.min(b.z + 0.15, 9.5)]);
    const want = tightest(
      points,
      tilt,
      tan,
      (mid + b.x * 0.05) * lerp(0.7, 1.4, Math.max(tall, near)),
    );
    want.back = Math.max(want.back, near ? 9.6 : 12);
    const c = (this.close ||= Object.fromEntries(
      Object.entries(want).map(([k, v]) => [k, { x: v, v: 0 }]),
    ));
    for (const k of ['x', 'y', 'back']) {
      const q = c[k];
      if (this.cut) Object.assign(q, { x: want[k], v: 0 });
      // The same soft spring the players move on: no start or stop is ever felt.
      const rate = k === 'back' && want.back < q.x ? 1.5 : 3.4;
      const e = Math.exp(-rate * dt);
      const d = q.x - want[k];
      const t = (q.v + rate * d) * dt;
      q.x = want[k] + (d + t) * e;
      q.v = (q.v - rate * t) * e;
    }
    const back = c.back.x * (1 - this.focus * 0.05);
    const pos = new THREE.Vector3(
      c.x.x,
      c.y.x * Math.cos(tilt) + back * Math.sin(tilt),
      -c.y.x * Math.sin(tilt) + back * Math.cos(tilt),
    );
    return {
      pos,
      look: pos
        .clone()
        .add(new THREE.Vector3(0, -Math.sin(tilt) * 9, -Math.cos(tilt) * 9)),
      fov,
      sx: 0,
      sy: 0,
      rate: 12,
    };
  }
  /** A person standing at `w`, seen from `angle` at `away` metres, filling the open space. */
  standing(w, angle, away, high) {
    const { width: W, height: H } = this;
    let f = this.free || { left: 0, top: 0, right: W, bottom: H };
    // A panel that covers nearly everything leaves nowhere to stand: use the lot.
    if (f.right - f.left < W * 0.16 || f.bottom - f.top < H * 0.16)
      f = { left: 0, top: 0, right: W, bottom: H };
    const wide = ((f.right - f.left) / H) * away;
    const tall = ((f.bottom - f.top) / H) * away;
    // Two metres and a bit from shoe to hair, and room for the elbows.
    let half = Math.max(1.16 / tall, 0.74 / wide);
    // Step back from a small space rather than stretch faces with a wider lens.
    const back = Math.max(1, half / WIDEST);
    away *= back;
    half /= back;
    return {
      pos: new THREE.Vector3(
        w.x + Math.sin(angle) * away,
        high,
        w.z + Math.cos(angle) * away,
      ),
      look: new THREE.Vector3(w.x, 0.95, w.z),
      fov: Math.max(20, (Math.atan(half) * 360) / Math.PI),
      sx: 1 - (f.left + f.right) / W,
      sy: (f.top + f.bottom) / H - 1,
    };
  }
  goal(scene, dt) {
    const t = this.t;
    const portrait = this.width / this.height < 0.9;
    const P = scene.players;
    const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
    switch (this.mode) {
      case 'play': {
        if (this.style !== 'tv') return this.courtView(scene, dt);
        const p = this.play;
        const me = P[0];
        const s = this.sway;
        s.x +=
          (clamp(me.x * 0.16 + scene.ball.x * 0.05, -0.6, 0.6) - s.x) * 0.045;
        s.z += ((me.z - 5.6) * 0.05 - s.z) * 0.045;
        return {
          pos: p.pos.clone().add(V3(s.x, 0, s.z)),
          look: p.look.clone().add(V3(s.x * 0.75, 0, 0)),
          fov: p.fov * (1 - this.focus * 0.045),
          sx: p.sx,
          sy: p.sy,
          rate: 9,
        };
      }
      case 'intro': {
        const k = smooth(t / 3.4);
        const a = lerp(-0.95, -0.12, k);
        const r = lerp(17, 13.5, k);
        return {
          pos: V3(Math.sin(a) * r, lerp(8.5, 3.1, k), 5 + Math.cos(a) * r),
          look: V3(0, lerp(2.4, 1.5, k), 3.6),
          fov: portrait ? 58 : 42,
          sx: 0,
          sy: portrait ? -0.1 : 0,
          rate: 30,
        };
      }
      case 'duel': {
        // Both players side by side, facing the camera, the front wall behind them.
        const drift = Math.sin(t * 0.4) * 0.12;
        const mid = (P[0].x + P[1].x) / 2;
        const z = (P[0].z + P[1].z) / 2;
        const k = 1 - 0.05 * smooth(t / 2.6);
        return {
          pos: V3(mid + drift, 1.42, z + (portrait ? 6 : 4.9) * k),
          look: V3(mid, portrait ? 0.9 : 0.98, z),
          fov: portrait ? 43 : 33,
          sx: 0,
          sy: portrait ? -0.12 : -0.08,
          rate: 9,
        };
      }
      case 'point': {
        const w = P[this.target] || P[0];
        const base =
          this.style !== 'tv' ? this.courtView(scene, dt) : this.play;
        const k = smooth(t / 1.5) * 0.34;
        return {
          pos: base.pos.clone().lerp(V3(w.x * 0.8, 2.4, w.z + 6.2), k),
          look: base.look.clone().lerp(V3(w.x, 1.05, w.z), k),
          fov: lerp(base.fov, 32, k),
          sx: lerp(base.sx, 0, k),
          sy: lerp(base.sy, 0, k),
          rate: 3.4,
        };
      }
      case 'win': {
        const w = P[this.target] || P[0];
        // Come round to their face, whichever way they are turned.
        if (t < 0.05 || this.facing === undefined) this.facing = w.facing || 0;
        const a = this.facing + Math.PI + 0.5 + t * 0.12;
        return { ...this.standing(w, a, portrait ? 4.8 : 4, 1.2), rate: 4 };
      }
      case 'portrait':
        return {
          ...this.standing(P[0], Math.PI + Math.sin(t * 0.3) * 0.1, 4.1, 1.3),
          rate: 6,
        };
      case 'replay': {
        const b = scene.ball;
        const side = this.target || 1;
        const mid = (P[0].x + P[1].x) / 2;
        return {
          pos: V3(side * 6.4, 2.5, 9.6),
          look: V3(mid * 0.55 + b.x * 0.22, 0.95 + b.y * 0.12, 3.9 + b.z * 0.2),
          fov: portrait ? 62 : 40,
          sx: 0,
          sy: 0,
          rate: 7,
        };
      }
      case 'plan': {
        // Straight down on the court, fitted to a rectangle of the screen like a map.
        const { x, y, w, h, wide } = this.plan;
        const fov = 24;
        const scale = wide
          ? Math.min(w / 9.75, h / 6.4)
          : Math.min(w / 6.4, h / 9.75);
        const high =
          this.height / (2 * scale * Math.tan((fov * Math.PI) / 360));
        const [ox, oy] = [
          (this.width / 2 - x - w / 2) / scale,
          (this.height / 2 - y - h / 2) / scale,
        ];
        const pos = wide ? V3(-oy, high, 4.875 + ox) : V3(ox, high, 4.875 + oy);
        return {
          pos,
          look: V3(pos.x, 0, pos.z),
          fov,
          sx: 0,
          sy: 0,
          up: wide ? V3(1, 0, 0) : V3(0, 0, -1),
          // Looks through the roof: beams and signs above the walls are cut away.
          near: high - 5,
          rate: 5,
        };
      }
      default: {
        // Clubhouse: drift slowly round the court.
        const a = 0.62 + Math.sin(this.time * 0.05) * 0.4;
        const r = portrait ? 21 : 17.5;
        return {
          pos: V3(Math.sin(a) * r, portrait ? 10 : 7.4, 4.6 + Math.cos(a) * r),
          look: V3(0, 1.2, 4.6),
          fov: portrait ? 46 : 36,
          sx: 0,
          sy: 0,
          rate: 2.4,
        };
      }
    }
  }
  update(scene, dt) {
    this.t += dt;
    this.time = (this.time || 0) + dt;
    const g = this.goal(scene, dt);
    const k = this.cut ? 1 : 1 - Math.exp(-g.rate * dt);
    this.cut = false;
    const n = this.now;
    n.pos.lerp(g.pos, k);
    n.look.lerp(g.look, k);
    n.fov += (g.fov - n.fov) * k;
    n.sx += (g.sx - n.sx) * k;
    n.sy += (g.sy - n.sy) * k;
    n.up.lerp(g.up || UP, k).normalize();
    this.shake = Math.max(0, this.shake - dt * 2.6);
    const j = this.shake * this.shake * (this.calm ? 0 : 1);
    const view = {
      ...n,
      near: g.near && n.pos.y > g.near + 4.7 ? g.near : 0,
      pos: n.pos
        .clone()
        .add(
          v.set(
            Math.sin(this.time * 71) * 0.09 * j,
            Math.sin(this.time * 83 + 1) * 0.08 * j,
            0,
          ),
        ),
      roll: Math.sin(this.time * 61) * 0.004 * j,
    };
    aimCamera(this.camera, view, this.width / this.height);
  }
}
