import assert from 'node:assert/strict';
import test from 'node:test';
import { attributes } from '../src/core/ai.js';
import { seeded } from '../src/core/court.js';
import {
  DIVE_COST,
  FOLLOW,
  FORMATS,
  HUMAN,
  SquashGame,
} from '../src/core/engine.js';
import { RIVALS, rivalAttributes, rivalTempo } from '../src/core/rivals.js';

const STEP = 1 / 120;
const make = (options = {}) =>
  new SquashGame({
    humans: [false, false],
    attrs: [attributes(0.5), attributes(0.5)],
    rng: seeded(options.seed ?? 3),
    tempo: 1,
    slowmo: false,
    ...options,
  });
const run = (game, seconds, each) => {
  const events = [];
  for (let i = 0; i < seconds / STEP && game.phase !== 'over'; i++) {
    each?.(game);
    game.update(STEP);
    if (game.phase === 'interval') game.nextGame();
    events.push(...game.drainEvents());
  }
  return events;
};
/** Put a rally in progress with the ball coming to player 0. */
const rally = (options = {}) => {
  const game = make(options);
  game.phase = 'rally';
  game.turn = 0;
  game.lastHit = 1;
  game.sinceHit = 0.4;
  Object.assign(game.ball, {
    x: 0,
    y: 1,
    z: 3,
    vx: 0,
    vy: 1,
    vz: 5,
    frontHit: true,
    bounces: 0,
  });
  game.drainEvents();
  return game;
};

test('a point goes to the right player and the server changes hands', () => {
  const game = rally({ server: 0 });
  game.rally = 3;
  game.award(1, 'Double bounce');
  assert.deepEqual(game.score, [0, 1]);
  assert.equal(game.server, 1);
  assert.equal(game.players[1].reaction, 'win');
  assert.equal(game.players[0].reaction, 'lose');
  assert.equal(
    game.drainEvents().find((e) => e.type === 'point').kind,
    'winner',
  );
});

test('the server swaps sides only while they keep winning', () => {
  const game = rally({ server: 0 });
  const side = game.serveSide[0];
  game.award(0, 'Tin');
  assert.equal(game.serveSide[0], -side);
  game.phase = 'rally';
  game.award(1, 'Tin');
  assert.equal(game.server, 1);
  assert.equal(game.serveSide[0], -side);
});

test('games need a lead of two', () => {
  const game = rally({ format: FORMATS.short });
  game.score = [6, 6];
  game.award(0, 'Tin');
  assert.equal(game.phase, 'point');
  game.phase = 'rally';
  game.award(0, 'Tin');
  assert.equal(game.phase, 'over');
  assert.deepEqual(game.gameScores, [[8, 6]]);
});

test('a match of three games ends when somebody has won two', () => {
  const game = make({ format: FORMATS.best3short, seed: 11 });
  const events = run(game, 1800);
  assert.equal(game.phase, 'over');
  assert.equal(Math.max(...game.games), 2);
  assert.equal(events.filter((e) => e.type === 'over').length, 1);
  assert.equal(game.gameScores.length, game.games[0] + game.games[1]);
});

test('match point is called for the player who has one', () => {
  const game = make({ format: FORMATS.best3short });
  game.games = [1, 0];
  game.score = [6, 5];
  assert.equal(game.matchPoint(), 0);
  game.score = [6, 6];
  assert.equal(game.matchPoint(), null);
  game.games = [0, 0];
  game.score = [6, 2];
  assert.equal(game.matchPoint(), null);
});

test('the same seed plays the same match', () => {
  const [a, b] = [make({ seed: 9 }), make({ seed: 9 })];
  run(a, 60);
  run(b, 60);
  assert.deepEqual(a.score, b.score);
  assert.equal(a.ball.x, b.ball.x);
  assert.equal(a.players[1].z, b.players[1].z);
});

test('every rival finishes a match, on court and with sane numbers', () => {
  for (const rival of RIVALS) {
    const game = make({
      attrs: [attributes(rival.skill), rivalAttributes(rival)],
      tempo: rivalTempo(rival),
      format: FORMATS.sprint,
      seed: rival.id.length + 5,
    });
    run(game, 1500, (g) => {
      for (const p of g.players) {
        assert.ok(
          Math.abs(p.x) <= 3.2 && p.z >= 0.3 && p.z <= 9.75,
          `${rival.id} left the court`,
        );
        assert.ok(
          Number.isFinite(p.vx + p.vz + p.facing + p.stamina),
          rival.id,
        );
      }
      assert.ok(Number.isFinite(g.ball.x + g.ball.y + g.ball.z), rival.id);
    });
    assert.equal(game.phase, 'over', `${rival.id} never finished`);
  }
});

