// Full-body motion from match state. Every part of the body is carried by springs or
// by one continuous curve through the stroke, so nothing ever starts or stops in a
// single frame. Feet are planted in the world and stepped; the racket meets the ball.
import * as THREE from 'three';
import { clamp, lerp, smooth, wrapAngle } from '../core/court.js';
import { DIVE, FOLLOW } from '../core/engine.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const euler = new THREE.Euler();
const turn = (q, pitch, yaw, roll) =>
  q.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'));
/** Starts and ends with no speed and no push: how a limb really moves. */
const ease = (t) => {
  const k = clamp(t, 0, 1);
  return k * k * k * (k * (6 * k - 15) + 10);
};
const track = (t, keys) => {
  for (let i = 1; i < keys.length; i++)
    if (t <= keys[i][0]) {
      const [a, x] = keys[i - 1];
      const [b, y] = keys[i];
      return lerp(x, y, smooth((t - a) / (b - a)));
    }
  return keys.at(-1)[1];
};
/** Hand to the middle of the strings. */
export const RACKET = 0.485;

/** A critically damped spring: follows a goal with weight and never overshoots. */
export class Spring {
  constructor(x = 0) {
    this.x = x;
    this.v = 0;
  }
  set(x) {
    this.x = x;
    this.v = 0;
    return x;
  }
  to(goal, w, dt) {
    const e = Math.exp(-w * dt);
    const d = this.x - goal;
    const t = (this.v + w * d) * dt;
    this.x = goal + (d + t) * e;
    this.v = (this.v - w * t) * e;
    return this.x;
  }
  turn(goal, w, dt) {
    return this.to(this.x + wrapAngle(goal - this.x), w, dt);
  }
}
class Spring3 {
  constructor() {
    this.x = V();
    this.v = V();
  }
  set(p) {
    this.x.copy(p);
    this.v.set(0, 0, 0);
    return this.x;
  }
  to(goal, w, dt) {
    const e = Math.exp(-w * dt);
    for (const k of ['x', 'y', 'z']) {
      const d = this.x[k] - goal[k];
      const t = (this.v[k] + w * d) * dt;
      this.x[k] = goal[k] + (d + t) * e;
      this.v[k] = (this.v[k] - w * t) * e;
    }
    return this.x;
  }
}

/** Proportions measured from a sculpted person (see scripts/athletes). */
export function measure(j) {
  const d = (a, b) => j[a].distanceTo(j[b]);
  return {
    pelvis: j.pelvis.y,
    hip: j.hipR.clone().sub(j.pelvis),
    spine: j.spine.clone().sub(j.pelvis),
    chest: j.chest.clone().sub(j.spine),
    neck: j.neck.clone().sub(j.chest),
    head: j.head.clone().sub(j.neck),
    clavicle: j.clavicleR.clone().sub(j.chest),
    shoulder: j.shoulderR.clone().sub(j.clavicleR),
    upperArm: d('shoulderR', 'elbowR'),
    foreArm: d('elbowR', 'wristR'),
    thigh: d('hipR', 'kneeR'),
    shin: d('kneeR', 'ankleR'),
    ankle: j.ankleR.y,
    ball: j.toeR.clone().sub(j.ankleR),
    top: j.top.y,
  };
}

/**
 * Two-bone joint position bending towards `pole`; pulls `target` into reach. `soft`
 * is how early the limb starts to resist, so it never locks straight with a snap.
 */
export function solveJoint(out, a, target, l1, l2, pole, soft = 0.012) {
  const dir = target.clone().sub(a);
  const max = (l1 + l2) * 0.998;
  const give = (l1 + l2) * soft;
  let d = dir.length();
  if (d > max - give) {
    d = max - give * Math.exp(-(d - max + give) / give);
    target.copy(a).add(dir.setLength(d));
  }
  d = Math.max(d, Math.abs(l1 - l2) + 0.02);
  dir.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const bend = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1).addScaledVector(dir, -dir.z);
  bend.normalize();
  return out.copy(a).addScaledVector(dir, along).addScaledVector(bend, h);
}

// ------------------------------------------------------------------ the stroke
/** Seconds from contact for each key of the swing. */
export const BEATS = {
  ready: -0.62,
  back: -0.23,
  lag: -0.075,
  hit: 0,
  through: 0.075,
  finish: 0.25,
  home: 0.62,
};
const TIMES = Object.values(BEATS);
/** Shoulder turn at each key, away from the ball first and then through it. */
const COIL = [0, 0.72, 0.4, -0.06, -0.4, -0.78, 0];

/** Position on a smooth curve through `keys` at stroke time `t`. */
function along(keys, t, out) {
  const vec = typeof keys[0] !== 'number';
  if (t <= TIMES[0] || t >= TIMES[6])
    return vec ? out.copy(keys[t < 0 ? 0 : 6]) : keys[t < 0 ? 0 : 6];
  let i = 0;
  while (t > TIMES[i + 1]) i++;
  const [t0, t1] = [TIMES[i], TIMES[i + 1]];
  const h = t1 - t0;
  const u = (t - t0) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  const [a, b, c, d] = [
    2 * u3 - 3 * u2 + 1,
    (u3 - 2 * u2 + u) * h,
    -2 * u3 + 3 * u2,
    (u3 - u2) * h,
  ];
  // The racket pauses at the top of the backswing and in the ready position.
  const still = (k) => k === 0 || k === 1 || k === 6;
  const slope = (f, k) =>
    still(k) ? 0 : (f(k + 1) - f(k - 1)) / (TIMES[k + 1] - TIMES[k - 1]);
  if (!vec) {
    const f = (k) => keys[k];
    return a * f(i) + b * slope(f, i) + c * f(i + 1) + d * slope(f, i + 1);
  }
  for (const n of ['x', 'y', 'z']) {
    const f = (k) => keys[k][n];
    out[n] = a * f(i) + b * slope(f, i) + c * f(i + 1) + d * slope(f, i + 1);
  }
  return out;
}

