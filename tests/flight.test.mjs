import assert from 'node:assert/strict';
import test from 'node:test';
import { COURT } from '../src/core/court.js';
import {
  R,
  SHOTS,
  flightStep,
  planShot,
  traceFlight,
} from '../src/core/flight.js';

test('every shot from every part of the court is legal and lands near its target', () => {
  let checked = 0;
  let astray = 0;
  for (const type of ['drive', 'cross', 'lob', 'drop', 'kill', 'boast'])
    for (const power of [0, 0.5, 1])
      for (const x of [-2.8, -1.4, 0.2, 1.6, 2.9])
        for (const y of [0.15, 0.7, 1.6])
          for (const z of [1.2, 3, 5.4, 7.4, 9]) {
            const plan = planShot(
              { x, y, z, vx: 0, vy: 0, vz: 0, frontHit: true, bounces: 1 },
              { type, power },
            );
            checked++;
            if (plan.fault || !plan.landing) {
              astray++;
              continue;
            }
            assert.ok(plan.time < 2.6, `${type} hangs for ${plan.time}s`);
            assert.ok(
              plan.front.y > COURT.tin && plan.front.y < COURT.frontOut,
              `${type} meets the wall at ${plan.front.y}`,
            );
            const miss = Math.hypot(
              plan.landing.x - plan.target.x,
              plan.landing.z - plan.target.z,
            );
            if (miss > 0.9) astray++;
          }
  assert.ok(astray / checked < 0.03, `${astray} of ${checked} went astray`);
});

test('shots do what their names say', () => {
  const from = {
    x: 2,
    y: 0.8,
    z: 5.5,
    vx: 0,
    vy: 0,
    vz: 0,
    frontHit: true,
    bounces: 1,
  };
  const land = (type, power = 0.6) => planShot(from, { type, power }).landing;
  assert.ok(land('drive').x > 2 && land('drive').z > 6.5);
  assert.ok(land('cross').x < -2);
  assert.ok(land('drop').z < 2.6);
  assert.ok(land('boast').x < 0 && land('boast').z < 4);
  const peak = (type) =>
    Math.max(...planShot(from, { type, power: 0.6 }).points.map((p) => p.y));
  assert.ok(peak('lob') > peak('drive') + 1);
  assert.ok(Object.keys(SHOTS).length >= 7);
});

test('the tin, the out line and a second bounce all end the rally', () => {
  const fly = (b) => {
    const ball = {
      x: 0,
      y: 1,
      z: 3,
      vx: 0,
      vy: 0,
      vz: 0,
      frontHit: false,
      bounces: 0,
      ...b,
    };
    for (let i = 0; i < 900; i++) {
      const { fault } = flightStep(ball, 1 / 180);
      if (fault) return fault;
    }
    return null;
  };
  assert.equal(fly({ y: 0.5, vz: -20, vy: 0.4 }), 'Tin');
  assert.equal(fly({ y: 3, vz: -10, vy: 9 }), 'Out');
  assert.equal(fly({ y: 0.6, vz: -2 }), 'Not up');
  assert.equal(fly({ frontHit: true, vz: 2 }), 'Double bounce');
});

test('the ball never sinks through a surface', () => {
  const { points } = traceFlight({
    x: 2.9,
    y: 1.4,
    z: 8,
    vx: 4,
    vy: 3,
    vz: -24,
    frontHit: false,
    bounces: 0,
  });
  for (const p of points) {
    assert.ok(p.y >= R - 0.02 && p.z >= R - 0.02 && p.z <= COURT.length);
    assert.ok(Math.abs(p.x) <= COURT.halfWidth);
  }
});
