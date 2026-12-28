import assert from 'node:assert/strict';
import test from 'node:test';
import { ACHIEVEMENTS, newlyEarned } from '../src/core/achievements.js';
import {
  DRILLS,
  dailyBalls,
  dayKey,
  medalFor,
  nextStreak,
  ringScore,
  shareText,
  wallText,
  zoneScore,
} from '../src/core/drills.js';
import {
  BODIES,
  KITS,
  RACKETS,
  applyRacket,
  wardrobeLook,
} from '../src/core/gear.js';
import { HUMAN } from '../src/core/engine.js';
import { RIVALS, TIERS, goalsFor } from '../src/core/rivals.js';
import { DEFAULTS, Save, mend } from '../src/app/save.js';

const memory = (start = {}) => {
  const m = new Map(Object.entries(start));
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
    m,
  };
};

test('an old or damaged save is repaired without losing what is good', () => {
  const saved = mend({
    dots: 120,
    settings: { music: 0.2, keys: { drive: 'KeyX' }, camera: 7 },
    ladder: { marjorie: { stars: [true, false, false], won: 1, lost: 0 } },
  });
  assert.equal(saved.dots, 120);
  assert.equal(saved.settings.music, 0.2);
  assert.equal(
    saved.settings.camera,
    DEFAULTS.settings.camera,
    'a wrong type falls back',
  );
  assert.equal(saved.settings.keys.drive, 'KeyX');
  assert.equal(saved.settings.keys.lob, DEFAULTS.settings.keys.lob);
  assert.equal(saved.ladder.marjorie.won, 1);
  assert.doesNotThrow(
    () => new Save(memory({ 'rally-squash-club-4': '{broken' })),
  );
});

test('the ladder opens one rung at a time', () => {
  const save = new Save(memory());
  assert.equal(save.next.id, RIVALS[0].id);
  assert.equal(save.unlocked(RIVALS[0].id), true);
  assert.equal(save.unlocked(RIVALS[1].id), false);
  save.settle(RIVALS[0].id, [true, false, true], true);
  assert.equal(save.unlocked(RIVALS[1].id), true);
  assert.equal(save.totalStars, 2);
  const again = save.settle(RIVALS[0].id, [true, true, false], true);
  assert.deepEqual(
    again.fresh,
    [false, true, false],
    'only the new star is new',
  );
  assert.equal(save.stars(RIVALS[0].id), 3);
});

test('the shop takes dots once and never goes into debt', () => {
  const save = new Save(memory());
  const kit = KITS.find((k) => k.cost > 0 && !k.unlock);
  assert.equal(save.buy('kit', kit), false);
  save.earn(kit.cost + 5);
  assert.equal(save.buy('kit', kit), true);
  assert.equal(save.data.dots, 5);
  assert.equal(save.buy('kit', kit), false);
  assert.equal(save.status('kit', kit), 'owned');
  const prize = RACKETS.find((r) => r.unlock);
  assert.equal(save.status('racket', prize), 'locked');
  save.settle(prize.unlock.rival, [true, true, true], true);
  assert.equal(save.status('racket', prize), 'owned');
});

test('progress survives being written and read back', () => {
  const store = memory();
  const a = new Save(store);
  a.earn(42);
  a.settle('marjorie', [true, true, false], true);
  a.flush();
  const b = new Save(store);
  assert.equal(b.data.dots, 42);
  assert.equal(b.beaten('marjorie'), true);
  b.reset();
  assert.equal(new Save(store).data.dots, 0);
});

test('everyone gets the same ten balls today and different ones tomorrow', () => {
  assert.deepEqual(dailyBalls('2026-12-27'), dailyBalls('2026-12-27'));
  assert.notDeepEqual(dailyBalls('2026-12-27'), dailyBalls('2026-12-28'));
  for (const day of ['2027-01-01', '2028-07-14']) {
    const balls = dailyBalls(day);
    assert.equal(balls.length, 10);
    for (const { target, feed } of balls) {
      assert.ok(Math.abs(target.x) < 3.2 && target.z > 0 && target.z < 9.75);
      assert.ok(feed.time > 0.7 && feed.time < 1.4);
    }
  }
});

