// Drills, the Daily Ten, the wall rally and the first lesson.
import { SquashGame } from '../core/engine.js';
import { dailyBalls, medalFor, ringScore } from '../core/drills.js';
import { seeded } from '../core/court.js';
import { VENUES } from '../view/venues.js';
import { Play } from './play.js';

const PRAISE = ['', 'Close', 'Good', 'Perfect'];

/** One player, balls fed off the front wall, each shot marked where it lands. */
export class DrillSession extends Play {
  /** `setup`: { drill | daily, venue, look, attrs, onEnd }. */
  constructor(app, setup) {
    super(app);
    this.setup = setup;
    this.rng = seeded(Date.now() % 100000);
    this.balls = setup.daily ? dailyBalls(setup.daily) : null;
    this.total = this.balls ? this.balls.length : setup.drill.balls;
    this.marks = [];
    this.score = 0;
    this.make('drill');
    app.controls.assign(['all', null]);
  }
  make(mode) {
    const s = this.settings;
    this.game = new SquashGame({
      mode,
      humans: [true, false],
      attrs: [this.setup.attrs, {}],
      footwork: [s.footwork, 'auto'],
      safety: false,
      slowmo: s.slowmo && !this.reduced,
      lets: 'off',
      tempo: 0.92 * s.tempo,
      physics: VENUES[this.setup.venue].physics,
    });
    this.game.hide = [false, true];
    this.game.noBall = mode === 'drill';
    this.game.players[1].x = 40;
  }
  start() {
    const { stage, setup, app } = this;
    stage.setVenue(setup.venue);
    stage.setLooks([setup.look]);
    stage.setBall(
      this.settings.ball === 'auto' ? null : this.settings.ball,
      setup.trail,
    );
    this.sound.setRoom(setup.venue);
    this.sound.setMurmur(VENUES[setup.venue].crowd * 0.25);
    this.sound.quiet();
    this.frameCourt();
    stage.rig.set('play', { cut: true });
    this.hud.open({
      drill: setup.daily ? 'Daily Ten' : setup.drill?.name || 'First swings',
      solo: true,
      device: app.device,
      keys: this.settings.keys,
    });
    this.hud.drillState(0, [], this.total || 0);
    this.controls.setMode('play');
    this.running = true;
    this.opening();
  }
  opening() {
    const { drill } = this.setup;
    this.zones = drill ? drill.zones : [];
    this.stage.setZones(this.zones);
    this.hud.showHint(
      drill
        ? drill.note
        : 'Land each ball in the ring. Everyone gets the same ten today.',
      drill?.swipe,
    );
    this.later(2.1, () => this.feed());
  }
  feed() {
    const i = this.marks.length;
    if (i >= this.total) {
      this.done();
      return;
    }
    this.live = null;
    this.judged = false;
    if (i > 0) this.hud.showHint(null);
    const ball = this.balls ? this.balls[i] : null;
    if (ball) {
      this.target = ball.target;
      this.stage.setZones([
        { ...ball.target, r: 1.15, color: '#d5fa68' },
        { ...ball.target, r: 0.62, color: '#ffd84a' },
      ]);
    }
    this.game.noBall = false;
    const f = ball ? ball.feed : this.setup.drill.feed(this.rng, i);
    this.game.feed({ from: (this.rng() - 0.5) * 1.6, ...f });
    this.controls.arm(0);
    this.sound.wall({ surface: 'front', speed: 12, x: 0 });
  }
  guides() {
    const ui = super.guides();
    if (this.game.phase === 'idle') ui.landing = null;
    return ui;
  }
  tick(dt, t) {
    // Drift back to the T between balls, unless the player is steering.
    const sample = this.controls.sample.bind(this.controls);
    const idle = this.game.phase === 'idle';
    if (idle && this.running)
      this.controls.sample = () =>
        sample().map((i) => ({ ...i, recover: !i.x && !i.z }));
    super.tick(dt, t);
    delete this.controls.sample;
  }
  handle(e) {
    super.handle(e);
    if (e.type === 'hit' && e.id === 0) {
      this.live = e;
      this.stage.rig.set('play');
    } else if (
      e.type === 'bounce' &&
      e.surface === 'floor' &&
      !e.loose &&
      this.live &&
      !this.judged
    )
      this.mark(e);
    else if (e.type === 'point' && !this.judged) this.mark(null, e.reason);
  }
  judge(at) {
    if (this.balls) return ringScore(at, this.target);
    return this.setup.drill.judge(at, this.live, this.zones);
  }
  mark(at, reason) {
    this.judged = true;
    const m = at ? this.judge(at) : 0;
    this.marks.push(m);
    this.score += m;
    const spot = at || { x: this.game.ball.x, z: this.game.ball.z };
    const word = m
      ? `${PRAISE[m]} +${m}`
      : at
        ? 'Off target'
        : { Tin: 'Tin', Out: 'Out', 'Not up': 'Not up' }[reason] || 'Missed';
    this.hud.pop(
      word,
      this.stage.project(spot.x, 0.2, spot.z),
      m === 3 ? 'perfect' : m ? 'fine' : 'off',
    );
    if (m) {
      this.sound.star(m - 1);
      this.stage.nick({ x: spot.x, z: spot.z });
      this.stage.rig.shake = 0;
      for (const z of this.stage.zones)
        if (
          !z.w ||
          (Math.abs(spot.x - z.x) < z.w / 2 && Math.abs(spot.z - z.z) < z.d / 2)
        )
          z.flash = 1;
    }
    this.hud.drillState(this.score, this.marks, this.total);
    this.game.endBall();
    this.later(0.95, () => this.feed());
  }
  done() {
    this.running = false;
    this.controls.setMode('menu');
    const { drill, daily } = this.setup;
    this.setup.onEnd({
      score: this.score,
      marks: this.marks,
      medal: drill ? medalFor(drill, this.score) : 0,
      daily,
      tally: this.game.tally[0],
    });
  }
}

