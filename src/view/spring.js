// Small pieces of movement that everything else is built from.
import { clamp, lerp, smooth, wrapAngle } from '../core/court.js';

/** Starts and ends with no speed and no push: how a limb really moves. */
export const ease = (t) => {
  const k = clamp(t, 0, 1);
  return k * k * k * (k * (6 * k - 15) + 10);
};
/** A smooth line through `[time, value]` pairs. */
export const track = (t, keys) => {
  for (let i = 1; i < keys.length; i++)
    if (t <= keys[i][0]) {
      const [a, x] = keys[i - 1];
      const [b, y] = keys[i];
      return lerp(x, y, smooth((t - a) / (b - a)));
    }
  return keys.at(-1)[1];
};
/** Part of the way from one heading to another, the short way round. */
export const bearing = (from, to, k) => from + wrapAngle(to - from) * k;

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
/** The same for a point: `x` and `v` are vectors supplied by the caller. */
export class PointSpring {
  constructor(x, v) {
    this.x = x;
    this.v = v;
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