export class AthletePose {
  constructor(size, { grip, seed = 1 } = {}) {
    this.size = size;
    /** The hand asset's own idea of where a handle sits and points. */
    this.grip = grip || {
      axis: V(0.8, 0, -0.6),
      palm: V(0, -1, 0),
      offset: V(0, -0.03, -0.075),
    };
    this.joints = {
      pelvis: V(0, size.pelvis, 0),
      spine: V(),
      chest: V(),
      neck: V(),
      head: V(),
      hips: [V(), V()],
      knees: [V(), V()],
      feet: [V(), V()],
      clavicles: [V(), V()],
      shoulders: [V(), V()],
      elbows: [V(), V()],
      hands: [V(), V()],
      kneePoles: [V(0, 0, -1), V(0, 0, -1)],
      elbowPoles: [V(-0.6, -0.6, 0.5), V(0.6, -0.6, 0.5)],
      racket: V(),
      racketAxis: V(0, 1, 0),
      racketFace: V(0, 0, -1),
    };
    this.q = {
      pelvis: new THREE.Quaternion(),
      chest: new THREE.Quaternion(),
      head: new THREE.Quaternion(),
      clavicles: [new THREE.Quaternion(), new THREE.Quaternion()],
      racketHand: new THREE.Quaternion(),
      feet: [new THREE.Quaternion(), new THREE.Quaternion()],
    };
    this.toe = [0, 0];
    this.time = seed * 7.3;
    this.seed = seed;
    this.style = seed % 3;
    this.mood = null;
    this.react = 0;
    this.feet = null;
    const spring = (names) =>
      Object.fromEntries(names.split(' ').map((n) => [n, new Spring()]));
    this.k = spring(
      'yaw hip vx vz ax az lean roll crouch drop rx rz side calm win lose spent run stride bob shiftX lookX lookY soft effort joy breath height low prep commit gap',
    );
    this.k.side.set(1);
    this.k.breath.set(0.2);
    this.aim = new Spring3();
    this.off = new Spring3();
    this.pole = new Spring3();
    this.tau = BEATS.ready;
    this.rate = 0;
    this.warp = null;
    this.fade = 1;
    /** Plain numbers that cloth, hair, eyes and feet sounds read. */
    this.s = {
      vx: 0,
      vz: 0,
      ax: 0,
      az: 0,
      pace: 0,
      lookX: 0,
      lookY: 0,
      twist: 0,
      lean: 0,
    };
    this.effort = 0;
    this.joy = 0;
    this.strideTwist = 0;
    this.rise = 0;
  }
  get yaw() {
    return this.k.yaw.x;
  }
  set yaw(v) {
    this.k.yaw.set(v);
  }
  get hipYaw() {
    return this.k.hip.x;
  }
  set hipYaw(v) {
    this.k.hip.set(v);
  }
  plantFeet(p) {
    this.feet = [-1, 1].map((side) => ({
      side,
      x: p.x + Math.cos(this.yaw) * side * 0.16,
      z: p.z - Math.sin(this.yaw) * side * 0.16,
      y: 0,
      yaw: this.yaw,
      tilt: new Spring(),
      heel: new Spring(),
      push: 0,
      turn: new Spring(this.yaw),
      sx: new Spring(),
      sz: new Spring(),
      sy: new Spring(),
      pitch: 0,
      swing: 0,
      dur: 0.25,
      from: { x: 0, z: 0, yaw: 0, pitch: 0 },
      to: { x: 0, z: 0, yaw: 0 },
    }));
  }
  /** Start clean: a new point, a new scene or the first frame of a replay. */
  settle(p) {
    this.yaw = this.hipYaw = p.facing;
    this.plantFeet(p);
    this.k.vx.set(p.vx);
    this.k.vz.set(p.vz);
    for (const n of [
      'ax',
      'az',
      'rx',
      'rz',
      'drop',
      'bob',
      'gap',
      'stride',
      'shiftX',
      'run',
      'commit',
    ])
      this.k[n].set(0);
    this.k.calm.set(p.calm ? 1 : 0);
    this.aimed = false;
    this.offset = false;
  }

  /** Where the stroke is: negative before contact, positive after it. */
  clock(p, dt) {
    const swinging = p.swing > 0 && !p.dive;
    const before = this.tau;
    if (swinging) {
      this.tau = FOLLOW - p.swing;
      this.warp = null;
      this.after = true;
    } else if (this.after && this.tau < BEATS.home) {
      this.tau += dt;
      if (this.tau >= BEATS.home || p.windup > 0) this.after = false;
    } else if (p.windup > 0) {
      this.after = false;
      if (this.tau > 0) this.tau = BEATS.ready;
      // However late the call, arrive at the ball exactly on time and without a jolt.
      const left = Math.max(0, p.eta);
      this.warp ||= {
        all: Math.max(left + dt, 0.02),
        from: Math.min(before > 0 ? BEATS.ready : before, -0.02),
        rate: this.rate,
      };
      const w = this.warp;
      const u = clamp(1 - left / w.all, 0, 1);
      const u2 = u * u;
      const u3 = u2 * u;
      this.tau =
        (2 * u3 - 3 * u2 + 1) * w.from +
        (u3 - 2 * u2 + u) * w.rate * w.all +
        (u3 - u2) * w.all;
    } else {
      this.after = false;
      this.warp = null;
      if (this.tau > 0) this.tau = BEATS.ready;
      let goal = lerp(BEATS.ready, BEATS.back, smooth(p.prep));
      const sure = !p.human || p.asked;
      if (p.prep > 0.3 && sure && p.target && p.eta < -BEATS.back)
        goal = Math.max(goal, -p.eta);
      // Ease towards the goal: no faster than the arm could really be hurried.
      const gap = goal - this.tau;
      this.tau +=
        clamp(gap, -dt * 1.1, dt * 2.2) * (Math.abs(gap) < 0.04 ? 0.6 : 1);
    }
    // Cutting a follow-through short, or swinging without warning: carry the old pose over.
    if (
      Math.abs(this.tau - before) > dt * 5 + 0.03 &&
      !(before >= BEATS.home - 0.03 && this.tau < -0.5)
    )
      this.fade = 0;
    this.rate = dt > 0 ? clamp((this.tau - before) / dt, 0, 4) : 0;
    const t = this.tau;
    // How far into the hitting stance the body is.
    this.strike = t < 0 ? ease((t + 0.36) / 0.3) : 1 - ease((t - 0.1) / 0.4);
    return t;
  }

