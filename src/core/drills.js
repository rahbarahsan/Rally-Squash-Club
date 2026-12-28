// Training: what is fed, where it should go, and what it is worth. No browser code.
import { clamp, lerp, seeded } from './court.js';

const near = (e, z) =>
  Math.abs(e.x - z.x) <= z.w / 2 && Math.abs(e.z - z.z) <= z.d / 2;
/** Best zone a landing point falls in. */
export function zoneScore(landing, zones) {
  let best = 0;
  for (const z of zones) if (near(landing, z)) best = Math.max(best, z.points);
  return best;
}
const both = (x, z, w, d, points, color) =>
  [-1, 1].map((s) => ({ x: s * x, z, w, d, points, color }));
const GOLD = '#ffd84a';
const LIME = '#d5fa68';

/**
 * `shot` is the one being practised. `feed(rng, i)` gives { x, z, height, time, from } for ball `i`; `judge(landing,
 * hit, zones)` a mark from 0 to 3. `medals` are the totals for bronze, silver, gold.
 */
export const DRILLS = [
  {
    id: 'length',
    name: 'Good length',
    shot: 'drive',
    note: 'Deep and tight. The back corners score most.',
    swipe: 'up',
    balls: 12,
    medals: [14, 22, 29],
    zones: [
      ...both(2.45, 8.1, 1.3, 2.4, 3, GOLD),
      ...both(1.9, 7.4, 2.5, 3.9, 1, LIME),
    ],
    feed: (r, i) => ({
      x: (i % 2 ? -1 : 1) * lerp(1.7, 2.4, r()),
      z: lerp(4.6, 6.4, r()),
      height: lerp(1.8, 2.5, r()),
      time: lerp(0.95, 1.15, r()),
    }),
    judge: (at, hit, zones) => zoneScore(at, zones),
  },
  {
    id: 'short',
    name: 'Short game',
    shot: 'drop',
    note: 'Die it in the front corners.',
    swipe: 'down',
    balls: 12,
    medals: [14, 22, 29],
    zones: [
      ...both(2.5, 1.1, 1.3, 1.7, 3, GOLD),
      ...both(2.1, 1.6, 2.1, 2.7, 1, LIME),
    ],
    feed: (r, i) => ({
      x: (i % 2 ? 1 : -1) * lerp(1.2, 2.2, r()),
      z: lerp(3.4, 4.8, r()),
      height: lerp(1.5, 2.2, r()),
      time: lerp(0.95, 1.1, r()),
    }),
    judge: (at, hit, zones) => zoneScore(at, zones),
  },
  {
    id: 'cross',
    name: 'Change of direction',
    shot: 'cross',
    note: 'Find the far back corner.',
    swipe: 'angle',
    balls: 12,
    medals: [14, 22, 29],
    zones: [
      ...both(2.3, 8, 1.6, 2.6, 3, GOLD),
      ...both(1.8, 7.3, 2.7, 4, 1, LIME),
    ],
    feed: (r, i) => ({
      x: (i % 2 ? -1 : 1) * lerp(1.8, 2.5, r()),
      z: lerp(4.4, 6.2, r()),
      height: lerp(1.8, 2.4, r()),
      time: lerp(0.95, 1.12, r()),
    }),
    // Only a ball that crosses the court counts.
    judge: (at, hit, zones) =>
      Math.sign(at.x) === Math.sign(hit.x) ? 0 : zoneScore(at, zones),
  },
  {
    id: 'volley',
    name: 'No bounce',
    shot: 'drive',
    note: 'Hit it before it lands. Deep volleys score more.',
    swipe: 'up',
    balls: 12,
    medals: [12, 20, 28],
    zones: [...both(2.2, 7.6, 1.9, 3.6, 3, GOLD)],
    feed: (r, i) => ({
      x: (i % 2 ? -1 : 1) * lerp(0.8, 1.9, r()),
      z: lerp(7.8, 8.8, r()),
      height: lerp(2.6, 3.3, r()),
      time: lerp(1.15, 1.4, r()),
    }),
    judge: (at, hit, zones) =>
      hit.volley ? Math.max(1, zoneScore(at, zones)) : 0,
  },
  {
    id: 'lob',
    name: 'Over the top',
    shot: 'lob',
    note: 'High, slow and into the back corners.',
    swipe: 'scoop',
    balls: 10,
    medals: [11, 18, 25],
    zones: [...both(2.3, 8.3, 1.7, 2.3, 3, GOLD)],
    feed: (r, i) => ({
      x: (i % 2 ? 1 : -1) * lerp(1.6, 2.4, r()),
      z: lerp(2.2, 3.6, r()),
      height: lerp(1.2, 1.7, r()),
      time: lerp(0.8, 1, r()),
    }),
    judge: (at, hit, zones) =>
      hit.shot === 'lob' ? Math.max(1, zoneScore(at, zones)) : 0,
  },
  {
    id: 'boast',
    name: 'Off the side',
    shot: 'boast',
    note: 'Two walls, then short.',
    swipe: 'side',
    balls: 10,
    medals: [11, 18, 25],
    zones: [
      ...both(2.1, 1.9, 2, 2.6, 3, GOLD),
      { x: 0, z: 2.3, w: 6.2, d: 3.8, points: 1, color: LIME },
    ],
    feed: (r, i) => ({
      x: (i % 2 ? -1 : 1) * lerp(2.2, 2.75, r()),
      z: lerp(6.8, 7.7, r()),
      height: lerp(1.9, 2.4, r()),
      time: lerp(1, 1.15, r()),
    }),
    judge: (at, hit, zones) =>
      hit.shot === 'boast' ? zoneScore(at, zones) : 0,
  },
  {
    id: 'timing',
    name: 'In the pocket',
    note: 'Where it goes doesn’t matter. When you hit it does.',
    swipe: 'up',
    balls: 14,
    medals: [18, 28, 37],
    zones: [],
    feed: (r) => ({
      x: (r() < 0.5 ? -1 : 1) * lerp(0.9, 2.7, r()),
      z: lerp(3.2, 7.2, r()),
      height: lerp(1.4, 3, r()),
      time: lerp(0.75, 1.35, r()),
    }),
    judge: (at, hit) =>
      ({ perfect: 3, good: 2, early: 1, stretch: 1, late: 1 })[hit.grade] ?? 0,
  },
  {
    id: 'wall',
    name: 'Wall rally',
    note: 'Just you and the wall. Keep it alive as it gets faster.',
    swipe: 'up',
    solo: true,
    medals: [15, 35, 70],
  },
];
export const drillById = (id) => DRILLS.find((d) => d.id === id);
export const MEDALS = ['Bronze', 'Silver', 'Gold'];
/** 0 none, 1 bronze, 2 silver, 3 gold. */
export const medalFor = (drill, score) =>
  drill.medals.filter((m) => score >= m).length;

