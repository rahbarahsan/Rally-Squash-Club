import assert from 'node:assert/strict';
import test from 'node:test';
import { Governor, ladder } from '../src/view/governor.js';

/** A pretend phone: pixels cost time, and there is a fixed cost besides. */
function phone({ pixel, fixed = 3, cap = 60, start = 'medium', at = 0 }) {
  const g = new Governor({ start, at, dpr: 3 });
  const work = () => fixed + pixel * g.load(g.step);
  /** Screens show a frame on the first tick after it is ready. */
  const gap = () => {
    const tick = 1000 / cap;
    return Math.max(1, Math.ceil(work() / tick - 0.05)) * tick;
  };
  const run = (seconds) => {
    let changes = 0;
    for (let t = 0; t < seconds * 1000; t += gap())
      if (g.probing ? g.cost(work()) : g.frame(gap())) changes++;
    return changes;
  };
  return { g, work, gap, run };
}

test('the steps only ever get lighter', () => {
  const g = new Governor({ start: 'high', dpr: 3 });
  const loads = g.steps.map((s) => g.load(s));
  for (let i = 1; i < loads.length; i++)
    assert.ok(loads[i] < loads[i - 1], `step ${i} is heavier than the last`);
  assert.deepEqual(
    [...new Set(ladder('medium', false).map((s) => s.quality))],
    ['medium'],
    'a quality somebody chose is kept',
  );
});

test('a fast phone keeps the best picture', () => {
  const p = phone({ pixel: 3 });
  assert.equal(p.run(60), 0);
  assert.equal(p.g.at, 0);
});

test('a slow phone reaches full speed within three seconds', () => {
  for (const pixel of [8, 12, 20]) {
    const p = phone({ pixel });
    assert.ok(p.gap() > 20, 'it starts out slow');
    p.run(3);
    assert.ok(p.gap() < 17, `still slow at a pixel cost of ${pixel}`);
  }
});

test('it does not keep changing its mind', () => {
  for (const pixel of [4, 7, 8, 12, 20]) {
    const p = phone({ pixel });
    // It lands on something safe, then feels its way back up once.
    p.run(90);
    assert.ok(p.run(300) <= 1, `restless at a pixel cost of ${pixel}`);
    assert.ok(p.gap() < 17);
  }
});

test('a battery saver that halves the frames does not cost the picture', () => {
  const p = phone({ pixel: 3, cap: 30 });
  assert.equal(p.run(60), 0);
  assert.equal(p.g.at, 0);
});

test('the next visit starts where the last one settled, or one better', () => {
  const first = phone({ pixel: 12 });
  first.run(20);
  const second = phone({ pixel: 12, at: first.g.at });
  assert.ok(second.gap() < 17, 'it starts at full speed');
  second.run(120);
  assert.ok(Math.abs(second.g.at - first.g.at) <= 1);
  assert.ok(second.gap() < 17);
});

test('one long hitch means nothing', () => {
  const p = phone({ pixel: 3 });
  for (let i = 0; i < 200; i++) p.g.frame(i % 50 ? 16.7 : 900);
  assert.equal(p.g.at, 0);
  assert.equal(p.g.probing, false);
});