  /**
   * `p` is a player from the match, or a recorded one. Uses p.target (where the ball
   * will be met), p.spot (where the body will be) and p.eta (seconds until then).
   */
  update(p, ball, dt) {
    const { s, k, size, joints: J, q } = this;
    this.time += dt;
    if (!this.feet || Math.hypot(this.lastX - p.x, this.lastZ - p.z) > 1.2)
      this.settle(p);
    this.lastX = p.x;
    this.lastZ = p.z;
    const dive = p.dive || null;
    const tau = this.clock(p, dt);
    const strike = dive ? 0 : this.strike;
    const swinging = p.swing > 0 && !dive;
    this.dive = dive
      ? ease(dive.t / 0.15) * (1 - ease((this.rise - 0.7) / 0.3))
      : 0;
    if (!dive) this.rise = 0;

    // ---- heading, speed and the forces a body feels
    const heading = dive ? Math.atan2(-dive.dx, -dive.dz) : p.facing;
    k.yaw.turn(heading, dive ? 15 : 13, dt);
    const [ovx, ovz] = [k.vx.x, k.vz.x];
    k.vx.to(p.vx, 26, dt);
    k.vz.to(p.vz, 26, dt);
    if (dt > 0) {
      k.ax.to(clamp((k.vx.x - ovx) / dt, -20, 20), 11, dt);
      k.az.to(clamp((k.vz.x - ovz) / dt, -20, 20), 11, dt);
    }
    const [vx, vz] = [k.vx.x, k.vz.x];
    const speed = Math.hypot(vx, vz);
    const calm = k.calm.to(p.calm ? 1 : 0, 5, dt);

    // ---- mood
    if (p.reaction !== this.mood) {
      this.mood = p.reaction;
      // Keep the old celebration until the next one, so it can fade out in peace.
      if (this.mood) {
        this.react = 0;
        this.style = Math.floor(this.time * 13) % 3;
      }
    }
    if (this.mood) this.react += dt;
    const winner = k.win.to(this.mood === 'win' ? 1 : 0, 6.5, dt);
    const loser = k.lose.to(this.mood === 'lose' ? 1 : 0, 5, dt);
    const spent = k.spent.to(
      this.mood === 'lose' && ((p.stamina ?? 1) < 0.45 || this.style === 0)
        ? 1
        : 0,
      4.5,
      dt,
    );

    // ---- hips turn to run; shoulders and eyes stay with the ball
    const run = k.run.to(smooth((speed - 0.35) / 1.5) * (1 - strike), 12, dt);
    let hipGoal = this.yaw;
    if (speed > 0.7 && !dive) {
      let off = wrapAngle(Math.atan2(-vx, -vz) - this.yaw);
      // Backpedal over short distances, turn and run for long ones.
      if (Math.abs(off) > (this.backwards ? 1.7 : 2.0) && speed < 2.9) {
        off = wrapAngle(off + Math.PI);
        this.backwards = true;
      } else this.backwards = false;
      hipGoal =
        this.yaw +
        clamp(off, -1.25, 1.25) * smooth((speed - 0.7) / 1.7) * (1 - strike);
    }
    k.hip.turn(hipGoal, dive ? 15 : 10.5, dt);
    const hipTurn = wrapAngle(this.hipYaw - this.yaw);

    const cos = Math.cos(this.yaw);
    const sin = Math.sin(this.yaw);
    const local = (x, y, z) => {
      const dx = x - p.x;
      const dz = z - p.z;
      return V(dx * cos - dz * sin, y, dx * sin + dz * cos);
    };
    const push = V(k.ax.x * cos - k.az.x * sin, 0, k.ax.x * sin + k.az.x * cos);

    // ---- the ball's meeting point, followed smoothly and exact at contact
    const exact = (p.windup > 0 || swinging || dive) && p.contact;
    const want = V().copy(
      exact
        ? p.contact
        : p.target || {
            x: p.x - sin * 0.9 + cos * 0.4 * (p.side || 1),
            y: 0.9,
            z: p.z - cos * 0.9 - sin * 0.4 * (p.side || 1),
          },
    );
    if (!this.aimed) this.aim.set(want);
    this.aimed = true;
    this.aim.to(want, 20, dt);
    const lock = exact
      ? dive
        ? ease(dive.t / dive.hitAt)
        : swinging
          ? 1
          : ease(1 - p.eta / (this.warp?.all || 0.085))
      : 0;
    const A = V().copy(this.aim.x);
    if (exact) A.lerp(p.contact, lock);
    if (lock > 0.99) this.aim.set(want);
    const C = local(A.x, A.y, A.z);
    // Where that is from the place the body will be standing.
    const spot = !exact && p.spot ? p.spot : p;
    const ahead = V(
      (A.x - spot.x) * cos - (A.z - spot.z) * sin,
      0,
      (A.x - spot.x) * sin + (A.z - spot.z) * cos,
    );
    const height = k.height.to(clamp(A.y, 0.06, 2.5), 16, dt);
    const low = clamp((0.95 - height) / 0.9, 0, 1);
    const high = clamp((height - 1.5) / 0.7, 0, 1);

    // ---- lunge: carry the hips towards a ball the arm cannot reach alone
    const flat = Math.hypot(ahead.x, ahead.z) || 1;
    // What the arm and racket cover from a shoulder at hitting height.
    const drop = 0.1 + low * 0.34;
    const rise = Math.max(0, size.top * 0.81 - drop - height);
    const reach =
      Math.sqrt(
        Math.max(
          0.22,
          (size.upperArm + size.foreArm + RACKET - 0.05) ** 2 - rise * rise,
        ),
      ) - 0.06;
    // It starts early, as part of the run, so contact is the end of a long movement.
    const coming =
      !dive && p.target && p.eta < 1 && (this.tau < 0 || p.windup > 0);
    const commit = k.commit.to(
      Math.max(strike, coming ? ease((0.52 - p.eta) / 0.36) : 0),
      20,
      dt,
    );
    const short = clamp(flat - reach, -0.12, 0.8) * commit;
    k.rx.to((ahead.x / flat) * short, 16, dt);
    k.rz.to((ahead.z / flat) * short, 16, dt);

    const side = k.side.to(p.side || 1, 13, dt);
    if (dive) this.stepDive(p, dive, dt);
    else
      this.step(p, dt, {
        side: p.side || 1,
        run,
        short,
        low,
        speed,
        strike,
        tau,
      });

    // ---- trunk
    const hop = p.split > 0 ? ease(1 - Math.abs(p.split / 0.12 - 1)) : 0;
    const tired = 1 - (p.stamina ?? 1);
    const breath = k.breath.to(0.25 + tired * 0.75, 1, dt);
    const breathe = Math.sin(this.time * 3.1) * lerp(0.6, 1, breath);
    const ready = clamp(1 - run * 0.7 - strike - calm, 0, 1);
    const crouch = k.crouch.to(
      0.03 * (1 - calm) +
        ready * 0.06 +
        strike * (0.04 + low * 0.26) +
        Math.max(0, short) * 0.24 +
        run * 0.07 -
        high * strike * 0.05 +
        spent * 0.16 -
        hop * 0.045,
      13,
      dt,
    );
    const jumpy =
      winner *
      (this.style === 1
        ? Math.pow(Math.max(0, Math.sin(this.react * 8)), 2)
        : 0);
    const lean = k.lean.to(
      0.07 +
        ready * 0.16 +
        strike * (0.12 + low * 0.5) +
        Math.max(0, short) * 0.4 +
        run * 0.14 -
        high * strike * 0.22 -
        winner * 0.18 +
        loser * 0.1 +
        spent * 0.62 -
        calm * 0.06 +
        clamp(-push.z * 0.021, -0.17, 0.21) * (1 - strike),
      11,
      dt,
    );
    const roll = k.roll.to(
      clamp(-push.x * 0.019, -0.2, 0.2) * (1 - strike) +
        strike * clamp(-ahead.x * 0.22, -0.2, 0.2),
      10,
      dt,
    );
    const stride = k.stride.to(this.strideGoal || 0, 17, dt);
    this.strideTwist = stride;
    const soft = k.soft.to(p.soft ?? 0, 12, dt);
    const swingTurn = (t) =>
      along(COIL, t) * (t > 0 ? lerp(1, 0.5, soft) : lerp(1, 0.8, soft)) * side;
    if (this.fade === 0) this.heldTurn = this.lastTurn ?? 0;
    const keep = this.fade < 1 ? 1 - ease(this.fade) : 0;
    this.lastTurn = lerp(swingTurn(tau), this.heldTurn ?? 0, keep);
    const twist = dive ? 0 : this.lastTurn + stride * run * 0.3;
    // Hips lead and the shoulders follow, which is where the power comes from.
    const hipTwist = dive
      ? 0
      : swingTurn(clamp(tau + 0.045, BEATS.ready, BEATS.home)) * 0.24;
    turn(
      q.pelvis,
      -lean * 0.42,
      hipTurn - hipTwist,
      roll * 0.7 - stride * run * 0.05,
    );
    turn(q.chest, -lean, hipTurn * 0.28 - twist, roll * 0.85);

    const [L, R] = this.feet;
    const lift = (f) =>
      f.swing > 0 ? (1 - Math.cos(f.swing * Math.PI * 2)) / 2 : 0;
    const bob = k.bob.to(
      (lift(L) + lift(R)) * lerp(0.012, -0.026, run),
      24,
      dt,
    );
    const bearing = L.swing > 0 === R.swing > 0 ? 0 : L.swing > 0 ? 1 : -1;
    k.shiftX.to(bearing * 0.034 * (1 - run * 0.4), 9, dt);
    J.pelvis.set(
      k.rx.x * 0.78 + k.shiftX.x,
      size.pelvis - crouch + bob + jumpy * 0.1 + breathe * 0.0025,
      k.rz.x * 0.78,
    );

    // Feet are fixed in the world, so long strides pull the hips down.
    const leg = (size.thigh + size.shin) * 0.99;
    const ankles = this.feet.map((f) => {
      const a = local(f.x, 0, f.z);
      const up = Math.sin(clamp(f.pitch, 0, 1.3)) * 0.105;
      a.y = size.ankle + f.y + up;
      return a.addScaledVector(
        V(Math.sin(f.yaw - this.yaw), 0, Math.cos(f.yaw - this.yaw)),
        -up * 0.35,
      );
    });
    let over = 0;
    this.feet.forEach((f, i) => {
      const hip = size.hip.clone();
      hip.x *= i ? 1 : -1;
      hip.applyQuaternion(q.pelvis);
      const dx = ankles[i].x - (J.pelvis.x + hip.x);
      const dz = ankles[i].z - (J.pelvis.z + hip.z);
      const far =
        J.pelvis.y +
        hip.y -
        Math.sqrt(Math.max(0.05, leg * leg - dx * dx - dz * dz)) -
        ankles[i].y;
      // The heel comes up first, as it does when you push off; then the hips give.
      const heel = f.heel.to(dive ? 0 : clamp(far + 0.012, 0, 0.1), 20, dt);
      ankles[i].y += heel;
      f.push = Math.asin(clamp(heel / 0.13, 0, 0.8));
      over = Math.max(over, (far - heel) * (f.swing > 0 ? 1 - lift(f) : 1));
    });
    J.pelvis.y -= k.drop.to(dive ? 0 : clamp(over, 0, 0.3), 17, dt);
    if (dive) this.layOut(p, dive, side, C, { lean, roll });

    J.spine.copy(size.spine).applyQuaternion(q.pelvis).add(J.pelvis);
    J.chest
      .copy(size.chest)
      .applyQuaternion(q.pelvis.clone().slerp(q.chest, 0.55))
      .add(J.spine);
    J.neck.copy(size.neck).applyQuaternion(q.chest).add(J.chest);

    // ---- head and eyes
    const see = local(ball.x, ball.y, ball.z).sub(J.neck);
    const bearingX = Math.atan2(-see.x, -see.z);
    // Someone watching a ball behind them picks a shoulder and stays with it.
    let lookX =
      Math.abs(bearingX) > 2.5
        ? Math.sign(k.lookX.x || bearingX) * 1.2
        : clamp(bearingX, -1.35, 1.35);
    let lookY = clamp(Math.atan2(see.y, Math.hypot(see.x, see.z)), -0.8, 0.65);
    lookX = lerp(lookX, 0.25 * side, Math.max(loser * 0.9, winner * 0.7));
    lookY = lerp(lookY, -0.5, loser) + winner * 0.22;
    k.lookX.to(lookX, 12, dt);
    k.lookY.to(lookY, 12, dt);
    const D = this.dive;
    turn(
      q.head,
      lerp(
        k.lookY.x * 0.85,
        0.15 - Math.min(0.5, (this.diveLean || 0) * 0.3),
        D,
      ),
      lerp(k.lookX.x * 0.92, clamp(k.lookX.x, -0.5, 0.5), D),
      roll * 0.25 * (1 - D),
    );
    J.head
      .copy(size.head)
      .applyQuaternion(q.chest.clone().slerp(q.head, 0.5))
      .add(J.neck);

    // ---- legs
    for (let i = 0; i < 2; i++) {
      const sign = i ? 1 : -1;
      const f = this.feet[i];
      const hip = size.hip.clone();
      hip.x *= sign;
      J.hips[i].copy(hip.applyQuaternion(q.pelvis)).add(J.pelvis);
      J.feet[i].copy(ankles[i]);
      const toe = f.yaw - this.yaw;
      const pole = J.kneePoles[i].set(
        -Math.sin(toe) + sign * 0.16,
        0.06,
        -Math.cos(toe),
      );
      if (D > 0)
        pole.lerp(
          V(sign * 0.3, -1, -0.2).lerp(V(sign * 0.2, 0.1, -1), this.rise),
          D,
        );
      pole.normalize();
      solveJoint(
        J.knees[i],
        J.hips[i],
        J.feet[i],
        size.thigh,
        size.shin,
        pole,
        0.035,
      );
      if (D > 0) J.knees[i].y = Math.max(J.knees[i].y, 0.055);
      turn(q.feet[i], -f.pitch - f.push, toe, 0);
      this.toe[i] = clamp(f.pitch + f.push, 0, 0.85);
    }

    this.arms(p, C, side, tau, dt, {
      run,
      low,
      high,
      winner,
      loser,
      spent,
      dive,
      calm,
      strike,
      soft,
      stride,
    });
    Object.assign(s, {
      vx,
      vz,
      ax: k.ax.x,
      az: k.az.x,
      pace: speed,
      lookX: k.lookX.x,
      lookY: k.lookY.x,
      twist,
      lean,
    });
    this.effort = k.effort.to(
      dive
        ? 1
        : strike > 0.5 && tau > -0.12 && tau < 0.16
          ? 0.55 + Math.max(0, short) * 0.6
          : 0.12 + breath * 0.25,
      12,
      dt,
    );
    this.joy = k.joy.to(winner, 6, dt);
    return this;
  }