test('stronger rivals beat weaker ones', () => {
  let wins = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const game = make({
      attrs: [attributes(0.85), attributes(0.25)],
      format: FORMATS.short,
      seed,
    });
    run(game, 1500);
    if (game.lastWinner === 0) wins++;
  }
  assert.ok(wins >= 11, `won only ${wins} of 12`);
});

test('no rival is so gentle that a rally drags', () => {
  for (const rival of RIVALS) {
    const tempo = rivalTempo(rival);
    const game = make({
      attrs: [attributes(0.4), rivalAttributes(rival)],
      format: FORMATS.short,
      tempo,
    });
    // Real seconds, as somebody watching would count them.
    const gaps = [];
    let last = 0;
    for (let t = 0; t < 240 && game.phase !== 'over'; t += STEP) {
      game.update(STEP);
      for (const e of game.drainEvents()) {
        if (e.type !== 'hit') continue;
        if (!e.serve) gaps.push(t - last);
        last = t;
      }
    }
    const typical = gaps.sort((a, b) => a - b)[gaps.length >> 1];
    assert.ok(
      typical < 2,
      `${rival.id}: ${typical.toFixed(2)} s between shots`,
    );
    assert.ok(typical > 0.7, `${rival.id}: ${typical.toFixed(2)} s is a blur`);
  }
});

test('a swipe out of turn is refused and one in turn is played', () => {
  const game = rally({
    humans: [true, false],
    attrs: [HUMAN, attributes(0.4)],
  });
  assert.equal(game.intend(1, { type: 'drive', x: 1 }), false);
  assert.equal(game.intend(0, { type: 'drive', x: 1, power: 0.6 }), true);
  const hit = run(game, 3).find((e) => e.type === 'hit');
  assert.equal(hit.id, 0);
  assert.equal(hit.shot, 'drive');
  assert.ok(game.players[0].swing <= FOLLOW);
});

test('timing decides quality: on the ring is perfect, far too soon is early', () => {
  const play = (wait) => {
    const game = rally({
      humans: [true, false],
      attrs: [HUMAN, attributes(0.4)],
    });
    let hit;
    for (let i = 0; i < 400 && !hit; i++) {
      const f = game.forecast(0);
      if (f && f.t < wait && !game.players[0].queue && !game.players[0].strike)
        game.intend(0, { type: 'drive', x: 1, power: 0.6 });
      game.update(STEP);
      hit = game.drainEvents().find((e) => e.type === 'hit');
    }
    return hit;
  };
  assert.equal(play(0.16).grade, 'perfect');
  assert.equal(play(0.9).grade, 'early');
  assert.ok(play(0.16).quality > play(0.9).quality);
});

test('perfect shots in a row fill focus faster than the same number apart', () => {
  const gain = (pattern) => {
    const game = rally({ humans: [true, false] });
    game.players[1].x = 3;
    for (const grade of pattern) {
      game.turn = 0;
      game.phase = 'rally';
      game.strikeBall(0, 'drive', { x: 1, power: 0.5 }, 1, grade);
    }
    return game.players[0].focus;
  };
  const together = gain(['perfect', 'perfect', 'perfect']);
  const apart = gain(['perfect', 'good', 'perfect', 'good', 'perfect']);
  assert.ok(together > apart * 1.5, `${together} against ${apart}`);
});

test('a dive must be earned, costs one dot, and can be switched off', () => {
  // The same hard drop to the front left, chased from further and further away.
  const chase = (focus, options = {}) => {
    const dives = [];
    for (let away = 0; away < 24; away++) {
      const game = rally({
        humans: [true, false],
        attrs: [HUMAN, attributes(0.4)],
        ...options,
      });
      const p = game.players[0];
      p.focus = focus;
      Object.assign(p, { x: 0.4 + away * 0.06, z: 3 + away * 0.16 });
      Object.assign(game.ball, {
        x: -1.4,
        y: 0.9,
        z: 1.1,
        vx: -1.2,
        vy: 1.6,
        vz: 2.2,
        bounces: 0,
      });
      game.intend(0, { type: 'lob', x: -1, power: 0.5 });
      const dive = run(game, 1.6).find((e) => e.type === 'dive');
      if (dive) dives.push(game.players[0].focus);
    }
    return dives;
  };
  assert.equal(chase(0).length, 0, 'dived without earning it');
  const paid = chase(1);
  assert.ok(paid.length > 0, 'never dived');
  // A dive that comes off can win a little back, never the whole price.
  for (const left of paid)
    assert.ok(left < 1 - DIVE_COST + 0.25, `kept ${left}`);
  assert.equal(chase(1, { dives: false }).length, 0, 'dived with dives off');
});

