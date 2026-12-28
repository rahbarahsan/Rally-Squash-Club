// The animation is judged on what it does, not how it looks in code: joints must not
// snap, planted feet must not slide, and the strings must meet the ball.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { seeded, wrapAngle } from '../src/core/court.js';
import { SquashGame } from '../src/core/engine.js';
import { RIVALS, rivalAttributes, rivalById } from '../src/core/rivals.js';
import { parseRoster } from '../src/view/assets.js';
import { AthletePose, RACKET, measure } from '../src/view/pose.js';

const file = readFileSync(
  new URL('../public/models/athletes.bin', import.meta.url),
);
const roster = parseRoster(
  file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
);
const joints = (id) => {
  const out = {};
  roster.joints.forEach(
    (n, k) =>
      (out[n] = new THREE.Vector3().fromArray(roster.people[id].joints, k * 3)),
  );
  return out;
};
const FPS = 60;

function film(ids, seconds, seed) {
  const pose = ids.map(
    (id, i) => new AthletePose(measure(joints(id)), { seed: i + 1 }),
  );
  const game = new SquashGame({
    humans: [false, false],
    attrs: ids.map((id) => rivalAttributes(rivalById(id))),
    format: { points: 99, games: 1 },
    rng: seeded(seed),
    tempo: 1,
    slowmo: false,
  });
  const out = {
    pelvis: [],
    head: [],
    hand: [],
    slide: [],
    contact: [],
    twist: [],
    lead: [],
    stepped: [],
  };
  const track = [{}, {}];
  for (let f = 0; f < seconds * FPS; f++) {
    game.update(1 / 120);
    game.update(1 / 120);
    game.drainEvents();
    game.players.forEach((p, i) => {
      const before = pose[i].tau;
      pose[i].update(p, game.ball, 1 / FPS);
      const J = pose[i].joints;
      const world = (q) => {
        const [c, s] = [Math.cos(pose[i].yaw), Math.sin(pose[i].yaw)];
        return [p.x + q.x * c + q.z * s, q.y, p.z - q.x * s + q.z * c];
      };
      for (const [k, q] of [
        ['pelvis', J.pelvis],
        ['head', J.head],
        ['hand', J.hands[0]],
      ]) {
        const w = world(q);
        assert.ok(w.every(Number.isFinite), `${k} is not a number`);
        const t = (track[i][k] ||= []);
        t.push(w);
        if (t.length > 3) t.shift();
        if (t.length === 3)
          out[k].push(
            Math.hypot(...w.map((_, d) => t[2][d] - 2 * t[1][d] + t[0][d])) *
              FPS *
              FPS,
          );
      }
      for (const foot of pose[i].feet) {
        if (foot.was && !foot.swing && !foot.was.swing && !p.dive) {
          out.slide.push(
            Math.hypot(foot.bx - foot.was.x, foot.bz - foot.was.z),
          );
          out.twist.push(Math.abs(wrapAngle(foot.yaw - pose[i].hipYaw)));
        }
        foot.was = { x: foot.bx, z: foot.bz, swing: foot.swing };
      }
      const speed = Math.hypot(p.vx, p.vz);
      if (speed > 2.5 && !p.dive) {
        // How far the leading foot is in front of the body, along the run.
        const ahead = pose[i].feet.map(
          (q) => ((q.bx - p.x) * p.vx + (q.bz - p.z) * p.vz) / speed,
        );
        out.lead.push(Math.max(...ahead));
      }
      if (
        before < 0 &&
        pose[i].tau >= 0 &&
        pose[i].tau < 0.02 &&
        p.swing > 0 &&
        !p.dive
      ) {
        const near = pose[i].feet.map((q) =>
          Math.hypot(q.bx - p.contact.x, q.bz - p.contact.z),
        );
        const body = Math.hypot(p.x - p.contact.x, p.z - p.contact.z);
        out.stepped.push(Math.min(...near) < body - 0.18);
        const w = world(J.racket.clone().addScaledVector(J.racketAxis, RACKET));
        out.contact.push(
          Math.hypot(
            w[0] - p.contact.x,
            w[1] - p.contact.y,
            w[2] - p.contact.z,
          ),
        );
      }
    });
  }
  return out;
}
const at = (list, q) =>
  [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * q)];

test('bodies move with weight: no joint snaps from one frame to the next', () => {
  const f = film(['idris', 'astrid'], 60, 7);
  assert.ok(at(f.pelvis, 0.99) < 75, `hips ${at(f.pelvis, 0.99)} m/s²`);
  assert.ok(at(f.head, 0.99) < 110, `head ${at(f.head, 0.99)} m/s²`);
  assert.ok(at(f.hand, 0.99) < 200, `free hand ${at(f.hand, 0.99)} m/s²`);
});

test('a planted foot stays exactly where it was put', () => {
  const f = film(['viktor', 'mei'], 30, 5);
  assert.ok(
    Math.max(...f.slide) < 0.004,
    `slid ${Math.max(...f.slide)} m in a frame`,
  );
});

test('legs carry the body: a foot lands in front of every stride', () => {
  const f = film(['idris', 'astrid'], 60, 11);
  const trailing = f.lead.filter((a) => a < -0.12).length / f.lead.length;
  assert.ok(trailing < 0.06, `both feet trailed for ${trailing} of the run`);
  // Hips turn a long way between a forehand and a backhand. The feet must go with them.
  assert.ok(at(f.twist, 0.99) < 1.35, `foot twisted ${at(f.twist, 0.99)} rad`);
  const stepped = f.stepped.filter(Boolean).length / f.stepped.length;
  assert.ok(stepped > 0.85, `stepped in to only ${stepped} of shots`);
});

test('the strings meet the ball, for the tallest rival and the smallest', () => {
  const byHeight = [...RIVALS].sort(
    (a, b) => roster.people[a.id].height - roster.people[b.id].height,
  );
  const f = film([byHeight[0].id, byHeight.at(-1).id], 60, 21);
  assert.ok(f.contact.length > 20);
  assert.ok(at(f.contact, 0.5) < 0.1, `usually ${at(f.contact, 0.5)} m out`);
  assert.ok(
    at(f.contact, 0.95) < 0.3,
    `sometimes ${at(f.contact, 0.95)} m out`,
  );
});

test('every rival and every body offered to the player has a model', () => {
  for (const r of RIVALS) assert.ok(roster.names.includes(r.id), r.id);
  for (let i = 1; i <= 8; i++) assert.ok(roster.names.includes(`you-${i}`));
  assert.ok(file.length < 5e6, 'the download has grown past 5 MB');
});