  /** Procedural stepping: each foot stays put until the body has moved past it. */
  step(p, dt, { side, run, short, low, speed, strike, tau }) {
    const vx = this.k.vx.x;
    const vz = this.k.vz.x;
    const pace = clamp(speed / 4.2, 0, 1);
    const stance = lerp(0.36, 0.2, pace);
    const air = lerp(0.3, 0.24, pace);
    const wide = lerp(lerp(0.165, 0.115, this.k.calm.x), 0.07, run);
    const hc = Math.cos(this.hipYaw);
    const hs = Math.sin(this.hipYaw);
    const striking = strike > 0.04 && tau > -0.36 && tau < 0.2;
    const lead = side > 0 ? 0 : 1;
    let stride = 0;
    this.feet.forEach((f, i) => {
      const other = this.feet[1 - i];
      const stagger = f.side * side * 0.05 * (1 - run);
      const hx = p.x + hc * f.side * wide + hs * stagger;
      const hz = p.z - hs * f.side * wide + hc * stagger;
      let tx = hx + vx * (stance * 0.5);
      let tz = hz + vz * (stance * 0.5);
      let tyaw = this.hipYaw - f.side * lerp(0.26, 0.04, run);
      if (striking) {
        // The hitting stance: lead foot out to the ball, back foot as a brace.
        const deep = 0.17 + low * 0.14 + Math.max(0, short) * 0.42;
        const at =
          i === lead
            ? V(
                -side * 0.17 + this.k.rx.x * 1.02,
                0,
                -0.2 - deep + this.k.rz.x * 0.98,
              )
            : V(side * 0.19 + this.k.rx.x * 0.1, 0, 0.2 + deep * 0.62);
        const c = Math.cos(this.yaw);
        const n = Math.sin(this.yaw);
        const base =
          p.spot && tau < 0 && !p.windup
            ? p.spot
            : { x: p.x + vx * 0.09, z: p.z + vz * 0.09 };
        tx = base.x + at.x * c + at.z * n;
        tz = base.z - at.x * n + at.z * c;
        tyaw = this.yaw + (i === lead ? side * 0.3 : -f.side * 0.3);
      }
      const relX = f.x - (striking ? tx : hx);
      const relZ = f.z - (striking ? tz : hz);
      const off = Math.hypot(relX, relZ);
      const behind = speed > 0.3 ? -(relX * vx + relZ * vz) / speed : 0;
      if (f.swing <= 0) {
        const late = striking
          ? off > (i === lead ? 0.12 : 0.24) && tau < 0.05
          : behind > speed * stance * 0.5 + 0.03 ||
            off > lerp(0.17, 0.62, pace);
        const free =
          other.swing <= 0 ||
          (other.swing < 1 && other.swing > (run > 0.5 ? 0.62 : 0.9)) ||
          (striking && i === lead && other.swing > 0.35);
        const mine =
          behind >=
            -((other.x - hx) * vx + (other.z - hz) * vz) /
              Math.max(speed, 0.3) -
              0.05 ||
          striking ||
          speed < 0.4;
        if (late && free && mine) {
          f.swing = 1e-3;
          f.dur = striking ? clamp(0.02 - tau, 0.17, 0.27) : air;
          f.from = { x: f.x, z: f.z, yaw: f.yaw, pitch: f.pitch };
          f.to = { x: tx, z: tz, yaw: tyaw };
          f.high = 0;
        }
        // Heel peels up as the body passes over the foot.
        const peel =
          clamp((behind - 0.13) / 0.34, 0, 1) * run +
          (striking && i !== lead
            ? 0.75 * strike * clamp(0.4 + short, 0, 1)
            : 0);
        f.pitch = f.tilt.to(peel * 0.95, 19, dt);
        f.y = f.sy.to(0, 30, dt);
        f.yaw = f.turn.turn(tyaw, off < 0.1 ? 3.2 : 1.2, dt);
      }
      if (f.swing > 0) {
        f.swing = Math.min(1, f.swing + dt / f.dur);
        const t = f.swing;
        // The landing spot drifts with the body but settles before touchdown.
        const chase = (1 - Math.exp(-dt * 11)) * (1 - ease((t - 0.4) / 0.4));
        f.to.x += (tx - f.to.x) * chase;
        f.to.z += (tz - f.to.z) * chase;
        f.to.yaw += wrapAngle(tyaw - f.to.yaw) * chase;
        const span = Math.hypot(f.to.x - f.from.x, f.to.z - f.from.z);
        if (span > 1.3) {
          f.to.x = f.from.x + ((f.to.x - f.from.x) / span) * 1.3;
          f.to.z = f.from.z + ((f.to.z - f.from.z) / span) * 1.3;
        }
        f.dur = Math.max(f.dur, Math.min(span, 1.3) / 4.6);
        const go = ease(t);
        f.x = lerp(f.from.x, f.to.x, go);
        f.z = lerp(f.from.z, f.to.z, go);
        f.yaw = f.from.yaw + wrapAngle(f.to.yaw - f.from.yaw) * go;
        const reach = Math.hypot(f.to.x - f.from.x, f.to.z - f.from.z);
        // Running heels kick up behind; walking feet barely clear the floor.
        const clear = clamp(0.03 + reach * 0.1 + run * pace * 0.11, 0.03, 0.24);
        f.high = Math.max(f.high, clear);
        f.y = Math.pow(Math.sin(Math.pow(t, 0.86) * Math.PI), 2) * clear;
        const kick = Math.pow(Math.sin(t * Math.PI), 2) * run * pace * 0.8;
        f.pitch =
          f.from.pitch * (1 - ease(t * 1.25)) +
          kick -
          ease((t - 0.55) / 0.4) * 0.16 * run;
        f.tilt.set(f.pitch);
        f.turn.set(f.yaw);
        f.sy.set(f.y);
        stride += f.side * Math.cos(t * Math.PI);
        if (t >= 1) {
          f.swing = 0;
          f.landed = true;
        }
      } else if (other.swing <= 0) stride += this.k.stride.x * 0.5;
    });
    this.strideGoal = clamp(stride, -1, 1);
  }

