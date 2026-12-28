// How players gather and lose speed. The match moves them by these rules, and their
// feet use the same rules to know where the body is about to be.
import { clamp, lerp } from './court.js';

/** Metres per second, per second: driving off the floor, stopping dead, slowing early. */
const GRIP = 17;
const STOP = 30;
const BRAKE = 15;

/** Bring a velocity towards the one that is wanted, as fast as the shoes allow. */
export function glide(s, wx, wz, dt, { stopping = false, stamina = 1 } = {}) {
  const dx = wx - s.vx;
  const dz = wz - s.vz;
  const d = Math.hypot(dx, dz);
  const grip = (stopping ? STOP : GRIP) * lerp(0.75, 1, stamina);
  const change = Math.min(1, (grip * dt) / Math.max(1e-4, d));
  s.vx += dx * change;
  s.vz += dz * change;
}
/** The share of full speed, each way, that heads for a place and arrives in balance. */
export function heading(s, goal, speed) {
  const dx = goal.x - s.x;
  const dz = goal.z - s.z;
  const d = Math.hypot(dx, dz);
  if (d <= 0.03) return [0, 0];
  const f = Math.min(1, Math.sqrt(2 * BRAKE * (d - 0.03)) / speed);
  return [(dx / d) * f, (dz / d) * f];
}
/** Nobody hits and runs at once: speed dies away through the stroke. */
export function plant(s, dt) {
  const k = Math.exp(-dt * 10);
  s.vx *= k;
  s.vz *= k;
}
/** Where a player will be, and how fast they will be going, in a moment's time. */
export function foresee(p, seconds) {
  const s = { x: p.x, z: p.z, vx: p.vx, vz: p.vz };
  const n = Math.max(1, Math.ceil(seconds / 0.03));
  const h = seconds / n;
  const { goal, going } = p;
  for (let i = 0; i < n; i++) {
    const [x, z] = goal ? heading(s, goal, goal.speed) : [0, 0];
    const wx = goal ? x * goal.speed : going?.x || 0;
    const wz = goal ? z * goal.speed : going?.z || 0;
    glide(s, wx, wz, h, {
      stopping: Math.hypot(wx, wz) < 0.05 * (goal?.speed || 4),
      stamina: p.stamina ?? 1,
    });
    if (i * h < p.hitting) plant(s, h);
    s.x = clamp(s.x + s.vx * h, -2.88, 2.88);
    s.z = clamp(s.z + s.vz * h, 0.55, 9.3);
  }
  return s;
}
