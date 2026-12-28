// Ball flight. The ball leaves the racket hard, dies off the walls and sits up a
// little from the floor: brisk to watch, slow enough to read.
import { COURT, clamp, lerp, sideOf, sideOut } from './court.js';

export const R = 0.065;
export const G = 9.81;
export const BALL = {
  front: 0.64,
  side: 0.76,
  back: 0.6,
  floor: 0.54,
  skid: 0.86,
};

/**
 * Advance the ball one step. Returns `{ events }` with the surfaces struck, or
 * `{ fault }` when the ball is dead.
 */
export function flightStep(b, dt, phys = BALL) {
  const events = [];
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  b.y += b.vy * dt - 0.5 * G * dt * dt;
  b.vy -= G * dt;
  if (b.z < R && b.vz < 0) {
    if (b.y <= COURT.tin + R) return { fault: 'Tin', events };
    if (b.y >= COURT.frontOut - R) return { fault: 'Out', events };
    b.z = 2 * R - b.z;
    b.vz *= -phys.front;
    b.frontHit = true;
    events.push('front');
  }
  if (b.z > COURT.length - R && b.vz > 0) {
    if (b.y >= COURT.backOut - R) return { fault: 'Out', events };
    b.z = 2 * (COURT.length - R) - b.z;
    b.vz *= -phys.back;
    events.push('back');
  }
  const wall = COURT.halfWidth - R;
  if (Math.abs(b.x) > wall) {
    if (b.y >= sideOut(b.z) - R) return { fault: 'Out', events };
    b.x = Math.sign(b.x) * (2 * wall - Math.abs(b.x));
    b.vx *= -phys.side;
    b.vz *= 0.97;
    events.push('side');
  }
  if (b.y < R && b.vy < 0) {
    if (!b.frontHit) return { fault: 'Not up', events };
    b.bounces++;
    if (b.bounces >= 2) {
      b.y = R;
      return { fault: 'Double bounce', events };
    }
    b.y = 2 * R - b.y;
    // The nick: the join of side wall and floor. The ball simply dies.
    const nick =
      Math.abs(b.x) > wall - 0.075 && Math.abs(b.vx) > 1.6 && b.z < 8.6;
    b.vy *= nick ? -0.1 : -phys.floor;
    b.vx *= nick ? 0.3 : 0.92;
    b.vz *= nick ? 0.55 : phys.skid;
    events.push('floor');
    if (nick) events.push('nick');
  }
  return { events };
}

/** Cosmetic physics once a rally is over: the ball bounces and rolls to rest. */
export function looseStep(b, dt) {
  b.vy -= G * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
  const wall = COURT.halfWidth - R;
  let hit = null;
  if (b.y < R) {
    b.y = R;
    if (b.vy < -0.6) hit = 'floor';
    b.vy = b.vy < -0.6 ? b.vy * -0.42 : 0;
    const drag = Math.exp(-dt * 1.6);
    b.vx *= drag;
    b.vz *= drag;
  }
  if (Math.abs(b.x) > wall) {
    b.x = Math.sign(b.x) * wall;
    b.vx *= -0.5;
  }
  if (b.z < R) {
    b.z = R;
    b.vz = Math.abs(b.vz) * 0.4;
  }
  if (b.z > COURT.length - R) {
    b.z = COURT.length - R;
    b.vz = -Math.abs(b.vz) * 0.5;
  }
  return hit;
}

/** Simulate a copy of the ball to its first floor bounce (or fault). */
export function traceFlight(ball, maxTime = 3, step = 1 / 180, phys = BALL) {
  const b = { ...ball };
  const points = [{ x: b.x, y: b.y, z: b.z, t: 0 }];
  let front = null;
  let sides = 0;
  for (let i = 0; i < maxTime / step; i++) {
    const s = flightStep(b, step, phys);
    const t = (i + 1) * step;
    if (s.events.includes('front')) front = { x: b.x, y: b.y, z: b.z, t };
    if (s.events.includes('side')) sides++;
    if (i % 4 === 0 || s.events.length || s.fault)
      points.push({ x: b.x, y: b.y, z: b.z, t });
    if (s.events.includes('floor') || s.fault === 'Double bounce')
      return {
        landing: { x: b.x, z: b.z, time: t },
        nick: s.events.includes('nick'),
        front,
        points,
        sides,
      };
    if (s.fault) return { fault: s.fault, front, points, sides };
  }
  return { points, front, sides };
}

