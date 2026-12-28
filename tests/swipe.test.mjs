import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SwipeTracker,
  StickFlick,
  shotFromSwipe,
  swipePower,
} from '../src/core/swipe.js';

/** Draw a straight stroke of `length` units over `ms` milliseconds. */
function stroke(tracker, path, ms) {
  const steps = Math.max(4, Math.round(ms / 8));
  tracker.start(path[0][0], path[0][1], 0);
  let committed = null;
  for (let i = 1; i <= steps; i++) {
    const f = (i / steps) * (path.length - 1);
    const k = Math.min(path.length - 2, Math.floor(f));
    const t = f - k;
    const x = path[k][0] + (path[k + 1][0] - path[k][0]) * t;
    const y = path[k][1] + (path[k + 1][1] - path[k][1]) * t;
    if (tracker.move(x, y, (i / steps) * ms) && !committed)
      committed = tracker.read();
  }
  return tracker.finish();
}
const shot = (gesture, side) => shotFromSwipe({ ...gesture, side });

test('a quick flick up is a drive along the wall the ball is on', () => {
  for (const side of [-1, 1]) {
    const g = stroke(
      new SwipeTracker(),
      [
        [200, 600],
        [204, 420],
      ],
      90,
    );
    const s = shot(g, side);
    assert.equal(s.type, 'drive');
    assert.equal(Math.sign(s.x), side);
    assert.ok(s.power > 0.6);
  }
});
test('angling away from the near wall goes crosscourt, and wider as it leans', () => {
  const slight = shotFromSwipe({ angle: 16, power: 0.7, side: -1 });
  const wide = shotFromSwipe({ angle: 40, power: 0.7, side: -1 });
  assert.equal(slight.type, 'cross');
  assert.equal(wide.type, 'cross');
  assert.ok(wide.x > slight.x && slight.x > 0.5);
  // A little wobble must not turn a straight drive into a crosscourt.
  assert.equal(shotFromSwipe({ angle: 9, power: 0.7, side: -1 }).type, 'drive');
  assert.equal(
    shotFromSwipe({ angle: -20, power: 0.7, side: -1 }).type,
    'drive',
  );
});
test('slow lifts and scoops are lobs', () => {
  const slow = stroke(
    new SwipeTracker(),
    [
      [200, 600],
      [200, 440],
    ],
    520,
  );
  assert.equal(shot(slow, 1).type, 'lob');
  const scoop = stroke(
    new SwipeTracker(),
    [
      [200, 500],
      [200, 560],
      [214, 420],
    ],
    180,
  );
  assert.equal(scoop.scoop, true);
  assert.equal(shot(scoop, 1).type, 'lob');
});
test('pulling down is a drop, chopping down is a kill', () => {
  const soft = stroke(
    new SwipeTracker(),
    [
      [200, 400],
      [202, 500],
    ],
    190,
  );
  assert.equal(shot(soft, 1).type, 'drop');
  const chop = stroke(
    new SwipeTracker(),
    [
      [200, 400],
      [202, 600],
    ],
    75,
  );
  assert.equal(shot(chop, 1).type, 'kill');
  assert.equal(shotFromSwipe({ angle: 140, power: 0.3, side: -1 }).x, 1);
  assert.equal(shotFromSwipe({ angle: 176, power: 0.3, side: -1 }).x, -1);
});
test('sideways into the near wall is a boast, away from it a flat kill', () => {
  assert.equal(shotFromSwipe({ angle: 90, side: 1 }).type, 'boast');
  assert.equal(shotFromSwipe({ angle: -90, side: -1 }).type, 'boast');
  assert.equal(shotFromSwipe({ angle: -90, side: 1 }).type, 'kill');
});
test('from the middle, the swipe alone picks the side', () => {
  const left = shotFromSwipe({ angle: -30, power: 0.7, side: 1, centre: true });
  const right = shotFromSwipe({
    angle: 30,
    power: 0.7,
    side: -1,
    centre: true,
  });
  assert.ok(left.x < -0.9 && right.x > 0.9);
});
test('power follows speed on any screen size', () => {
  const phone = stroke(
    new SwipeTracker({ unit: 130 }),
    [
      [0, 200],
      [0, 40],
    ],
    100,
  );
  const tablet = stroke(
    new SwipeTracker({ unit: 260 }),
    [
      [0, 400],
      [0, 80],
    ],
    100,
  );
  assert.ok(Math.abs(phone.power - tablet.power) < 0.02);
  assert.ok(swipePower(4) < swipePower(8) && swipePower(8) < swipePower(16));
  assert.equal(swipePower(0), 0);
});
test('a tap is not a swipe, and a finished flick commits without lifting', () => {
  const t = new SwipeTracker();
  t.start(100, 100, 0);
  t.move(102, 99, 30);
  assert.equal(t.finish(), null);
  t.start(100, 400, 0);
  let committed = false;
  for (let i = 1; i <= 10; i++) committed ||= t.move(100, 400 - i * 18, i * 8);
  assert.equal(committed, false, 'still moving fast');
  for (let i = 1; i <= 12; i++) committed ||= t.move(100, 219, 80 + i * 8);
  assert.equal(committed, true);
});
test('a thumbstick flick fires once per push and can scoop a lob', () => {
  const s = new StickFlick();
  assert.equal(s.sample(0, 0, 0), null);
  assert.equal(s.sample(0, -0.5, 20), null);
  const g = s.sample(0.05, -0.98, 40);
  assert.ok(g && g.power > 0.8 && Math.abs(g.angle) < 5);
  assert.equal(s.sample(0, -1, 60), null, 'holding does not repeat');
  s.sample(0, 0, 100);
  assert.equal(s.sample(0, 1, 130), null, 'down waits for a scoop');
  s.sample(0, 0.2, 160);
  s.sample(0, 0, 200);
  assert.equal(s.sample(0, 1, 240), null);
  const lob = s.sample(0, -0.9, 300);
  assert.ok(lob?.scoop);
  s.sample(0, 0, 400);
  s.sample(0, 1, 430);
  const drop = s.sample(0, 1, 600);
  assert.ok(drop && !drop.scoop && Math.abs(drop.angle) > 170);
});
