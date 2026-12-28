// Everything that is the same whether you are in a final or hitting drills: turning
// swipes into shots, match events into pictures and sound, and drawing each frame.
import { SWING_LEAD } from '../core/engine.js';
import { clamp, sideOf } from '../core/court.js';
import { shotFromSwipe } from '../core/swipe.js';
import { buzz } from './platform.js';

const FRAME = 1 / 120;
const snap = (p) => ({
  x: p.x,
  z: p.z,
  vx: p.vx,
  vz: p.vz,
  facing: p.facing,
  side: p.side,
  prep: p.prep,
  split: p.split,
  windup: p.windup,
  swing: p.swing,
  stamina: p.stamina,
  reaction: p.reaction,
  calm: p.calm,
  eta: p.eta,
  soft: p.soft,
  asked: p.asked,
  human: p.human,
  contact: p.contact && { ...p.contact },
  target: p.target && { ...p.target },
  spot: p.spot && { ...p.spot },
  goal: p.goal && { ...p.goal },
  going: p.going && { ...p.going },
  hitting: p.hitting,
  dive: p.dive && { ...p.dive },
});

export class Play {
  constructor(app) {
    this.app = app;
    this.stage = app.stage;
    this.sound = app.sound;
    this.hud = app.hud;
    this.controls = app.controls;
    this.settings = app.save.data.settings;
    this.game = null;
    this.running = false;
    this.paused = false;
    this.asked = [null, null];
    this.landing = null;
    this.frames = [];
    this.replay = null;
    this.timers = [];
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  /** Runs after `seconds` of unpaused time, and never once the session is over. */
  later(seconds, run) {
    const t = { left: seconds, run };
    this.timers.push(t);
    return t;
  }
  get humanSeats() {
    return this.game.players.filter((p) => p.human).map((p) => p.id);
  }
  /** Leave room for the score and, on a phone, for the thumb. */
  frameCourt() {
    const [w, h] = [innerWidth, innerHeight];
    const tall = h > w * 1.1;
    const touch = this.app.device === 'touch';
    this.stage.rig.style = this.settings.camera;
    this.stage.rig.calm = !this.settings.shake || this.reduced;
    this.stage.rig.setInsets({
      top: tall ? 96 : clamp(h * 0.085, 34, 84),
      bottom: tall ? h * (touch ? 0.24 : 0.12) : touch ? 14 : 22,
      left: 10,
      right: 10,
    });
  }

  // ------------------------------------------------------------------------ input
  intent(seat, swipe) {
    const g = this.game;
    const f = g.forecast(seat);
    const x = f ? f.x : g.ball.x;
    const shot = shotFromSwipe({
      ...swipe,
      side: sideOf(x),
      centre: Math.abs(x) < 0.75,
    });
    return { ...shot, ago: swipe.ago };
  }
  gesture(seat, swipe) {
    if (this.blocked) return;
    this.asked[seat] = null;
    if (this.game.phase === 'ready')
      this.game.intend(seat, { type: 'serve', power: swipe.power });
    else this.game.intend(seat, this.intent(seat, swipe));
    this.used?.(seat, swipe);
  }
  shot(seat, { type, x }) {
    if (this.blocked) return;
    const power = {
      drive: 0.72,
      cross: 0.72,
      lob: 0.55,
      drop: 0.45,
      boast: 0.6,
      kill: 0.8,
    }[type];
    if (this.game.phase === 'ready')
      this.game.intend(seat, { type: 'serve', power: 0.6 });
    else this.game.intend(seat, { type, x, power });
    this.used?.(seat, { type });
  }
  preview(seat, swipe) {
    this.asked[seat] = swipe;
  }
  focus(seat) {
    if (!this.blocked && !this.game.activateFocus(seat)) this.sound.no();
  }
  askLet(seat) {
    if (!this.blocked) this.game.appeal(seat);
  }
  get blocked() {
    return !this.running || this.paused || !!this.replay;
  }

  // ----------------------------------------------------------------------- events
  handle(e) {
    const { stage, sound } = this;
    const p = this.game.players[e.id];
    switch (e.type) {
      case 'hit':
        stage.strike(e);
        sound.hit(e);
        this.landing =
          !e.serve || this.game.players[this.game.turn].human
            ? e.landing
            : null;
        if (p.human) {
          this.controls.rumble(
            e.id,
            clamp(e.speed / 34, 0.2, 1),
            e.grade === 'perfect' ? 90 : 55,
          );
          if (this.settings.rumble && this.app.device === 'touch')
            buzz(e.grade === 'perfect' ? 18 : 9);
          if (!e.serve)
            this.hud.showGrade(
              e.id,
              e.grade,
              stage.project(p.x, 0.1, p.z + 0.5),
              e.streak,
            );
        }
        if (this.game.players[this.game.turn].human)
          this.controls.arm(this.game.turn);
        break;
      case 'bounce':
        stage.impact(e);
        sound.wall(e);
        if (e.surface === 'floor') this.landing = null;
        break;
      case 'nick':
        stage.nick(e);
        sound.nick();
        break;
      case 'dead':
        stage.dead(e);
        if (e.reason === 'Tin') sound.tin();
        this.landing = null;
        break;
      case 'timing':
        this.hud.showGrade(e.id, e.grade, stage.project(p.x, 0.1, p.z + 0.5));
        break;
      case 'swing':
        sound.whoosh(0.5);
        break;
      case 'focus':
        sound.focus();
        break;
      case 'focus-ready':
        if (p.human) sound.focusReady();
        break;
      case 'dive':
        sound.dive();
        if (
          !this.reduced &&
          this.settings.camera !== 'tv' &&
          this.humanSeats.length < 2
        )
          stage.rig.set('dive', { target: e.id });
        this.later(e.time + 0.02, () => sound.slide());
        break;
      default:
    }
  }
  /** Shoe noise comes from what the feet are really doing. */
  footsteps() {
    this.stage.people.forEach((a, i) => {
      const s = a.pose.s;
      const p = this.game.players[i];
      if (!p || !a.group.visible) return;
      for (const f of a.pose.feet || []) {
        if (!f.landed) continue;
        f.landed = false;
        this.sound.step(p.x, clamp(s.pace / 4, 0.15, 1));
        const brake = Math.hypot(s.ax, s.az);
        if (brake > 11 && Math.random() < 0.6)
          this.sound.squeak(p.x, clamp((brake - 11) / 11, 0, 1));
      }
    });
  }

  // ------------------------------------------------------------------------ frames
  guides() {
    const g = this.game;
    const ui = {
      slow: g.slow * g.tempo,
      focus: g.players.some((p) => p.focusTime > 0),
    };
    if (g.phase !== 'rally' && g.phase !== 'ready') return ui;
    const seats = this.humanSeats;
    const me = seats.length === 1 ? seats[0] : g.turn;
    const p = g.players[me];
    if (!p?.human) return ui;
    if (g.phase === 'rally' && g.turn === me && !p.dive) {
      const f = g.forecast(me);
      if (f && f.reachable && !p.strike && !p.queue && g.ball.frontHit)
        ui.ring = {
          t: Math.max(0, f.t - SWING_LEAD),
          window: p.attrs.timing * (p.focusTime > 0 ? 2.2 : 1),
        };
      if (this.settings.guides) ui.landing = this.landing;
    }
    // In a two-player match the aim stays secret.
    const asking = this.asked[me] && !p.queue && !p.strike;
    if (seats.length === 1 && this.settings.guides && asking) {
      const plan = g.shotPreview(me, this.intent(me, this.asked[me]));
      if (plan) {
        ui.path = plan.points;
        ui.target = plan.landing || plan.target;
      }
    }
    return ui;
  }
  tick(dt, t) {
    this.controls.poll(t);
    if (!this.paused)
      for (const x of [...this.timers]) {
        x.left -= dt;
        if (x.left > 0) continue;
        this.timers.splice(this.timers.indexOf(x), 1);
        x.run();
        if (this.closed) return;
      }
    if (this.replay) {
      this.playBack(dt);
      return;
    }
    const g = this.game;
    let fresh = [];
    if (this.running && !this.paused) {
      const inputs = this.controls.sample();
      const n = Math.max(1, Math.ceil(dt / FRAME - 1e-6));
      for (let i = 0; i < n; i++) g.update(dt / n, inputs);
      fresh = g.drainEvents();
      for (const e of fresh) {
        this.handle(e);
        if (this.closed) return;
      }
      this.after?.(dt);
    }
    const still = this.paused ? 0 : dt;
    const ui = this.running ? this.guides() : { bare: true };
    this.stage.render(this.view || g, still, ui);
    if (this.running && !this.paused) {
      this.footsteps();
      this.record(dt * ui.slow, fresh);
      this.hud.vitals(g.players);
    }
    this.hud.paint();
  }

  // ----------------------------------------------------------------------- replays
  record(dt, events) {
    const g = this.game;
    if (g.phase === 'ready') this.frames.length = 0;
    this.frames.push({
      dt,
      players: g.players.map(snap),
      ball: { ...g.ball },
      phase: g.phase,
      turn: g.turn,
      events: events.filter((e) =>
        ['hit', 'bounce', 'nick', 'dead'].includes(e.type),
      ),
    });
    if (this.frames.length > 900) this.frames.shift();
  }
  /** Show the last `seconds` of play again from the side, then call `done`. */
  startReplay(seconds, done) {
    const all = this.frames;
    let last = all.findLastIndex((f) => f.phase === 'rally');
    if (last < 30) {
      done();
      return;
    }
    last = Math.min(all.length - 1, last + 22);
    let first = last;
    for (let s = 0; first > 0 && s < seconds; first--) s += all[first].dt;
    const reel = all.slice(first, last + 1);
    const end = reel.at(-1).ball;
    this.replay = { reel, at: 0, clock: 0, done, side: end.x > 0 ? -1 : 1 };
    this.stage.rig.set('replay', { cut: true, target: this.replay.side });
    this.hud.el.dataset.layout = 'replay';
  }
  playBack(dt) {
    const r = this.replay;
    r.clock += dt * 0.6;
    let step = 0;
    while (r.at < r.reel.length - 1 && r.clock >= r.reel[r.at].dt) {
      r.clock -= r.reel[r.at].dt;
      r.at++;
      step += r.reel[r.at].dt;
      for (const e of r.reel[r.at].events) {
        if (e.type === 'hit') this.stage.strike(e);
        else if (e.type === 'bounce') this.stage.impact(e);
        else if (e.type === 'nick') this.stage.nick(e);
        else this.stage.dead(e);
      }
    }
    const f = r.reel[r.at];
    // Between recorded frames, glide by the fraction left over.
    const next = r.reel[Math.min(r.reel.length - 1, r.at + 1)];
    const k = clamp(r.clock / Math.max(1e-4, f.dt), 0, 1);
    const mix = (a, b) => a + (b - a) * k;
    const players = f.players.map((p, i) => ({
      ...p,
      x: mix(p.x, next.players[i].x),
      z: mix(p.z, next.players[i].z),
    }));
    const ball = {
      ...f.ball,
      x: mix(f.ball.x, next.ball.x),
      y: mix(f.ball.y, next.ball.y),
      z: mix(f.ball.z, next.ball.z),
    };
    this.stage.render({ ...f, players, ball }, dt, {
      bare: true,
      slow: step ? step / dt : 0.6,
    });
    this.hud.paint();
    if (r.at >= r.reel.length - 1) this.endReplay();
  }
  endReplay() {
    const { done } = this.replay;
    this.replay = null;
    this.hud.el.dataset.layout = 'play';
    this.stage.rig.set('play', { cut: true });
    done();
  }
  /** A tap or button while nothing is being asked of the player moves things on. */
  skip() {
    if (this.replay) this.endReplay();
    else return false;
    return true;
  }
  pause(on) {
    this.paused = on;
    if (on) this.controls.release();
  }
  close() {
    this.closed = true;
    this.timers = [];
    this.controls.release();
    this.stage.setZones([]);
    this.hud.close();
  }
}
