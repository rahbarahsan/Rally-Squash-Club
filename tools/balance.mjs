// Headless balance report: node tools/balance.mjs [matches]
import { SquashGame, FORMATS } from '../src/core/engine.js';
import { attributes, chooseShot } from '../src/core/ai.js';
import { seeded } from '../src/core/court.js';

/** A stand-in person: swipes with some timing error and simple tactics. */
export function botInput(game, id, bot, rng) {
  const p = game.players[id];
  if (game.phase === 'ready' && game.server === id && game.clock > 0.6)
    game.intend(id, { type: 'serve', power: 0.6 });
  if (game.phase !== 'rally' || game.turn !== id || p.queue || p.strike) return;
  const f = game.forecast(id);
  if (!f || !game.ball.frontHit) return;
  if (!f.reachable && game.sinceHit > 0.4 && rng() < 0.03 * bot.wits) {
    game.intend(id, { type: 'lob', x: f.x < 0 ? 1 : -1, power: 0.5 });
    return;
  }
  p.botWait ??= bot.early * (0.4 + rng() * 1.2);
  if (f.t > 0.1 + p.botWait) return;
  p.botWait = undefined;
  const other = game.players[1 - id];
  const side = f.x < 0 ? -1 : 1;
  let shot = { type: 'drive', x: side, power: 0.7 };
  if (bot.sharp) {
    p.attrs.wits = bot.sharp;
    shot = chooseShot(game, p, { x: f.x, y: f.y, z: f.z });
  } else if (rng() < bot.wits) {
    if (f.z < 6 && (other.z > 5.9 || game.rally > 12) && f.y > 0.3)
      shot = { type: rng() < 0.5 ? 'drop' : 'kill', x: side, power: 0.5 };
    else if (Math.sign(other.x) === side && Math.abs(other.x) > 0.6)
      shot = { type: 'cross', x: -side, power: 0.7 };
    else if (f.z > 8.3 && rng() < 0.5)
      shot = { type: 'lob', x: -side, power: 0.6 };
  } else if (rng() < 0.4) shot = { type: 'cross', x: -side, power: 0.6 };
  game.intend(id, shot);
}
export function playMatch({
  a,
  b,
  bot,
  format = FORMATS.single,
  seed = 1,
  tempo = 1,
}) {
  const rng = seeded(seed);
  const game = new SquashGame({
    humans: [!!bot, false],
    attrs: [a || {}, b],
    format,
    tempo,
    rng,
  });
  const out = {
    points: 0,
    rallies: [],
    reasons: {},
    kinds: {},
    shots: {},
    time: 0,
    gaps: [],
  };
  let lastHit = 0;
  for (let i = 0; i < 120 * 3000 && game.phase !== 'over'; i++) {
    if (bot) botInput(game, 0, bot, rng);
    game.update(1 / 120);
    if (game.phase === 'interval') game.nextGame();
    out.time += 1 / 120;
    for (const e of game.drainEvents()) {
      if (e.type === 'hit') {
        out.shots[e.shot] = (out.shots[e.shot] || 0) + 1;
        if (!e.serve) out.gaps.push(game.elapsed - lastHit);
        lastHit = game.elapsed;
      }
      if (['point', 'over', 'game'].includes(e.type)) {
        out.points++;
        out.rallies.push(e.rally);
        out.reasons[e.reason] = (out.reasons[e.reason] || 0) + 1;
        const k = `${e.winner}:${e.kind}`;
        out.kinds[k] = (out.kinds[k] || 0) + 1;
      }
      if (['miss', 'dive', 'let', 'lost', 'interference'].includes(e.type))
        out.kinds[e.type] = (out.kinds[e.type] || 0) + 1;
      if (e.type === 'decision')
        out.kinds['call:' + e.call] = (out.kinds['call:' + e.call] || 0) + 1;
    }
  }
  out.game = game;
  return out;
}
const mean = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const add = (into, from) => {
  for (const [k, v] of Object.entries(from)) into[k] = (into[k] || 0) + v;
};
export function series(opts, n = 10) {
  const sum = {
    wins: 0,
    rallies: [],
    reasons: {},
    kinds: {},
    shots: {},
    gaps: [],
    time: 0,
    pts: [0, 0],
    stuck: 0,
  };
  for (let i = 0; i < n; i++) {
    const r = playMatch({ ...opts, seed: 100 + i * 17 });
    if (r.game.phase !== 'over') sum.stuck++;
    if (r.game.lastWinner === 0) sum.wins++;
    sum.rallies.push(...r.rallies);
    sum.gaps.push(...r.gaps);
    add(sum.reasons, r.reasons);
    add(sum.kinds, r.kinds);
    add(sum.shots, r.shots);
    sum.time += r.time;
    for (const s of r.game.gameScores) {
      sum.pts[0] += s[0];
      sum.pts[1] += s[1];
    }
  }
  const sorted = [...sum.rallies].sort((x, y) => x - y);
  return {
    wins: `${sum.wins}/${n}`,
    pts: sum.pts.join('-'),
    rally: `avg ${mean(sum.rallies).toFixed(1)} med ${sorted[sorted.length >> 1]} max ${sorted.at(-1)}`,
    gap: mean(sum.gaps).toFixed(2),
    mins: (sum.time / n / 60).toFixed(1),
    reasons: sum.reasons,
    kinds: sum.kinds,
    shots: sum.shots,
    ...(sum.stuck ? { stuck: sum.stuck } : {}),
  };
}
if (process.argv[1].endsWith('balance.mjs')) {
  const n = Number(process.argv[2]) || 8;
  const t0 = performance.now();
  console.log('Rival v rival');
  for (const s of [0.1, 0.35, 0.6, 0.85, 1])
    console.log(s, series({ a: attributes(s), b: attributes(s) }, n));
  console.log('Person v rival');
  for (const [name, bot] of [
    ['beginner', { early: 0.5, wits: 0.15 }],
    ['regular', { early: 0.16, wits: 0.5 }],
    ['expert', { early: 0.03, wits: 0.9 }],
    ['tactical', { early: 0.1, sharp: 0.7 }],
  ])
    for (const s of [0.05, 0.25, 0.45, 0.65, 0.85, 1]) {
      const r = series({ bot, b: attributes(s) }, n);
      console.log(
        name.padEnd(9),
        String(s).padEnd(5),
        r.wins.padEnd(6),
        r.pts.padEnd(8),
        r.rally,
        'gap',
        r.gap,
        JSON.stringify(r.kinds),
      );
    }
  console.log(((performance.now() - t0) / 1000).toFixed(1) + 's');
}
