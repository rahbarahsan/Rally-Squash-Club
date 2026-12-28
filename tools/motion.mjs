// Finds snaps in the animation: plays rallies headlessly, follows every joint in the
// world and reports the hardest accelerations. node tools/motion.mjs [seconds]
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { SquashGame, FORMATS } from '../src/core/engine.js';
import { rivalAttributes, rivalById } from '../src/core/rivals.js';
import { seeded } from '../src/core/court.js';
import { parseRoster } from '../src/view/assets.js';
import { AthletePose, RACKET, measure } from '../src/view/pose.js';

const seconds = +(process.argv[2] || 60);
const file = readFileSync(
  new URL('../public/models/athletes.bin', import.meta.url),
);
const roster = parseRoster(
  file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
);
const joints = (id) => {
  const info = roster.people[id];
  const J = {};
  roster.joints.forEach(
    (n, k) => (J[n] = new THREE.Vector3().fromArray(info.joints, k * 3)),
  );
  return J;
};
const ids = ['idris', 'astrid'];
const size = ids.map((id) => measure(joints(id)));
const pose = size.map((s, i) => new AthletePose(s, { seed: i + 1 }));
const game = new SquashGame({
  humans: [false, false],
  attrs: ids.map((id) => rivalAttributes(rivalById(id))),
  format: { points: 99, games: 1 },
  rng: seeded(7),
  tempo: 1,
  slowmo: false,
});
void FORMATS;
const FPS = 60;
const follow = {
  root: () => ({ x: 0, y: 0, z: 0 }),
  pelvis: (p) => p.joints.pelvis,
  chest: (p) => p.joints.chest,
  head: (p) => p.joints.head,
  handL: (p) => p.joints.hands[0],
  handR: (p) => p.joints.hands[1],
  elbowR: (p) => p.joints.elbows[1],
  elbowL: (p) => p.joints.elbows[0],
  kneeL: (p) => p.joints.knees[0],
  kneeR: (p) => p.joints.knees[1],
  footL: (p) => p.joints.feet[0],
  footR: (p) => p.joints.feet[1],
  racket: (p) =>
    p.joints.racket.clone().addScaledVector(p.joints.racketAxis, RACKET),
};
// What a trained body can do, in m/s²: beyond this it reads as a snap.
const LIMIT = {
  root: 45,
  pelvis: 45,
  chest: 70,
  head: 70,
  handL: 260,
  handR: 700,
  elbowR: 420,
  elbowL: 240,
  kneeL: 260,
  kneeR: 260,
  footL: 420,
  footR: 420,
  racket: 2600,
};
const track = [0, 1].map(() =>
  Object.fromEntries(Object.keys(follow).map((k) => [k, []])),
);
const worst = Object.fromEntries(Object.keys(follow).map((k) => [k, []]));
const slide = [];
const label = (p, g) =>
  `${g.phase}${p.dive ? ' dive' : ''}${p.windup ? ' windup' : ''}${p.swing ? ' swing' + (1 - p.swing / 0.5).toFixed(2) : ''}${p.reaction ? ' ' + p.reaction : ''}${p.calm ? ' calm' : ''} prep${p.prep.toFixed(1)}`;
for (let f = 0; f < seconds * FPS; f++) {
  for (let i = 0; i < 2; i++) game.update(1 / 120);
  game.drainEvents();
  game.players.forEach((p, i) => {
    pose[i].update(p, game.ball, 1 / FPS);
    const c = Math.cos(pose[i].yaw);
    const s = Math.sin(pose[i].yaw);
    for (const [k, get] of Object.entries(follow)) {
      const q = get(pose[i]);
      const w = [p.x + q.x * c + q.z * s, q.y, p.z - q.x * s + q.z * c];
      const t = track[i][k];
      t.push(w);
      if (t.length > 3) t.shift();
      if (t.length < 3) continue;
      const a =
        Math.hypot(...w.map((_, d) => t[2][d] - 2 * t[1][d] + t[0][d])) *
        FPS *
        FPS;
      worst[k].push([a, i, f, label(p, game)]);
    }
    for (const [n, foot] of pose[i].feet.entries()) {
      const last = foot.was;
      if (last && !foot.swing && !last.swing && !p.dive)
        slide.push(Math.hypot(foot.bx - last.x, foot.bz - last.z) * FPS);
      foot.was = { x: foot.bx, z: foot.bz, swing: foot.swing };
      void n;
    }
  });
}
console.log('joint      p50   p95   p99    max   over-limit');
for (const [k, list] of Object.entries(worst)) {
  const a = list.map((x) => x[0]).sort((x, y) => x - y);
  const at = (q) => a[Math.floor(a.length * q)].toFixed(0).padStart(5);
  const over = list.filter((x) => x[0] > LIMIT[k]);
  console.log(
    k.padEnd(8),
    at(0.5),
    at(0.95),
    at(0.99),
    a.at(-1).toFixed(0).padStart(6),
    String(over.length).padStart(6),
    ((over.length / list.length) * 100).toFixed(2) + '%',
  );
}
slide.sort((a, b) => a - b);
console.log(
  'foot slide while planted: p99',
  slide[Math.floor(slide.length * 0.99)]?.toFixed(3),
  'm/s, max',
  slide.at(-1)?.toFixed(3),
);
if (process.argv.includes('--why'))
  for (const k of (
    process.argv[process.argv.indexOf('--why') + 1] ||
    'pelvis,head,handL,footR,racket'
  ).split(',')) {
    console.log('\n' + k);
    const seen = {};
    for (const x of worst[k]
      .filter((v) => v[0] > LIMIT[k])
      .sort((a, b) => b[0] - a[0])) {
      const tag = x[3]
        .replace(/prep[\d.]+/, '')
        .replace(/swing0\.0\d/, 'swing-start')
        .replace(/swing0?\.?\d+/, 'swing');
      (seen[tag] ||= []).push(x);
    }
    for (const [tag, list] of Object.entries(seen)
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 9))
      console.log(
        '  ',
        tag.padEnd(34),
        'n',
        String(list.length).padStart(4),
        'max',
        list[0][0].toFixed(0),
        'frame',
        list[0][2],
        'p' + list[0][1],
      );
  }
