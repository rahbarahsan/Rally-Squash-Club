// A match from walk-on to handshake: calls, captions, lets, replays and the result.
import { SquashGame } from '../core/engine.js';
import { goalsFor } from '../core/rivals.js';
import { VENUES } from '../view/venues.js';
import { ICONS, h, svg } from './dom.js';
import { phone } from './platform.js';
import { Play } from './play.js';

/** First line when a ball looks lost; the second lands on it if it comes back. */
export const DRAMA = [
  ['Good night!', 'Still up.'],
  ['That’s dead.', 'It breathes!'],
  ['Pack it up.', 'Unpack it.'],
  ['Too good.', 'Not today.'],
  ['Gone.', 'Got it!'],
  ['Goodbye!', '…Hello again.'],
  ['Done and dusted.', 'Dusted, maybe.'],
  ['No chance.', 'Some chance.'],
];
const SHOT_NAMES = {
  drive: 'drive',
  cross: 'crosscourt',
  lob: 'lob',
  drop: 'drop',
  kill: 'kill',
  boast: 'boast',
  serve: 'serve',
};

/** How much faster things go when somebody taps between points. */
const BRISK = 2.6;

export class MatchSession extends Play {
  /**
   * `setup`: { kind, venue, rival, names, looks, attrs, humans, footwork, format,
   * tempo, seats, onEnd }.
   */
  constructor(app, setup) {
    super(app);
    this.setup = setup;
    const s = this.settings;
    this.names = setup.names;
    this.versus = setup.humans[1];
    this.game = new SquashGame({
      format: setup.format,
      humans: setup.humans,
      attrs: setup.attrs,
      footwork: setup.footwork || [s.footwork, s.footwork],
      safety: s.safety,
      slowmo: s.slowmo && !this.reduced,
      lets: s.lets,
      dives: s.dives,
      tempo: setup.tempo * s.tempo,
      physics: VENUES[setup.venue].physics,
      server: Math.random() < 0.5 ? 0 : 1,
    });
    for (const p of this.game.players) p.calm = true;
    this.goals = setup.kind === 'ladder' ? goalsFor(setup.rival) : [];
    this.r = {
      won: false,
      points: [0, 0],
      winnersBy: {},
      longest: 0,
      longestWon: 0,
      diveWins: 0,
      saved: 0,
      cleanGame: false,
      margin: 0,
      gamesLost: 0,
      seconds: 0,
    };
    this.line = 0;
    this.pair = null;
    this.hints = app.save.data.stats.matches < 3;
    controlsFor(app, setup);
  }