/** Alone against the wall: count the hits, and it keeps getting quicker. */
export class WallSession extends DrillSession {
  make() {
    super.make('solo');
    this.total = 0;
  }
  opening() {
    this.stage.setZones([]);
    this.hud.showHint(
      this.app.device === 'keys'
        ? 'Press ↑, or hold the mouse and flick up, to serve'
        : 'Swipe up to serve, then keep it going',
      'up',
    );
    this.controls.arm(0);
    this.speed = this.game.tempo;
  }
  handle(e) {
    Play.prototype.handle.call(this, e);
    if (e.type === 'hit') {
      this.stage.rig.set('play');
      this.controls.arm(0);
      this.hud.showHint(null);
      if (!e.serve) this.score++;
      this.hud.drillState(this.score, [], 0);
      this.game.tempo = Math.min(
        this.speed * 1.42,
        this.speed * (0.88 + this.score * 0.0085),
      );
      if (this.score && this.score % 10 === 0) {
        this.hud.pop(`${this.score}!`, this.stage.project(0, 2.6, 0));
        this.stage.excite(0.4);
        this.sound.applause(0.3, 0.6);
      }
    } else if (e.type === 'point' && !this.over) {
      this.over = true;
      this.hud.announce(
        String(this.score),
        this.score === 1 ? 'hit' : 'hits in a row',
        { hold: 0 },
      );
      this.sound.applause(0.5, 0.5);
      this.later(1.8, () => this.done());
    }
  }
}

