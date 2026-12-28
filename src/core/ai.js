// Rival decisions. A rival looks at where each shot would leave the other player
// and weighs that against its own habits, touch and how good its position is.
import { COURT, T_ZONE, clamp, lerp, sideOf, smooth } from './court.js';
import { R, flightStep, planShot } from './flight.js';

export const NEUTRAL = {
  drive: 1,
  cross: 0.85,
  lob: 0.45,
  drop: 0.6,
  kill: 0.45,
  boast: 0.4,
};

/** Baseline attributes for a skill from 0 (first lesson) to 1 (world number one). */
export function attributes(skill, more = {}) {
  const s = clamp(skill, 0, 1);
  return {
    speed: lerp(2.45, 4.1, s),
    reach: lerp(1.12, 1.34, s),
    reaction: lerp(0.42, 0.16, s),
    accuracy: lerp(0.42, 0.97, s),
    power: lerp(0.25, 0.8, s),
    touch: lerp(0.3, 0.9, s),
    stamina: lerp(0.35, 0.9, s),
    volley: lerp(0.06, 0.6, s),
    read: lerp(0, 0.9, s),
    wits: lerp(0.12, 0.95, s),
    grit: lerp(0.05, 0.6, s),
    style: NEUTRAL,
    ...more,
  };
}

/** Remember where a player tends to hit from each side of the court. */
export function noteShot(p, ball, plan) {
  const long = (plan.landing?.z ?? plan.target.z) > 5;
  p.history.push({
    side: sideOf(ball.x),
    to: sideOf(plan.landing?.x ?? plan.target.x),
    long,
  });
  if (p.history.length > 14) p.history.shift();
}

/**
 * The T, shaded towards what this player has learnt to expect. The basic spot follows
 * where professionals really wait: about 6.3 m back while the other player digs a ball
 * out of the back, stepping up to 5.1 m when they are at the front, and always a touch
 * towards their side. (Averages measured from the SquashAI position data.)
 */
export function recoverySpot(game, p, waiting = false) {
  const other = game.players[1 - p.id];
  const spot = { x: 0, z: T_ZONE.z };
  if (game.solo) return spot;
  const b = game.ball;
  if (!waiting) {
    const h = other.plan || other;
    spot.x = clamp(h.x * 0.07, -0.24, 0.24);
    spot.z =
      lerp(5.1, 6.2, smooth((h.z - 2) / 2.6)) + 0.1 * smooth((h.z - 6.4) / 1.4);
  }
  const read = p.human ? 0 : p.attrs.read;
  if (read > 0.25 && other.history.length >= 5) {
    const here = other.history.filter((h) => h.side === sideOf(b.x));
    if (here.length >= 3) {
      const same = here.filter((h) => h.to === h.side).length / here.length;
      const long = here.filter((h) => h.long).length / here.length;
      spot.x += sideOf(b.x) * (same - 0.5) * 1.1 * read;
      spot.z += (long - 0.62) * 1.5 * read;
    }
  }
  return spot;
}

/** How far short of the ball the other player will be: above 0 is a winner. */
export function pressure(plan, ball, defender, physics) {
  const b = {
    ...ball,
    vx: plan.vx,
    vy: plan.vy,
    vz: plan.vz,
    frontHit: false,
    bounces: 0,
  };
  let best = 1.6;
  const speed = defender.attrs.speed;
  for (let i = 1; i <= 160; i++) {
    const dt = 1 / 60;
    if (flightStep(b, dt, physics).fault) break;
    if (!b.frontHit || b.y > 2.2) continue;
    const t = i * dt;
    const gap =
      (Math.hypot(b.x - defender.x, b.z - defender.z) - 0.95) / speed -
      Math.max(0, t - defender.attrs.reaction * 0.8);
    const awkward = b.y < 0.25 || Math.abs(b.x) > COURT.halfWidth - R - 0.18;
    best = Math.min(best, gap + (awkward ? 0.12 : 0));
  }
  return best;
}