  // --------------------------------------------------------------------- walk-on
  start(quick) {
    const { app, setup, stage } = this;
    stage.setVenue(setup.venue);
    stage.setLooks(setup.looks);
    stage.setBall(
      this.settings.ball === 'auto' ? null : this.settings.ball,
      setup.trail,
    );
    this.sound.setRoom(setup.venue);
    this.sound.setMurmur(VENUES[setup.venue].crowd);
    this.sound.quiet();
    this.frameCourt();
    this.controls.setMode('menu');
    const go = () => this.begin();
    if (quick) {
      go();
      return;
    }
    const big = VENUES[setup.venue];
    this.card = h(
      'div.walkon',
      {},
      h('div.place', {}, h('b', {}, big.name), h('span', {}, this.stakes())),
      h(
        'div.pairing',
        {},
        h('div', {}, h('b.you', {}, this.names[0])),
        h(
          'div',
          {},
          h('b.them', {}, this.names[1]),
          setup.rival && !this.versus ? h('q', {}, setup.rival.line) : null,
        ),
      ),
      h(
        'small.skip',
        {},
        app.device === 'touch' ? 'Tap to skip' : 'Press to skip',
      ),
      // Few people think to try it, and the court is far bigger that way round.
      this.hints && phone() && innerHeight > innerWidth
        ? h(
            'p.turn',
            {},
            svg(ICONS.turn, 26),
            'Turn your phone for a wider court',
          )
        : null,
    );
    app.layer.append(this.card);
    this.card.addEventListener('pointerdown', () => this.hurry());
    const seen = app.seenVenues.has(setup.venue);
    app.seenVenues.add(setup.venue);
    // Nobody is playing yet, so this is the time to find out what the device can draw.
    this.later(0.4, () => app.governor.probe());
    if (seen || this.reduced) this.duel();
    else {
      stage.rig.set('intro', { cut: true });
      this.sound.applause(0.35 + big.crowd * 0.5, 0.2);
      this.scene = this.later(3, () => this.duel());
    }
    this.next = go;
  }
  stakes() {
    const { setup } = this;
    const f = setup.format;
    const length =
      f.games > 1
        ? `Best of ${f.games} games to ${f.points}`
        : `First to ${f.points}`;
    return `${length}, win by two`;
  }
  duel() {
    this.card?.classList.add('names');
    // Line them up for the picture; the first serve puts them back in place.
    const apart = innerHeight > innerWidth ? 0.56 : 0.72;
    this.game.players.forEach((p, i) =>
      Object.assign(p, {
        x: i ? apart : -apart,
        z: 5.4,
        vx: 0,
        vz: 0,
        facing: Math.PI + (i ? -0.22 : 0.22),
        calm: true,
      }),
    );
    Object.assign(this.game.ball, { x: 0, y: 1.5, z: 12 });
    for (const a of this.stage.people) a.pose.feet = null;
    this.game.noBall = true;
    this.stage.rig.set('duel', { cut: true });
    this.stage.excite(0.7);
    this.sound.applause(0.5, 0.6);
    this.scene = this.later(2.6, () => this.begin());
  }
  hurry() {
    if (!this.scene || this.running) return;
    this.timers = [];
    if (this.card?.classList.contains('names')) this.begin();
    else this.duel();
  }
  begin() {
    if (this.running || this.closed) return;
    this.scene = null;
    this.card?.remove();
    this.card = null;
    this.running = true;
    this.game.noBall = false;
    this.game.players.forEach((p) => Object.assign(p, { x: 40, facing: 0 }));
    this.game.prepareServe();
    for (const a of this.stage.people) a.pose.feet = null;
    const need = Math.ceil(this.setup.format.games / 2);
    this.hud.open({
      names: this.names,
      seats: this.versus ? 2 : 1,
      device: this.app.device,
      labels: this.app.labels,
    });
    this.hud.score(this.game.score, this.game.games, this.game.server, need);
    this.controls.setMode('play');
    this.stage.rig.set('play', { cut: true });
    this.game.drainEvents();
    this.readyPoint({ server: this.game.server, matchPoint: null });
  }