test('streaks count days in a row and forgive nothing', () => {
  assert.equal(nextStreak({ day: '2026-12-31', streak: 4 }, '2027-01-01'), 5);
  assert.equal(nextStreak({ day: '2026-12-29', streak: 4 }, '2026-12-31'), 1);
  assert.equal(nextStreak({ day: null, streak: 0 }, '2026-12-31'), 1);
  assert.equal(dayKey(new Date(2026, 0, 5)), '2026-01-05');
});

test('the shared result says enough and gives nothing away', () => {
  const text = shareText('2026-12-27', [3, 2, 1, 0, 3, 3, 2, 0, 1, 3], 3);
  assert.match(text, /18\/30, 3 days running/);
  assert.equal([...text.split('\n').at(-1)].length, 10);
  assert.doesNotMatch(text, /https?:/);
  assert.match(
    shareText('2026-12-27', [3, 3], 1, 'https://example.com/play'),
    /example\.com\/play$/,
  );
  assert.match(
    wallText(34, 'https://example.com/play'),
    /34 hits[^]*example\.com\/play$/,
  );
});

test('marks and medals add up', () => {
  assert.equal(ringScore({ x: 1, z: 1 }, { x: 1.2, z: 1.1 }), 3);
  assert.equal(ringScore({ x: 1, z: 1 }, { x: 3, z: 8 }), 0);
  const length = DRILLS.find((d) => d.id === 'length');
  assert.equal(zoneScore({ x: 2.6, z: 8.3 }, length.zones), 3);
  assert.equal(zoneScore({ x: 0, z: 3 }, length.zones), 0);
  for (const d of DRILLS) {
    assert.equal(medalFor(d, 0), 0);
    assert.equal(medalFor(d, d.medals[2]), 3);
    if (d.balls)
      assert.ok(d.medals[2] <= d.balls * 3, `${d.id} gold is impossible`);
  }
});

test('the roster is complete: seven clubs of three, each with three fair goals', () => {
  assert.equal(RIVALS.length, 21);
  assert.equal(new Set(RIVALS.map((r) => r.id)).size, 21);
  for (const t of TIERS)
    assert.equal(RIVALS.filter((r) => r.venue === t.venue).length, 3);
  for (let i = 1; i < RIVALS.length; i++)
    assert.ok(RIVALS[i].skill > RIVALS[i - 1].skill);
  for (const r of RIVALS) assert.equal(goalsFor(r).length, 3);
});

test('rackets trade strengths and looks name a real body', () => {
  assert.ok(applyRacket(HUMAN, 'hammer').power > HUMAN.power);
  assert.ok(applyRacket(HUMAN, 'hammer').touch < HUMAN.touch);
  assert.ok(applyRacket(HUMAN, 'feather').speed > HUMAN.speed);
  assert.equal(applyRacket(HUMAN, 'loaner').power, HUMAN.power);
  for (const b of BODIES)
    assert.equal(wardrobeLook({ person: b.id }).person, b.id);
});

test('achievements are earned once', () => {
  const state = {
    stats: { won: 1, nicks: 0 },
    daily: { streak: 0, best: 0 },
    totalStars: 1,
    beaten: () => false,
    goldDrills: false,
  };
  const result = {
    won: true,
    longestWon: 22,
    perfect: 3,
    diveWins: 0,
    saved: 0,
    cleanGame: false,
  };
  const first = newlyEarned(state, {}, result).map((a) => a.id);
  assert.deepEqual(first, ['first_win', 'rally_20']);
  assert.deepEqual(
    newlyEarned(state, { first_win: 1, rally_20: 1 }, result),
    [],
  );
  assert.equal(
    new Set(ACHIEVEMENTS.map((a) => a.id)).size,
    ACHIEVEMENTS.length,
  );
});