/** Estimated contact quality before luck, as the hitter would sense it. */
function outlook(p, ball) {
  const d = Math.hypot(ball.x - p.x, ball.z - p.z);
  const { reach } = p.attrs;
  return clamp(
    1 -
      0.42 * clamp((d - 0.95) / (reach - 0.95), 0, 1) -
      0.13 * clamp((0.24 - ball.y) / 0.17, 0, 1) -
      0.16 * clamp((Math.abs(ball.x) - 2.93) / 0.2, 0, 1) -
      0.14 * clamp((0.5 - p.stamina) / 0.5, 0, 1) -
      (1 - p.attrs.accuracy) * 0.28,
    0.2,
    1,
  );
}
/** Chance an attacking shot finds the tin. Shared with the match engine. */
export function tinRisk(quality, touch, depth) {
  const far = clamp((depth - 3.5) / 5.5, 0, 1);
  return clamp(
    Math.max(0, 1 - quality - 0.17) * lerp(1.5, 0.8, touch) +
      far * lerp(0.24, 0.07, touch),
    0,
    0.85,
  );
}

export function chooseShot(game, p, ball) {
  const { attrs } = p;
  const rng = game.rng;
  const other = game.players[1 - p.id];
  const from = sideOf(ball.x);
  const style = { ...NEUTRAL, ...attrs.style };
  const quality = outlook(p, ball);
  const trouble = clamp((0.92 - quality) / 0.4, 0, 1);
  const options = [
    ['drive', from, 0.5 + rng() * 0.5],
    ['cross', -from, 0.45 + rng() * 0.5],
    ['lob', rng() < 0.65 ? -from : from, 0.3 + rng() * 0.6],
    ['drop', rng() < 0.75 ? from : -from, rng() * 0.7],
    ['kill', rng() < 0.55 ? from : -from, 0.4 + rng() * 0.6],
    ['boast', -from, rng()],
  ];
  const last = p.history.slice(-3);
  let pick = null;
  for (const [type, x, power] of options) {
    const plan = planShot(ball, { type, x, power }, game.physics);
    if (plan.fault) continue;
    const short = type === 'drop' || type === 'kill' || type === 'boast';
    const margin = pressure(plan, ball, other, game.physics);
    const win = 1 / (1 + Math.exp(-(margin + 0.1) / 0.1));
    const risk = short ? tinRisk(quality, attrs.touch, ball.z) : 0;
    // Patience runs out: long rallies tempt everyone into going for more.
    const itch = clamp((game.rally - 5) / 12, 0, 1) * 0.8;
    let sense = win * (2.1 + itch) - risk * (2.4 - itch * 1.4);
    if (short) {
      // A short ball the other player reaches in comfort hands them the attack.
      sense -= clamp((-margin - 0.15) / 0.5, 0, 1) * (0.75 - itch * 0.6);
      sense += itch * 0.5;
      if (type === 'kill') sense += ball.y > 0.85 ? 0.15 : -0.35;
      if (type === 'boast') sense += trouble * 0.5 - 0.15;
    } else {
      sense += 0.42 - trouble * (type === 'lob' ? -0.35 : 0.25);
      if (type === 'cross' && Math.abs(other.x) < 0.6 && other.z < 6.4)
        sense -= 0.22; // Straight into a volleyer's strings.
      if (type === 'lob') sense -= 0.3;
    }
    const same = last.filter(
      (h) => h.to === sideOf(x) && h.long === !short,
    ).length;
    const value =
      sense * lerp(0.25, 1.35, attrs.wits) +
      Math.log(Math.max(0.03, style[type])) * 0.6 -
      Math.max(0, same - 1) * 0.25 +
      (rng() - 0.5) * lerp(1.8, 0.7, attrs.wits);
    if (!pick || value > pick.value) pick = { type, x, power, value };
  }
  pick ||= { type: 'drive', x: from, power: 0.6 };
  return {
    type: pick.type,
    x: pick.x * 0.98,
    power: clamp(pick.power * lerp(0.8, 1.05, attrs.power), 0, 1),
    at: game.elapsed,
    late: 0,
  };
}
