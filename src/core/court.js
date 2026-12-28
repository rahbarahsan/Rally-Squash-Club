// Court geometry in metres. Origin: centre of the front-wall floor line.
// +x is right, +y is up, +z runs from the front wall to the back wall.
export const COURT = {
  halfWidth: 3.2,
  length: 9.75,
  tin: 0.48,
  service: 1.78,
  frontOut: 4.57,
  backOut: 2.13,
  short: 5.49,
  box: 1.6,
};
/** Where a good player stands between shots. */
export const T_ZONE = { x: 0, z: 5.75, radius: 1.15 };
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};
export const approach = (v, target, amount) =>
  v < target ? Math.min(target, v + amount) : Math.max(target, v - amount);
export const sideOf = (x) => (x < 0 ? -1 : 1);
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** Height of the sloping out line on the side walls at a given depth. */
export const sideOut = (z) =>
  lerp(COURT.frontOut, COURT.backOut, clamp(z / COURT.length, 0, 1));
/** Small deterministic generator (mulberry32): daily challenges and tests. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