// ------------------------------------------------------------------- the daily ten
/** Local calendar day as YYYY-MM-DD. */
export function dayKey(date = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
export function daySeed(key) {
  let h = 2166136261;
  for (const c of `rally ${key}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) % 1000003;
}
/** The same ten balls and ten targets for everyone, all day. */
export function dailyBalls(key) {
  const r = seeded(daySeed(key));
  const spots = [
    { x: 2.45, z: 8.2 },
    { x: -2.45, z: 8.2 },
    { x: 2.45, z: 1.3 },
    { x: -2.45, z: 1.3 },
    { x: 2.3, z: 6.8 },
    { x: -2.3, z: 6.8 },
    { x: 0.4, z: 8.4 },
    { x: -2.2, z: 3 },
    { x: 2.2, z: 3 },
    { x: 0, z: 1.6 },
  ];
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  return spots.map((target, i) => {
    const side = r() < 0.5 ? -1 : 1;
    const deep = r();
    return {
      target,
      feed: {
        x: side * lerp(1.1, 2.5, r()),
        z: lerp(2.8, 6.8, deep),
        height: lerp(1.5, 2.8, r()),
        time: lerp(0.9, 1.2, clamp(deep + (r() - 0.5) * 0.3, 0, 1)) - i * 0.012,
      },
    };
  });
}
export const RINGS = [0.62, 1.15, 1.9];
/** 3 in the middle, 2 in the ring, 1 for close. */
export function ringScore(landing, target) {
  const d = Math.hypot(landing.x - target.x, landing.z - target.z);
  return d < RINGS[0] ? 3 : d < RINGS[1] ? 2 : d < RINGS[2] ? 1 : 0;
}
export function shareText(day, marks, streak, link = '') {
  const total = marks.reduce((a, b) => a + b, 0);
  const row = marks.map((m) => ['⬛', '🟧', '🟨', '🟩'][m]).join('');
  const nice = new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return [
    `Rally Squash Club, Daily Ten, ${nice}`,
    `${total}/30${streak > 1 ? `, ${streak} days running` : ''}`,
    row,
    link,
  ]
    .filter(Boolean)
    .join('\n');
}
/** What a wall rally says when it is passed on. */
export function wallText(hits, link = '') {
  return [
    `I kept a wall rally going for ${hits} ${hits === 1 ? 'hit' : 'hits'} in Rally Squash Club. Can you beat it?`,
    link,
  ]
    .filter(Boolean)
    .join('\n');
}
/** Yesterday keeps a streak alive; anything older starts again. */
export function nextStreak(daily, today) {
  if (daily.day === today) return daily.streak;
  const y = new Date(`${today}T12:00:00`);
  y.setDate(y.getDate() - 1);
  return daily.day === dayKey(y) ? daily.streak + 1 : 1;
}