  // ---------------------------------------------------------------------- events
  used(seat, swipe) {
    this.lastSwipe = swipe;
    if (this.game.phase === 'ready') this.hud.showHint(null);
  }
  readyPoint(e) {
    const g = this.game;
    const need = Math.ceil(g.format.games / 2);
    this.hud.score(g.score, g.games, g.server, need);
    this.stage.rig.set('play');
    this.hud.hush();
    this.hud.tally(null);
    this.hud.offerLet(0, false);
    this.pair = null;
    const names = this.names;
    const point = e.matchPoint;
    this.hud.note(
      point === null || point === undefined
        ? this.gamePoint()
        : `Match point, ${names[point]}`,
    );
    if (point !== null && point !== undefined) {
      this.sound.gasp(0.35);
      this.stage.excite(0.4);
      if (!this.versus && point === 1) this.facing = true;
    }
    const server = g.players[g.server];
    if (server.human) {
      this.controls.arm(g.server);
      if (this.hints || g.score[0] + g.score[1] === 0)
        this.hud.showHint(
          `${this.versus ? `${names[g.server]} to serve` : 'Your serve'}. ${this.app.howTo('drive', g.server)}`,
          'up',
        );
    } else this.hud.showHint(null);
  }
  gamePoint() {
    const { score, format, games } = this.game;
    if (format.games < 2) return '';
    for (const i of [0, 1])
      if (
        score[i] >= format.points - 1 &&
        score[i] > score[1 - i] &&
        games[i] < Math.ceil(format.games / 2) - 1
      )
        return `Game point, ${this.names[i]}`;
    return '';
  }
  handle(e) {
    super.handle(e);
    const g = this.game;
    const me = !this.versus;
    switch (e.type) {
      case 'ready':
        this.readyPoint(e);
        break;
      case 'hit': {
        if (e.serve) this.hud.showHint(null);
        this.hud.offerLet(0, false);
        if (g.rally === 1)
          this.sound.setMurmur(VENUES[this.setup.venue].crowd * 0.4);
        if (g.rally >= 10) {
          this.hud.tally(`${g.rally} shots`);
          if (g.rally % 8 === 2) {
            this.sound.gasp(0.3);
            this.stage.excite(0.35);
          }
        }
        if (e.dive) {
          this.dived = true;
          this.sound.applause(0.45, 0.9);
          this.stage.excite(0.8);
          if (this.pair) this.hud.dramaBack(this.pair[1]);
          this.pair = null;
          this.later(
            0.42,
            () => this.game.phase === 'rally' && this.stage.rig.set('play'),
          );
        }
        if (me && this.hints && g.players[g.turn].human && g.rally < 4)
          this.coach();
        else if (e.id === 0) this.hud.showHint(null);
        break;
      }
      case 'lost':
        // Only worth a line when somebody is about to throw themselves at it.
        if (this.reduced || !(e.human ? e.able : e.willDive) || this.pair)
          break;
        this.pair = DRAMA[this.line++ % DRAMA.length];
        this.hud.drama(this.pair[0]);
        this.sound.gasp(0.5);
        if (e.human && this.app.save.data.stats.dives < 3)
          this.hud.showHint(
            this.app.device === 'touch'
              ? 'Swipe now to dive'
              : 'Play a shot now to dive',
          );
        break;
      case 'nick':
        this.sound.applause(0.6, 0.8);
        this.stage.excite(0.8);
        break;
      case 'interference':
        if (e.ask && g.players[e.id].human) {
          this.hud.offerLet(e.id, true);
          this.later(1.1, () => this.hud.offerLet(e.id, false));
        }
        break;
      case 'decision':
        this.rule(e);
        break;
      case 'point':
      case 'game':
      case 'over':
        this.award(e);
        break;
      default:
    }
  }
  /** One-line reminders for the first few matches, using whatever device is in hand. */
  coach() {
    const f = this.game.forecast(0);
    if (!f) return;
    const n = this.game.tally[0].hits;
    const say = (shot) => this.app.howTo(shot);
    const lines = [
      [`${say('drive')} when the ring closes on the ball`, 'up'],
      [`${say('cross')} to change sides`, 'angle'],
      [`${say('drop')} for a drop near the front wall`, 'down'],
      [`${say('lob')} for a lob over their head`, 'scoop'],
    ];
    const [text, glyph] = lines[Math.floor(n / 3) % lines.length];
    this.hud.showHint(text, glyph);
  }
  rule({ id, call }) {
    const them = this.names[1 - id];
    const [title, why] = {
      let: ['Let', `${them} was in the way. Play the point again.`],
      stroke: [
        'Stroke',
        `${them} blocked the swing. Point to ${this.names[id]}.`,
      ],
      nolet: ['No let', 'The ball was out of reach.'],
      play: ['Play on', 'Nobody was in the way.'],
    }[call];
    this.hud.referee(title, why);
    this.hud.offerLet(id, false);
    this.sound.gasp(0.25);
  }
  /** How the point was won, in words. */
  because(e) {
    const [w, l] = [this.names[e.winner], this.names[1 - e.winner]];
    const shot = SHOT_NAMES[e.shot?.type] || 'shot';
    switch (e.reason) {
      case 'Tin':
        return `${l} hit the tin`;
      case 'Out':
        return `${l} hit it out`;
      case 'Not up':
        return `${l} didn’t get it up`;
      case 'Stroke':
        return `Stroke to ${w}`;
      case 'No let':
        return `No let for ${l}`;
      default:
        if (e.kind === 'ace') return `Ace from ${w}`;
        return e.shot?.grade === 'dive'
          ? `${w} wins it off the floor`
          : `${w} with a ${shot}`;
    }
  }
  award(e) {
    const { r, stage, sound, game: g, hud } = this;
    const mine = e.winner === 0;
    const need = Math.ceil(g.format.games / 2);
    r.points[e.winner]++;
    r.longest = Math.max(r.longest, e.rally);
    if (mine) {
      r.longestWon = Math.max(r.longestWon, e.rally);
      if (e.kind === 'winner' && e.shot)
        r.winnersBy[e.shot.type] = (r.winnersBy[e.shot.type] || 0) + 1;
      if (g.players[0].dive || this.divedBy === 0) r.diveWins++;
      if (this.facing) r.saved++;
    }
    this.facing = false;
    this.divedBy = null;
    this.landing = null;
    hud.offerLet(0, false);
    hud.showHint(null);
    if (this.pair && e.type === 'point') this.pair = null;
    const heat = Math.min(
      1,
      0.3 + e.rally / 22 + (e.kind === 'winner' ? 0.2 : 0),
    );
    this.later(0.12, () => {
      sound.applause(
        heat * (0.5 + VENUES[this.setup.venue].crowd * 0.5),
        mine || this.versus ? 0.8 : 0.45,
      );
      sound.setMurmur(VENUES[this.setup.venue].crowd);
      stage.excite(heat);
    });
    this.controls.rumble(0, 0.5, 140);
    const why = this.because(e);
    if (e.type === 'over') {
      this.finish(e, why);
      return;
    }
    hud.score(e.type === 'game' ? [0, 0] : g.score, g.games, g.server, need);
    if (e.type === 'game') {
      if (mine && e.score[1] === 0) r.cleanGame = true;
      stage.rig.set('win', { target: e.winner });
      hud.announce(
        `Game, ${this.names[e.winner]}`,
        `${e.score[0]}–${e.score[1]}. ${why}.`,
        { hold: 0 },
      );
      this.later(3.4, () => {
        hud.hush();
        g.nextGame();
      });
      return;
    }
    stage.rig.set('point', { target: e.winner });
    hud.announce(`${g.score[0]}–${g.score[1]}`, why, {
      tone: this.versus ? '' : mine ? 'good' : 'bad',
    });
    if (this.hints && r.points[0] + r.points[1] === 2)
      this.later(0.6, () =>
        hud.showHint(
          this.app.device === 'touch'
            ? 'Tap to play on sooner'
            : 'Press any key to play on sooner',
        ),
      );
    const worthy =
      e.kind === 'winner' &&
      (e.shot?.grade === 'dive' || this.dived || e.rally >= 20 || this.nicked);
    this.dived = this.nicked = false;
    if (worthy && this.settings.replays && !this.reduced)
      this.later(1.1, () => {
        hud.hush();
        this.startReplay(2.1, () => {});
      });
  }
  finish(e, why) {
    const { r, stage, sound, hud, game: g } = this;
    const mine = e.winner === 0;
    if (mine && e.score[1] === 0) r.cleanGame = true;
    hud.score(e.score, g.games, g.server, Math.ceil(g.format.games / 2));
    hud.note('');
    hud.announce(
      this.versus
        ? `${this.names[e.winner]} wins`
        : mine
          ? 'You win'
          : `${this.names[1]} wins`,
      why,
      { hold: 0, tone: mine || this.versus ? 'good' : 'bad' },
    );
    const show = () => {
      stage.rig.set('win', { target: e.winner });
      if (mine || this.versus) {
        const k = this.setup.looks[e.winner].kit;
        stage.celebrate([
          k?.main || '#d5fa68',
          k?.trim || '#ffffff',
          '#ffd84a',
          '#ffffff',
        ]);
        sound.applause(1, 1);
      }
    };
    this.later(0.5, show);
    this.later(3.6, () => this.setup.onEnd(this.result(e)));
  }
  /** Everything the results screen, the ladder and the records need to know. */
  result(e) {
    const { r, game: g } = this;
    const [a, b] = g.tally;
    const scores = g.gameScores;
    r.won = e.winner === 0;
    r.margin = scores.reduce((n, s) => n + s[0] - s[1], 0);
    r.gamesLost = g.games[1];
    const pick = (t) => ({
      winners: t.winners,
      errors: t.errors,
      perfect: t.perfect,
      volleys: t.volleys,
      nicks: t.nicks,
      dives: t.dives,
      hits: t.hits,
      aces: t.aces,
      tControl: Math.round((100 * t.tHeld) / Math.max(1, t.tChecks)),
      distance: Math.round(t.distance),
      shots: t.shots,
    });
    Object.assign(r, pick(a), {
      them: pick(b),
      games: [...g.games],
      scores,
      seconds: Math.round(this.clock || 0),
    });
    r.stars = this.goals.map((x) => x.met(r));
    return r;
  }
  after(dt) {
    this.clock = (this.clock || 0) + dt;
    const g = this.game;
    if (g.phase === 'rally' && g.players[0].dive) this.divedBy = 0;
  }
  tick(dt, t) {
    super.tick(this.brisk ? dt * BRISK : dt, t);
    if (this.game.phase !== 'point') this.brisk = false;
  }
  /** Nothing is asked of the player between points, so a tap hurries everybody along. */
  skip() {
    if (this.card) {
      this.hurry();
      return true;
    }
    if (super.skip()) return true;
    // The swipe that lost the point is not a wish to get on with it.
    if (this.game.phase !== 'point' || this.game.clock < 0.6) return false;
    this.brisk = true;
    return true;
  }
  close() {
    this.card?.remove();
    super.close();
  }
}

function controlsFor(app, setup) {
  app.controls.assign(setup.seats || ['all', null]);
}