/** Six short steps. Each repeats until it is done, then the next begins. */
export const LESSON = [
  {
    say: {
      touch: 'Swipe up',
      keys: 'Hold the mouse button and flick up, or press ↑',
      pad: 'Flick the right stick up',
    },
    why: 'That is a drive: deep, down your own side.',
    swipe: 'up',
    want: (e) => ['drive', 'cross'].includes(e.shot),
    tempo: 0.66,
  },
  {
    say: {
      touch: 'Swipe up and across',
      keys: 'Flick up and across, or press ↑ with ← or →',
      pad: 'Flick up and across',
    },
    why: 'A crosscourt. It makes them turn and run.',
    swipe: 'angle',
    want: (e) => e.shot === 'cross',
    tempo: 0.7,
  },
  {
    say: {
      touch: 'Swipe down',
      keys: 'Flick down, or press ↓',
      pad: 'Flick down',
    },
    why: 'A drop: soft and short. Chop hard for a kill.',
    swipe: 'down',
    want: (e) => ['drop', 'kill'].includes(e.shot),
    tempo: 0.72,
  },
  {
    say: {
      touch: 'Scoop: down, then up',
      keys: 'Flick down then up, or press Shift and ↑',
      pad: 'Flick down, then up',
    },
    why: 'A lob goes over everyone and buys you time.',
    swipe: 'scoop',
    want: (e) => e.shot === 'lob',
    tempo: 0.72,
  },
  {
    say: {
      touch: 'Swipe into the near side wall',
      keys: 'Flick towards the near side wall, or press ← or →',
      pad: 'Flick towards the near side wall',
    },
    why: 'A boast: side wall first, then the front.',
    swipe: 'side',
    want: (e) => ['boast', 'kill'].includes(e.shot),
    tempo: 0.74,
  },
  {
    say: {
      touch: 'Now time it. Swipe as the ring turns green',
      keys: 'Now time it. Flick as the ring turns green',
      pad: 'Now time it. Flick as the ring turns green',
    },
    why: 'Perfect timing hits harder and fills your two yellow dots.',
    swipe: 'up',
    want: (e) => e.grade === 'perfect',
    tempo: 0.84,
  },
];
export class LessonSession extends DrillSession {
  constructor(app, setup) {
    super(app, {
      ...setup,
      drill: {
        name: 'First swings',
        balls: LESSON.length,
        zones: [],
        medals: [],
      },
    });
    this.step = 0;
    this.tries = 0;
  }
  opening() {
    this.later(0.5, () => this.feed());
  }
  feed() {
    const s = LESSON[this.step];
    if (!s) {
      this.done();
      return;
    }
    this.live = null;
    this.judged = false;
    this.game.tempo = s.tempo * this.settings.tempo;
    const say = s.say[this.app.device] || s.say.touch;
    this.hud.showHint(say, s.swipe);
    const side = this.step % 2 ? -1 : 1;
    // Let the words land before the first ball does.
    this.later(this.tries ? 0.3 : 1.5, () => {
      this.game.noBall = false;
      this.game.feed({
        x: side * 1.9,
        z: this.step === 4 ? 6.6 : 4.9,
        height: 2.2,
        time: 1.2,
        from: side * 0.6,
      });
      this.controls.arm(0);
      this.sound.wall({ surface: 'front', speed: 12, x: 0 });
    });
  }
  mark(at, reason) {
    this.judged = true;
    const s = LESSON[this.step];
    const ok = this.live && s.want(this.live);
    this.tries++;
    this.game.endBall();
    const spot = at || {
      x: this.game.ball.x,
      z: Math.max(1, this.game.ball.z),
    };
    if (ok || this.tries >= 4) {
      this.marks[this.step] = ok ? 3 : 1;
      this.step++;
      this.tries = 0;
      this.hud.drillState(this.step, this.marks, LESSON.length);
      if (ok) this.sound.star(1);
      this.hud.showHint(s.why);
      this.later(2.3, () => this.feed());
    } else {
      const word = this.live ? 'Nearly' : reason ? 'Missed' : 'Again';
      this.hud.pop(word, this.stage.project(spot.x, 0.2, spot.z), 'off');
      this.later(1, () => this.feed());
    }
  }
}