  /** Feet during a dive trail behind the body, then tuck in to stand up. */
  stepDive(p, d, dt) {
    const over = d.t - d.hitAt;
    const rise = ease((over - DIVE.down) / DIVE.up);
    this.rise = rise;
    this.strideGoal = 0;
    this.feet.forEach((f, i) => {
      const first = i === (p.side > 0 ? 0 : 1);
      const lag = first ? 0.06 : -0.04;
      const back = lerp(0.18, 0.8, smooth(d.t / d.hitAt)) + lag;
      const kick = smooth(over / 0.24) * (1 - smooth((over - 0.26) / 0.3));
      const y =
        track(d.t / d.hitAt, [
          [0, 0],
          [0.35, 0.1],
          [1, 0.34],
          [1.4, 0.3],
          [2, 0.06],
        ]) +
        kick * (0.26 + i * 0.12);
      const tuck = first
        ? smooth((rise - 0.12) / 0.4)
        : smooth((rise - 0.42) / 0.45);
      const px = -d.dz * f.side * 0.12;
      const pz = d.dx * f.side * 0.12;
      const tx =
        p.x -
        d.dx * lerp(back, -0.06 - lag * 2, tuck) +
        px * lerp(1, 1.4, tuck);
      const tz =
        p.z -
        d.dz * lerp(back, -0.06 - lag * 2, tuck) +
        pz * lerp(1, 1.4, tuck);
      // Follow in the moving body's frame, so speed carries through take-off.
      if (d.t < dt * 1.5 || f.diving !== d.x0) {
        f.diving = d.x0;
        f.sx.set(f.x - p.x);
        f.sz.set(f.z - p.z);
        f.sy.set(f.y);
        f.tilt.set(f.pitch);
      }
      f.x = p.x + f.sx.to(tx - p.x, 17, dt);
      f.z = p.z + f.sz.to(tz - p.z, 17, dt);
      f.y = Math.max(0, f.sy.to(y * (1 - tuck), 19, dt));
      f.yaw = f.turn.turn(this.yaw, 12, dt);
      f.pitch = f.tilt.to(
        lerp(1.15 * smooth(d.t / d.hitAt), i ? 0.2 : 0, tuck),
        15,
        dt,
      );
      f.swing = 0;
    });
  }
  /** Trunk during a dive: launch, flight, belly slide, push-up, stand. */
  layOut(p, d, side, C, normal) {
    const { size, q, joints: J } = this;
    const k = d.t / d.hitAt;
    const over = d.t - d.hitAt;
    const { rise, dive: W } = this;
    const y =
      over < 0
        ? track(k, [
            [0, size.pelvis - 0.12],
            [0.3, size.pelvis - 0.24],
            [0.7, 0.6],
            [1, 0.42],
          ])
        : over < DIVE.down
          ? track(over, [
              [0, 0.42],
              [0.16, 0.15],
              [DIVE.down, 0.14],
            ])
          : track(rise, [
              [0, 0.14],
              [0.35, 0.36],
              [0.65, 0.52],
              [1, size.pelvis - 0.1],
            ]);
    const lean =
      over < 0
        ? track(k, [
            [0, 0.35],
            [0.4, 0.95],
            [1, 1.36],
          ])
        : over < DIVE.down
          ? track(over, [
              [0, 1.36],
              [0.15, 1.5],
              [0.42, 1.34],
              [DIVE.down, 1.28],
            ])
          : track(rise, [
              [0, 1.28],
              [0.4, 0.95],
              [0.75, 0.62],
              [1, 0.25],
            ]);
    this.diveLean = lean;
    const bank = side * 0.24 * smooth(k) * (1 - rise);
    const mix = (a, b) => lerp(a, b, W);
    turn(
      q.pelvis,
      -mix(normal.lean * 0.42, Math.min(lean, 1.5) * lerp(0.95, 0.75, rise)),
      0,
      mix(normal.roll * 0.7, bank * 0.6),
    );
    turn(
      q.chest,
      -mix(normal.lean, lean),
      -side * 0.3 * (1 - rise) * smooth(k) * W,
      mix(normal.roll * 0.85, bank),
    );
    J.pelvis.set(mix(J.pelvis.x, 0), mix(J.pelvis.y, y), mix(J.pelvis.z, 0));
    // Stretch out until the strings can touch the ball, then let go of it.
    const wantReach = Math.hypot(C.x, C.z) - 1.52;
    if (wantReach > 0 && over < 0.25)
      J.pelvis.addScaledVector(
        V(C.x, 0, C.z).normalize(),
        Math.min(wantReach, 0.6) * smooth(k) * (1 - ease(over / 0.25)),
      );
  }