export const predictBounce = (ball, phys = BALL) =>
  traceFlight(ball, 3, 1 / 120, phys).landing || null;

/**
 * Each shot is a pair of values: the first at zero power, the second at full.
 * `height` is where the ball meets the front wall, `depth` where it first lands.
 */
export const SHOTS = {
  drive: { name: 'Drive', height: [2.15, 1.18], depth: [6.95, 8.55], x: 2.92 },
  cross: { name: 'Cross', height: [2.3, 1.28], depth: [6.9, 8.4], x: 2.86 },
  lob: { name: 'Lob', height: [3.15, 3.95], depth: [7.9, 8.75], x: 2.85 },
  drop: { name: 'Drop', height: [0.76, 0.84], depth: [1.15, 1.75], x: 2.95 },
  kill: { name: 'Kill', height: [0.8, 0.7], depth: [3.6, 2.7], x: 2.98 },
  boast: { name: 'Boast', height: [1.02, 0.92], depth: [2.3, 1.75], x: 2.7 },
  serve: { name: 'Serve', height: [3.3, 2.25], depth: [7.7, 8.3], x: 2.75 },
};

/**
 * Solve a ballistic path via the front wall to a floor target. Horizontal speed
 * changes only at the walls, so the path unfolds into a single straight throw and
 * the ball is never steered in mid-air.
 */
export function solveShot(ball, spec, phys = BALL) {
  const boast = !!spec.boast;
  const from = sideOf(ball.x);
  const wall = COURT.halfWidth - R;
  const target = { x: spec.x, z: spec.z };
  const out = Math.max(0.15, ball.z - R);
  const back = (target.z - R) / phys.front;
  const path = out + back;
  const a = out / path;
  const line = ball.y * (1 - a) + R * a;
  // A shot aimed below the ball's own flight line is allowed to find the tin.
  const height =
    spec.height < COURT.tin + R + 0.02
      ? spec.height
      : Math.max(spec.height, Math.min(line + 0.1, 4.2));
  let time = Math.sqrt((2 * Math.max(0.02, height - line)) / (G * a * (1 - a)));
  // 1.95 s keeps the highest lobs under the roof, even from right up at the wall.
  time = clamp(time, Math.max(path / (spec.max ?? 36), 0.24), 1.95);
  const aimX = boast ? from * 2 * wall - target.x : target.x;
  const v = {
    vx: (aimX - ball.x) / time,
    vy: (R - ball.y + 0.5 * G * time * time) / time,
    vz: -path / time,
  };
  const live = (extra) => ({ ...ball, ...extra, frontHit: false, bounces: 0 });
  let trace = traceFlight(live(v), 3.2, 1 / 180, phys);
  // Side walls take pace off the ball, so correct against the simulated landing.
  for (let i = 0; i < 6 && trace.landing; i++) {
    const ex = target.x - trace.landing.x;
    const ez = target.z - trace.landing.z;
    if (Math.abs(ex) < 0.02 && Math.abs(ez) < 0.05) break;
    const flips = trace.sides % 2 ? -1 : 1;
    v.vx += (ex / trace.landing.time) * flips * (trace.sides ? 0.9 : 1);
    v.vz -= (ez / trace.landing.time / phys.front) * 0.7;
    trace = traceFlight(live(v), 3.2, 1 / 180, phys);
  }
  return {
    ...v,
    target,
    front: trace.front,
    points: trace.points,
    landing: trace.landing,
    nick: trace.nick,
    sides: trace.sides,
    fault: trace.fault,
    time: trace.landing?.time ?? trace.points.at(-1).t,
  };
}

/** Turn a shot intent into the ideal target for this ball. */
export function shotSpec(ball, intent) {
  const shot = SHOTS[intent.type] || SHOTS.drive;
  const p = clamp(intent.power ?? 0.6, 0, 1);
  const from = sideOf(ball.x);
  let x = Number.isFinite(intent.x)
    ? clamp(intent.x, -1, 1) * shot.x
    : from * shot.x * (intent.type === 'cross' ? -1 : 1);
  if (intent.type === 'boast') x = -from * shot.x;
  return {
    x,
    z: Number.isFinite(intent.z) ? intent.z : lerp(...shot.depth, p),
    height: lerp(...shot.height, p),
    boast: intent.type === 'boast',
  };
}

export const planShot = (ball, intent, phys = BALL) =>
  solveShot(ball, shotSpec(ball, intent), phys);
