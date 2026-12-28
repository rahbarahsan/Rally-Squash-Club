// Full-body motion from match state. Every part of the body is carried by springs or
// by one continuous curve through the stroke, so nothing ever starts or stops in a
// single frame. Feet are planted in the world and stepped; the racket meets the ball.
import * as THREE from 'three';
import { clamp, lerp, smooth, wrapAngle } from '../core/court.js';
import { DIVE, FOLLOW } from '../core/engine.js';
import { foresee } from '../core/glide.js';
import { Footwork } from './footwork.js';
import { PointSpring, Spring, bearing, ease, track } from './spring.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const euler = new THREE.Euler();
const turn = (q, pitch, yaw, roll) =>
  q.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'));
/** Hand to the middle of the strings. */
export const RACKET = 0.485;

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
    this.walk = new Footwork(size);
    const spring = (names) =>
      Object.fromEntries(names.split(' ').map((n) => [n, new Spring()]));
    this.k = spring(
      'yaw hip vx vz ax az lean roll crouch drop rx rz side calm win lose spent run stride bob shiftX lookX lookY soft effort joy breath height low prep commit gap weight',
    );
    this.k.side.set(1);
    this.k.breath.set(0.2);
    this.aim = new PointSpring(V(), V());
    this.off = new PointSpring(V(), V());
    this.pole = new PointSpring(V(), V());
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
  get feet() {
    return this.walk.feet;
  }
  /** Set to null to start afresh from wherever the player is next seen. */
  set feet(v) {
    this.walk.feet = v;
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
  /** Start clean: a new point, a new scene or the first frame of a replay. */
  settle(p) {
    this.yaw = this.hipYaw = p.facing;
    this.walk.stand(p, p.facing, p.calm ? 1 : 0);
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
      'weight',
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
   * Turn the body: to the ball while waiting, along the run while covering ground, and
   * side-on over the last half second before the stroke. Hips lead, shoulders follow.
   */
  orient(p, tau, dive, dt) {
    const { k } = this;
    const speed = Math.hypot(k.vx.x, k.vz.x);
    if (dive) {
      const heading = Math.atan2(-dive.dx, -dive.dz);
      k.yaw.turn(heading, 15, dt);
      k.hip.turn(heading, 15, dt);
      return { hip: heading, run: 0, near: 0, hit: null };
    }
    const side = p.side || 1;
    const swinging = p.swing > 0;
    const ball = p.windup > 0 || swinging ? p.contact : p.target;
    const eta = swinging ? 0 : p.eta;
    const coming = !swinging && ball && eta < 1.2;
    // 0 while there is time, 1 from just before contact until the swing is through.
    let near = 0;
    if (coming) near = smooth((0.64 - eta) / 0.36);
    if (p.windup > 0) near = 1;
    if (tau >= 0 && this.after)
      near = Math.max(near, 1 - smooth((tau - 0.2) / 0.3));

    // ---- side-on, a little more open to a ball out in front
    if (ball && (coming || tau <= 0.02)) {
      const spot = swinging ? p : foresee(p, Math.max(0, eta));
      const angle = Math.atan2(spot.x - ball.x, spot.z - ball.z) * -side;
      this.strikeYaw =
        -side * clamp(1.22 * 0.55 + clamp(angle, 0.3, 1.9) * 0.45, 0.75, 1.5);
      this.spot = { x: spot.x, z: spot.z };
    }
    const strikeYaw = this.strikeYaw ?? -side * 1.22;

    // ---- on the move or waiting
    const vx = k.vx.x;
    const vz = k.vz.x;
    const go = smooth((speed - 0.7) / 1.5);
    const watch = p.calm ? p.facing : p.facing * 0.6;
    let roam = watch;
    let hip = p.calm ? p.facing : p.facing * 0.42;
    let run = 0;
    if (go > 0) {
      const travel = Math.atan2(-vx, -vz);
      const off = wrapAngle(travel - hip);
      const chasing = !!ball || p.calm;
      // Recovering, you drop back without turning away; chasing, you turn and run.
      const back = !chasing && Math.abs(off) > (this.dropping ? 1.5 : 1.85);
      this.dropping = back;
      const along = back ? wrapAngle(travel + Math.PI) : travel;
      const most = chasing ? 2.7 : 1.05;
      hip = bearing(hip, hip + clamp(wrapAngle(along - hip), -most, most), go);
      roam = bearing(roam, hip, (chasing ? 0.6 : 0.3) * go);
      run = go * smooth((Math.abs(Math.cos(travel - hip)) - 0.45) / 0.4);
    }
    // Hitting off the other foot leaves the hips more open.
    const open = this.walk.lunging && this.walk.lead !== (side > 0 ? 0 : 1);
    const hipStrike = strikeYaw * (open ? 0.55 : 0.9);
    const yawGoal = bearing(roam, strikeYaw, near);
    const hipGoal = bearing(hip, hipStrike, near);
    k.yaw.turn(yawGoal, 11 + near * 5, dt);
    k.hip.turn(hipGoal, 11 + near * 3, dt);
    // Shoulders and hips can only part so far.
    const part = wrapAngle(k.hip.x - k.yaw.x);
    if (Math.abs(part) > 0.95)
      k.hip.x -= Math.sign(part) * (Math.abs(part) - 0.95);
    const hit =
      (coming && eta < 0.7) || (tau >= 0 && tau < 0.1 && this.after)
        ? {
            eta,
            tau: swinging || (tau >= 0 && this.after) ? Math.max(0, tau) : -1,
            spot: tau >= 0 && this.after ? p : this.spot || p,
            yaw: strikeYaw,
            side,
            low: 0,
            short: 0,
          }
        : null;
    return { hip: hipGoal, run, near, hit };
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

    // ---- which way the body faces, and the speed and forces it feels
    const facing = this.orient(p, tau, dive, dt);
    const { hit } = facing;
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

    const run = k.run.to(facing.run * (1 - strike), 12, dt);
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
    else {
      if (hit) {
        hit.low = low;
        hit.short = clamp(flat - reach, 0, 0.8);
      }
      this.walk.step(p, dt, {
        hip: this.hipYaw,
        hipGoal: facing.hip,
        calm,
        run,
        hit,
      });
    }

    // ---- trunk
    const hop = p.split > 0 ? ease(1 - Math.abs(p.split / 0.12 - 1)) : 0;
    const tired = 1 - (p.stamina ?? 1);
    const breath = k.breath.to(0.25 + tired * 0.75, 1, dt);
    const breathe = Math.sin(this.time * 3.1) * lerp(0.6, 1, breath);
    const ready = clamp(1 - run * 0.7 - strike - calm, 0, 1);
    const crouch = k.crouch.to(
      0.03 * (1 - calm) +
        ready * 0.1 +
        strike * (0.05 + low * 0.26) +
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
        ready * 0.2 +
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
    const stride = k.stride.to(dive ? 0 : this.walk.stride, 17, dt);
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
    const leaning = L.swing > 0 === R.swing > 0 ? 0 : L.swing > 0 ? 1 : -1;
    k.shiftX.to(leaning * 0.034 * (1 - run * 0.4), 9, dt);
    // Weight goes from the back foot to the front one through the ball.
    const weight = k.weight.to(
      hit ? lerp(-0.07, 0.13, smooth((tau + 0.24) / 0.28)) * facing.near : 0,
      12,
      dt,
    );
    J.pelvis.set(
      k.rx.x * 0.78 + k.shiftX.x,
      size.pelvis - crouch + bob + jumpy * 0.1 + breathe * 0.0025,
      k.rz.x * 0.78 - weight,
    );

    // Feet are fixed in the world, so long strides pull the hips down.
    const leg = (size.thigh + size.shin) * 0.985;
    const ankle = (f) => {
      const a = local(f.x, 0, f.z);
      a.y = size.ankle + f.up;
      return a;
    };
    let over = 0;
    const ankles = this.feet.map((f, i) => {
      const hip = size.hip.clone();
      hip.x *= i ? 1 : -1;
      hip.applyQuaternion(q.pelvis).add(J.pelvis);
      const missing = (at) => {
        const flatLeg = (at.x - hip.x) ** 2 + (at.z - hip.z) ** 2;
        return hip.y - Math.sqrt(Math.max(0.05, leg * leg - flatLeg)) - at.y;
      };
      let a = ankle(f);
      // The heel comes up first, as it does when you push off; then the hips give.
      const want = dive || f.swing ? 0 : clamp(missing(a) + 0.01, 0, 0.11);
      f.push = f.held.to(Math.asin(clamp(want / 0.135, 0, 0.8)), 22, dt);
      if (f.push > 1e-3 && !dive) {
        this.walk.seat(f, f.push);
        a = ankle(f);
      }
      over = Math.max(over, missing(a) * (f.swing > 0 ? 1 - lift(f) : 1));
      return a;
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
      const knee = hipTurn + wrapAngle(f.yaw - this.hipYaw) * 0.62;
      const pole = J.kneePoles[i].set(
        -Math.sin(knee) + sign * 0.07,
        0.06,
        -Math.cos(knee),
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

  /** Feet during a dive trail behind the body, then tuck in to stand up. */
  stepDive(p, d, dt) {
    const over = d.t - d.hitAt;
    const rise = ease((over - DIVE.down) / DIVE.up);
    this.rise = rise;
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
        f.sx.set(f.bx - p.x);
        f.sz.set(f.bz - p.z);
        f.sy.set(f.lift);
        f.sole.set(f.pitch);
        f.spin.set(f.yaw);
      }
      f.bx = p.x + f.sx.to(tx - p.x, 17, dt);
      f.bz = p.z + f.sz.to(tz - p.z, 17, dt);
      f.lift = Math.max(0, f.sy.to(y * (1 - tuck), 19, dt));
      f.yaw = f.spin.turn(this.yaw, 12, dt);
      f.pitch = f.sole.to(
        lerp(1.15 * smooth(d.t / d.hitAt), i ? 0.2 : 0, tuck),
        15,
        dt,
      );
      f.swing = 0;
      this.walk.seat(f);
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

    // Racket head up, in front of the chest, where either side is a short way off.
    const ready = from(0.15, -0.07 + pump * 0.04, -0.43 + pump * 0.16).lerp(
      from(0.3, -0.42, -0.1 + pump * 0.07),
      m.calm,
    );
    const readyAxis = V(-0.44, 0.76, -0.48).lerp(V(0.05, -0.75, -0.62), m.calm);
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
      lerp(0.42, lerp(0.3, 0.95, fore), inStroke),
      lerp(-0.95, lerp(-0.75, -0.6, fore), inStroke),
      lerp(0.25, lerp(0.05, 0.1, fore), inStroke),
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
      -0.13 - m.run * 0.12 - m.strike * 0.34 * (1 - m.run) - m.calm * 0.17,
      -0.12 - m.run * 0.04 + m.strike * 0.16 - m.calm * 0.34 - pump * 0.05,
      -0.42 +
        m.run * 0.12 -
        pump * 0.2 +
        lerp(0.38, 0.02, fore) * m.strike +
        m.calm * 0.36,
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
    this.bend(
      0,
      V(lerp(-0.5, -0.85, m.strike), lerp(-0.95, -0.6, m.strike), 0.3),
      dt,
    );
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