  /** The racket arm follows one curve through the whole stroke. */
  arms(p, C, side, tau, dt, m) {
    const { size, q, joints: J } = this;
    const chest = (x, y, z) => V(x, y, z).applyQuaternion(q.chest).add(J.chest);
    const u = size.top / 1.8;
    const from = (x, y, z) => chest(x * u, y * u, z * u);
    // Blend forehand and backhand, so a change of mind is a movement, not a cut.
    const fore = smooth((side + 1) / 2);
    const both = (a, b) => b.lerp(a, fore);
    const pump = m.stride * m.run;

    const ready = from(0.2, -0.14 + pump * 0.04, -0.38 + pump * 0.14).lerp(
      from(0.3, -0.42, -0.1 + pump * 0.07),
      m.calm,
    );
    const readyAxis = V(-0.62, 0.5, -0.6).lerp(V(0.05, -0.75, -0.62), m.calm);
    if (m.winner > 0.001) {
      const beat = Math.sin(Math.min(this.react * 10, Math.PI * 3)) * 0.08;
      ready.lerp(
        this.style === 2
          ? from(0.34, 0.66 + beat, -0.1)
          : from(0.26, 0.06 + beat, -0.38),
        m.winner,
      );
      readyAxis.lerp(V(0.12, 1, -0.12), m.winner);
    }
    if (m.loser > 0.001) {
      ready.lerp(
        from(0.32, -0.46, -0.02).lerp(
          J.knees[1].clone().add(V(0.02, 0.12, -0.07)),
          m.spent,
        ),
        m.loser,
      );
      readyAxis.lerp(V(0.1, -0.9, -0.4), m.loser);
    }
    const readyFace = V(-0.75, 0.2, 0.5);

    const nominal = chest(
      size.clavicle.x + size.shoulder.x,
      size.clavicle.y + size.shoulder.y,
      size.clavicle.z + size.shoulder.z,
    );
    const toBall = C.clone().sub(nominal);
    const hitAxis = toBall
      .clone()
      .normalize()
      .lerp(both(V(0.1, -0.14, -1), V(-0.06, -0.14, -1)).normalize(), 0.32)
      .normalize();
    const above = smooth((C.y - 1.45) / 0.4);
    hitAxis.lerp(V(0, 1, -0.4).normalize(), above * 0.5).normalize();
    const hit = C.clone().addScaledVector(hitAxis, -RACKET);
    const arm = (size.upperArm + size.foreArm) * 0.985 + 0.055;
    const beyond = smooth((hit.distanceTo(nominal) - arm + 0.12) / 0.12);
    let stretch = 0;
    if (beyond > 0) {
      const far = toBall.length();
      const line = toBall.clone().divideScalar(far);
      hit.lerp(
        nominal.clone().addScaledVector(line, Math.min(arm, far - RACKET)),
        beyond,
      );
      hitAxis.copy(C).sub(hit).normalize();
      const w = m.dive
        ? smooth(m.dive.t / m.dive.hitAt) *
          (1 - ease((m.dive.t - m.dive.hitAt) / 0.25))
        : tau < 0
          ? ease((tau + 0.34) / 0.34)
          : 1 - ease(tau / 0.4);
      stretch = clamp(C.distanceTo(hit) - RACKET, 0, 0.34) * w;
    }
    // Whatever is still missing, the whole trunk makes up, in and out gently.
    this.k.gap.to(stretch, m.dive ? 40 : 27, dt);
    if (this.k.gap.x > 1e-4) {
      const shift = hitAxis.clone().multiplyScalar(this.k.gap.x);
      for (const j of ['pelvis', 'spine', 'chest', 'neck', 'head'])
        J[j].add(shift);
      for (const v of [hit, nominal, ready]) v.add(shift);
      for (let i = 0; i < 2; i++) {
        J.hips[i].add(shift);
        solveJoint(
          J.knees[i],
          J.hips[i],
          J.feet[i],
          size.thigh,
          size.shin,
          J.kneePoles[i],
          0.035,
        );
      }
    }
    const back = both(
      from(0.42, 0.24 + m.high * 0.14, 0.12),
      from(-0.22, 0.2 + m.high * 0.12, -0.18),
    ).lerp(hit, m.soft * 0.25);
    const backAxis = both(V(0.1, 0.92, 0.38), V(-0.5, 0.64, 0.58));
    const lag = back
      .clone()
      .lerp(hit, 0.52)
      .add(
        both(V(0.13, -0.07, 0.07), V(-0.07, -0.09, -0.06)).multiplyScalar(
          1 - above * 0.7,
        ),
      );
    const lagAxis = both(V(0.42, 0.3, 0.86), V(-0.6, 0.2, 0.78)).lerp(
      V(0.1, 0.9, 0.45),
      above * 0.6,
    );
    const through = hit
      .clone()
      .add(
        both(V(-0.2, 0.07, -0.27), V(0.22, 0.08, -0.26)).multiplyScalar(
          lerp(1, 0.6, m.soft),
        ),
      );
    const throughAxis = both(V(-0.55, 0.12, -0.84), V(0.6, 0.14, -0.8)).lerp(
      hitAxis,
      m.soft * 0.45,
    );
    const finish = both(from(-0.3, 0.3, -0.34), from(0.54, 0.35, -0.26)).lerp(
      through,
      m.soft * 0.6,
    );
    const finishAxis = both(V(-0.5, 0.64, 0.58), V(0.6, 0.7, 0.38)).lerp(
      throughAxis,
      m.soft * 0.55,
    );
    const palm = V(-1, both(V(0.1), V(-0.05)).x, both(V(0.12), V(-0.1)).x);

    const hand = along(
      [ready, back, lag, hit, through, finish, ready],
      tau,
      V(),
    );
    const axis = along(
      [
        readyAxis,
        backAxis,
        lagAxis,
        hitAxis,
        throughAxis,
        finishAxis,
        readyAxis,
      ].map((v) => v.clone().normalize()),
      tau,
      V(),
    ).normalize();
    const face = along(
      [readyFace, palm, palm, palm, palm, palm, readyFace].map((v) =>
        v.clone().normalize(),
      ),
      tau,
      V(),
    ).normalize();

    // Remember the grip in the chest's frame, so a cut can be healed over a fifth of a second.
    const inverse = q.chest.clone().invert();
    if (this.fade === 0 && this.held)
      this.from = {
        hand: this.held.hand.clone(),
        axis: this.held.axis.clone(),
        face: this.held.face.clone(),
      };
    if (this.fade < 1 && this.from) {
      const keepOld = 1 - ease(this.fade);
      hand.lerp(
        this.from.hand.clone().applyQuaternion(q.chest).add(J.chest),
        keepOld,
      );
      axis
        .lerp(this.from.axis.clone().applyQuaternion(q.chest), keepOld)
        .normalize();
      face
        .lerp(this.from.face.clone().applyQuaternion(q.chest), keepOld)
        .normalize();
    }
    this.fade = Math.min(
      1,
      this.fade + dt / (tau > -0.1 && tau <= 0 ? 0.09 : 0.2),
    );
    this.held = {
      hand: hand.clone().sub(J.chest).applyQuaternion(inverse),
      axis: axis.clone().applyQuaternion(inverse),
      face: face.clone().applyQuaternion(inverse),
    };

    const W = this.dive;
    if (m.dive) {
      const d = m.dive;
      const go = smooth(d.t / d.hitAt);
      const over = d.t - d.hitAt;
      const h = back.clone().lerp(hit, go);
      const a = backAxis
        .clone()
        .normalize()
        .lerp(hitAxis, go * go)
        .normalize();
      if (over > 0) {
        // Racket skids along the floor ahead of the body, then helps push up.
        const floor = J.chest.clone().add(V(side * 0.2, 0, -0.52));
        floor.y = 0.07;
        const down = ease(over / 0.22);
        h.lerp(floor, down);
        a.lerp(V(side * 0.3, 0.05, -1).normalize(), down).normalize();
        const up = smooth((this.rise - 0.45) / 0.5);
        const press = J.chest.clone().add(V(0.24, 0, -0.2));
        press.y = 0.08;
        h.lerp(press, smooth(this.rise / 0.3) * (1 - up)).lerp(ready, up);
        a.lerp(readyAxis.clone().normalize(), up).normalize();
      }
      hand.lerp(h, W);
      axis.lerp(a, W).normalize();
      face.lerp(V(-0.35 * side, 1, 0.3), W).normalize();
    }
    // The blade can never pass through the boards.
    const tip = hand.y + axis.y * (RACKET + 0.17);
    if (tip < 0.02) axis.y += (0.02 - tip) / (RACKET + 0.17);
    J.racketAxis.copy(axis).normalize();
    J.racketFace
      .copy(face)
      .addScaledVector(J.racketAxis, -face.dot(J.racketAxis))
      .normalize();
    this.setGrip(hand);

    // Shoulder blade follows the arm, so high balls lift the whole shoulder.
    for (let i = 0; i < 2; i++) {
      const c = size.clavicle.clone();
      c.x *= i ? 1 : -1;
      J.clavicles[i].copy(c).applyQuaternion(q.chest).add(J.chest);
    }
    this.shoulder(1, J.hands[1]);
    const inStroke =
      tau < 0 ? ease((tau + 0.5) / 0.25) : 1 - ease((tau - 0.3) / 0.3);
    const pole = V(
      lerp(0.75, lerp(0.3, 0.95, fore), inStroke),
      lerp(-0.8, lerp(-0.75, -0.6, fore), inStroke),
      lerp(0.35, lerp(0.05, 0.1, fore), inStroke),
    ).lerp(V(0.6, 0.75, 0.2), W * 0.5);
    this.bend(1, pole, dt);
    solveJoint(
      J.elbows[1],
      J.shoulders[1],
      J.hands[1],
      size.upperArm,
      size.foreArm,
      J.elbowPoles[1],
    );

    // Free arm: balance, pump, fist, floor. A spring in the chest's own frame.
    const goal = V(
      -0.25 - m.strike * 0.22 - m.calm * 0.05,
      -0.16 + m.strike * 0.2 - m.calm * 0.3 - pump * 0.05,
      -0.3 - pump * 0.2 + lerp(0.26, -0.1, fore) * m.strike + m.calm * 0.24,
    );
    if (m.winner > 0.001)
      goal.lerp(
        V(
          -0.32,
          0.02 + Math.sin(Math.min(this.react * 10, 9.42)) * 0.11,
          -0.36,
        ),
        m.winner,
      );
    if (m.loser > 0.001)
      goal.lerp(V(-0.27, -0.34, 0.06), m.loser * (1 - m.spent));
    goal.multiplyScalar(u);
    if (!this.offset) this.off.set(goal);
    this.offset = true;
    const free = this.off
      .to(goal, 14, dt)
      .clone()
      .applyQuaternion(q.chest)
      .add(J.chest);
    if (m.loser * m.spent > 0.001)
      free.lerp(
        J.knees[0].clone().add(V(-0.02, 0.12, -0.07)),
        m.loser * m.spent,
      );
    if (m.dive) {
      const over = m.dive.t - m.dive.hitAt;
      const air = J.chest.clone().add(V(-0.26, -0.22, -0.3));
      const floor = J.chest.clone().add(V(-0.3, 0, -0.34));
      floor.y = 0.05;
      free
        .lerp(air, smooth(m.dive.t / m.dive.hitAt) * W)
        .lerp(
          floor,
          ease((over + 0.06) / 0.18) * (1 - smooth((this.rise - 0.5) / 0.4)),
        );
    }
    J.hands[0].copy(free);
    this.shoulder(0, J.hands[0]);
    this.bend(0, V(-0.85, -0.6, 0.35), dt);
    solveJoint(
      J.elbows[0],
      J.shoulders[0],
      J.hands[0],
      size.upperArm,
      size.foreArm,
      J.elbowPoles[0],
    );
  }
  /**
   * Swing an elbow towards where it wants to point. When the arm lines up with that
   * direction the answer is undefined, so the elbow keeps its place until it is clear.
   */
  bend(i, pole, dt) {
    const { q, joints: J } = this;
    const arm = J.hands[i].clone().sub(J.shoulders[i]).normalize();
    const goal = pole.normalize().applyQuaternion(q.chest);
    goal.addScaledVector(arm, -goal.dot(arm));
    const sure = goal.length();
    const memory = (this.elbow ||= [null, null]);
    const now = memory[i]
      ? memory[i].clone().applyQuaternion(q.chest)
      : goal.clone();
    now.addScaledVector(arm, -now.dot(arm));
    if (now.lengthSq() < 1e-6) now.copy(goal);
    now.normalize();
    goal.normalize();
    const k = 1 - Math.exp(-dt * 20 * sure * sure);
    if (now.dot(goal) < -0.98) now.add(V(0, -0.2, 0));
    now.lerp(goal, k).normalize();
    J.elbowPoles[i].copy(now);
    memory[i] = now.clone().applyQuaternion(q.chest.clone().invert());
  }
  shoulder(i, wrist) {
    const { size, q, joints: J } = this;
    const sign = i ? 1 : -1;
    const o = size.shoulder.clone();
    o.x *= sign;
    const d = wrist
      .clone()
      .sub(J.clavicles[i])
      .applyQuaternion(q.chest.clone().invert())
      .normalize();
    const lift = lerp(-0.2, 0.42, smooth((d.y + 0.95) / 1.7));
    const forward = clamp(-d.z, -0.5, 1) * 0.24;
    q.clavicles[i]
      .setFromEuler(euler.set(0, sign * forward, sign * lift, 'ZYX'))
      .premultiply(q.chest);
    J.shoulders[i].copy(o).applyQuaternion(q.clavicles[i]).add(J.clavicles[i]);
  }
  /** Orient the hand round the handle; the wrist follows from the grip. */
  setGrip(hand) {
    const { joints: J, q, grip } = this;
    J.racket.copy(hand);
    const basis = (a, n) => {
      const x = a.clone().normalize();
      const y = n.clone().addScaledVector(x, -n.dot(x)).normalize();
      return new THREE.Matrix4().makeBasis(x, y, V().crossVectors(x, y));
    };
    const want = basis(J.racketAxis, J.racketFace);
    const have = basis(grip.axis, grip.palm);
    q.racketHand.setFromRotationMatrix(want.multiply(have.transpose()));
    J.hands[1]
      .copy(hand)
      .sub(grip.offset.clone().applyQuaternion(q.racketHand));
  }
}
