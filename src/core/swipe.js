// Turning a flick into a squash shot. Works on plain points, so fingers, mice and
// thumbsticks all share one vocabulary:
//   up          drive down your own wall; angled away, a crosscourt
//   up, slowly  lob (or scoop: down, then up)
//   down        drop; a hard chop down is a kill
//   sideways    into the near wall, a boast; away from it, a flat kill
import { clamp, lerp } from './court.js';

export const SLOW = 3.6; // swipe units per second below which a drive floats up
export const FAST = 17;
const DEG = 180 / Math.PI;

export const swipePower = (speed) =>
  clamp(Math.log(Math.max(0.1, speed) / SLOW) / Math.log(FAST / SLOW), 0, 1);

/** Landing side for an upward swipe: snapped to a wall, never down the middle. */
function lane(angle, side) {
  const away = -angle * side;
  if (away < 12) return side;
  return -side * lerp(0.62, 1, clamp((away - 12) / 22, 0, 1));
}

/**
 * `angle` is degrees clockwise from straight up. `side` is the side of the court
 * the ball is on; pass `centre` when it is near the middle and either will do.
 */
export function shotFromSwipe({
  angle,
  power = 0.6,
  scoop = false,
  side = 1,
  centre = false,
}) {
  const bend = Math.abs(angle);
  if (centre && bend > 7 && bend < 173) side = Math.sign(angle);
  const toWall = angle * side;
  if (bend <= 68 || scoop) {
    if (scoop || power <= 0.02)
      return {
        type: 'lob',
        x: lane(scoop ? clamp(angle, -60, 60) : angle, side),
        power: scoop ? lerp(0.35, 0.8, power) : 0.5,
      };
    if (toWall > 46 && !centre)
      return { type: 'boast', x: -side, power: lerp(0.3, 1, power) };
    const x = lane(angle, side);
    return {
      type: Math.sign(x) === side ? 'drive' : 'cross',
      x,
      power: lerp(0.25, 1, power),
    };
  }
  if (bend < 118)
    return toWall > 0 && !centre
      ? { type: 'boast', x: -side, power: lerp(0.3, 1, power) }
      : { type: 'kill', x: Math.sign(angle), power: Math.max(0.5, power) };
  const x = 180 - bend < 22 ? side : Math.sign(angle);
  return power < 0.74
    ? { type: 'drop', x, power: power / 0.74 }
    : { type: 'kill', x, power };
}

/**
 * Follows one swipe. `unit` is the length in pixels of a comfortable full swipe;
 * speeds are measured in units per second so every screen feels the same.
 */
export class SwipeTracker {
  constructor({ unit = 140, minimum = 0.17 } = {}) {
    this.unit = unit;
    this.minimum = minimum;
    this.reset();
  }
  reset() {
    this.points = [];
    this.peak = 0;
    this.quiet = 0;
    this.low = null;
    this.done = false;
  }
  get active() {
    return this.points.length > 0 && !this.done;
  }
  start(x, y, t) {
    this.reset();
    this.points.push({ x, y, t });
    this.low = { x, y, t };
  }
  /** Add a point. Returns true once the flick has clearly finished. */
  move(x, y, t) {
    if (!this.active) return false;
    const last = this.points.at(-1);
    if (t <= last.t) return false;
    this.points.push({ x, y, t });
    if (y > this.low.y) this.low = { x, y, t };
    const speed = this.speedNow(t);
    this.peak = Math.max(this.peak, speed);
    const read = this.read();
    if (!read) return false;
    // The flick is over when the hand has nearly stopped. A downward stroke may
    // still be the start of a scoop, so give it a moment longer.
    if (speed < this.peak * 0.34) this.quiet += t - last.t;
    else this.quiet = 0;
    const wait = Math.abs(read.angle) > 110 ? 90 : 24;
    return read.length > 0.45 && this.quiet > wait;
  }
  speedNow(t, span = 45) {
    let i = this.points.length - 1;
    while (i > 0 && t - this.points[i].t < span) i--;
    const a = this.points[i];
    const b = this.points.at(-1);
    const dt = Math.max(1, b.t - a.t);
    return (Math.hypot(b.x - a.x, b.y - a.y) / this.unit / dt) * 1000;
  }
  /** The gesture so far, or null while it is still only a touch. */
  read() {
    const a = this.points[0];
    const b = this.points.at(-1);
    if (!a || a === b) return null;
    const dip = (this.low.y - a.y) / this.unit;
    const rise = (this.low.y - b.y) / this.unit;
    const scoop = dip > 0.2 && rise > Math.max(0.24, dip * 0.45);
    const from = scoop ? this.low : a;
    const dx = b.x - from.x;
    const dy = b.y - from.y;
    const length = Math.hypot(dx, dy) / this.unit;
    if (length < this.minimum) return null;
    return {
      angle: Math.atan2(dx, -dy) * DEG,
      length,
      scoop,
      power: swipePower(this.peak),
    };
  }
  finish() {
    const read = this.read();
    this.done = true;
    return read;
  }
}

/** Thumbstick flicks: fires as the stick reaches its rim. */
export class StickFlick {
  constructor() {
    this.armed = true;
    this.left = 0;
    this.pending = null;
  }
  /** Returns a gesture on the frame a flick completes, otherwise null. */
  sample(x, y, t) {
    const m = Math.hypot(x, y);
    if (m < 0.28) {
      this.left = t;
      this.armed = true;
      if (this.pending) return this.take();
      return null;
    }
    const angle = Math.atan2(x, -y) * DEG;
    if (this.pending) {
      if (Math.abs(angle) < 75 && m > 0.6) {
        const power = this.pending.power;
        this.pending = null;
        this.armed = false;
        return { angle, power, scoop: true, length: 1 };
      }
      return t > this.pending.until ? this.take() : null;
    }
    if (!this.armed || m < 0.78) return null;
    this.armed = false;
    // 30 ms from centre to rim is a full-blooded swing, 200 ms a caress.
    const power = clamp(1 - (t - this.left - 30) / 170, 0, 1);
    const flick = { angle, power, scoop: false, length: 1 };
    if (Math.abs(angle) > 120) {
      this.pending = { ...flick, until: t + 130 };
      return null;
    }
    return flick;
  }
  take() {
    const { until: _until, ...flick } = this.pending;
    this.pending = null;
    return flick;
  }
}