test('the referee only steps in when a block costs the ball', () => {
  const blocked = (kind) => {
    const game = rally({ lets: 'auto' });
    game.players[0].obstructed = kind;
    game.rally = 4;
    game.award(1, 'Double bounce');
    return { game, events: game.drainEvents() };
  };
  const let_ = blocked('let');
  assert.deepEqual(let_.game.score, [0, 0]);
  assert.equal(let_.events.find((e) => e.type === 'decision').call, 'let');
  assert.ok(let_.events.some((e) => e.type === 'let'));
  const stroke = blocked('stroke');
  assert.deepEqual(stroke.game.score, [1, 0]);
  const clear = blocked(null);
  assert.deepEqual(clear.game.score, [0, 1]);
  // An error is still an error, whoever was in the way.
  const tin = rally({ lets: 'auto' });
  tin.players[1].obstructed = 'let';
  tin.turn = 0;
  tin.award(0, 'Tin');
  assert.deepEqual(tin.score, [1, 0]);
});

test('after a let the same player serves again from the same side', () => {
  const game = make({ server: 1 });
  run(game, 4);
  const before = {
    server: game.server,
    side: [...game.serveSide],
    score: [...game.score],
  };
  game.phase = 'rally';
  game.replayPoint();
  assert.deepEqual(game.score, before.score);
  while (game.phase !== 'ready') game.update(STEP);
  assert.equal(game.server, before.server);
  assert.deepEqual(game.serveSide, before.side);
});

test('players can ask for a let themselves when they prefer to', () => {
  const game = rally({ lets: 'ask', humans: [true, false] });
  game.players[0].plan = {
    x: 1,
    z: 6,
    bx: 1.6,
    bz: 5.8,
    by: 0.6,
    at: game.elapsed + 0.1,
    reachable: true,
  };
  Object.assign(game.players[0], { x: 1, z: 6.2 });
  Object.assign(game.players[1], { x: 1.7, z: 5.6 });
  assert.equal(game.appeal(0), 'play', 'nothing had happened yet');
  game.players[0].appealUntil = game.elapsed + 1;
  assert.equal(game.appeal(0), 'stroke');
  assert.deepEqual(game.score, [1, 0]);
  const off = rally({ lets: 'off' });
  assert.equal(off.appeal(0), null);
});

test('tired legs are slower', () => {
  const game = make();
  const p = game.players[0];
  const fresh = game.speedOf(p);
  p.stamina = 0;
  assert.ok(game.speedOf(p) < fresh * 0.75);
});

test('drill balls arrive where they were aimed and stop once judged', () => {
  const game = make({
    mode: 'drill',
    humans: [true, false],
    attrs: [HUMAN, {}],
    lets: 'off',
  });
  game.feed({ x: 1.8, z: 5.2, height: 2, time: 1, from: 0 });
  const bounce = run(game, 1.4).find(
    (e) => e.type === 'bounce' && e.surface === 'floor',
  );
  assert.ok(Math.abs(bounce.x - 1.8) < 0.15 && Math.abs(bounce.z - 5.2) < 0.2);
  game.endBall();
  assert.equal(game.phase, 'idle');
  run(game, 1);
  assert.deepEqual(game.score, [0, 0]);
});

test('alone against the wall, every return counts and one miss ends it', () => {
  const game = make({
    mode: 'solo',
    humans: [true, false],
    attrs: [HUMAN, {}],
    lets: 'off',
  });
  const events = run(game, 30, (g) => {
    if (g.phase === 'ready' && g.clock > 0.4)
      g.intend(0, { type: 'serve', power: 0.5 });
    const f = g.forecast(0);
    if (g.returns < 5 && f && f.t < 0.16 && g.ball.frontHit)
      g.intend(0, { type: 'drive', power: 0.6 });
  });
  assert.ok(events.some((e) => e.type === 'point' && e.solo));
  assert.ok(game.best >= 5);
});
