// The club itself: loads everything, moves between screens and matches, keeps score.
import '@fontsource-variable/anybody/standard.css';
import '@fontsource-variable/instrument-sans/standard.css';
import './style.css';
import { newlyEarned } from '../core/achievements.js';
import { DRILLS, dayKey, medalFor, nextStreak } from '../core/drills.js';
import { FORMATS, HUMAN } from '../core/engine.js';
import {
  KITS,
  RACKETS,
  applyRacket,
  trailById,
  wardrobeLook,
} from '../core/gear.js';
import {
  TIERS,
  rivalAttributes,
  rivalById,
  rivalTempo,
} from '../core/rivals.js';
import { Governor } from '../view/governor.js';
import { Stage } from '../view/stage.js';
import { Backdrop } from './backdrop.js';
import { h, moveFocus, openSpace, panelsOf } from './dom.js';
import { Sound } from './audio.js';
import { Controls } from './input.js';
import { Hud } from './hud.js';
import { MatchSession } from './match.js';
import { HALVES, howTo, keyName } from './keys.js';
import { keepOffline, phone, touchFirst } from './platform.js';
import { Save } from './save.js';
import * as screens from './screens.js';
import { DrillSession, LessonSession, WallSession } from './training.js';

const OFFSETS = { '-2': -0.17, '-1': -0.085, 0: 0, 1: 0.07, 2: 0.15 };

class App {
  constructor() {
    this.save = new Save();
    this.root = document.getElementById('app');
    this.layer = h('div.layer');
    this.toasts = h('div.toasts', { role: 'status' });
    this.seenVenues = new Set();
    this.device = touchFirst() ? 'touch' : 'keys';
    this.sound = new Sound(this.save.data.settings);
  }
  get settings() {
    return this.save.data.settings;
  }

  // ----------------------------------------------------------------------- starting
  async boot() {
    const say = document.querySelector('#boot p');
    const court = h('div.court');
    this.root.append(court);
    try {
      // The words can appear in any font, so a missing one never keeps the door shut.
      const font = (style) =>
        document.fonts.load(style, 'Rally').catch(() => {});
      await Promise.all([
        Stage.load(),
        font('800 40px "Anybody Variable"'),
        font('500 16px "Instrument Sans Variable"'),
      ]);
      this.tune();
      const { quality, scale } = this.governor.step;
      this.stage = new Stage(court, { quality });
      this.stage.setScale(scale);
    } catch (e) {
      console.error(e);
      say.textContent = /webgl/i.test(String(e))
        ? 'This needs WebGL 2. Turn on graphics acceleration in your browser, then reload.'
        : 'The court did not load. Check your connection, then reload.';
      return;
    }
    this.stage.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.pause();
      this.toast('The graphics driver restarted. Reload to carry on.', 0);
    });
    this.controls = new Controls(this.root, this.settings, {
      gesture: (seat, g) => this.session?.gesture(seat, g),
      shot: (seat, s) => this.session?.shot(seat, s),
      preview: (seat, g) => this.session?.preview(seat, g),
      trail: (seat, p, state) => this.hud.trail(seat, p, state),
      stick: (seat, s) => this.hud.stick(seat, s),
      focus: (seat) => this.session?.focus(seat),
      let: (seat) => this.session?.askLet(seat),
      pause: () => this.pause(),
      device: (kind) => this.useDevice(kind),
      nav: (dx, dy) => this.nav(dx, dy),
      accept: () => this.accept(),
      back: () => this.stepBack(),
      start: () => (this.session?.paused ? this.resume() : this.accept()),
    });
    this.hud = new Hud(this.root, {
      onPause: () => this.pause(),
      onFocus: (s) => this.session?.focus(s),
      onLet: (s) => this.session?.askLet(s),
    });
    this.root.append(this.layer, this.toasts);
    this.root.dataset.device = this.device;
    this.applySettings();
    this.backdrop = new Backdrop(this);
    this.panels = new ResizeObserver(() => this.makeRoom());
    addEventListener('resize', () => this.refit());
    this.stage.onresize = () => {
      this.refit();
      // A new size starts out blank, so draw it before anybody sees that.
      if (!this.halted)
        (this.session || this.backdrop)?.tick(0, this.last || 0);
    };
    document.addEventListener('visibilitychange', () => {
      this.sound.sleep(document.hidden);
      if (document.hidden) {
        this.save.flush();
        this.pause();
      }
    });
    addEventListener('pagehide', () => this.save.flush());
    // Between points and during replays, a press anywhere moves things along.
    this.root.addEventListener(
      'pointerdown',
      () => {
        this.sound.wake();
        this.session?.skip();
      },
      { capture: true },
    );
    addEventListener(
      'keydown',
      (e) => {
        this.sound.wake();
        if (e.code !== 'Escape' && !e.repeat) this.session?.skip();
      },
      { capture: true },
    );
    this.root.addEventListener('click', (e) => {
      const b = e.target.closest('button,summary');
      if (b && !b.disabled)
        b.matches('.back') ? this.sound.back() : this.sound.press();
    });
    this.session = null;
    this.show(this.save.data.intro ? 'home' : 'welcome', {}, true);
    requestAnimationFrame((t) => {
      this.last = t;
      this.frame(t);
    });
    // First frames compile shaders behind the curtain.
    await new Promise((r) => setTimeout(r, 350));
    this.ready(say);
    keepOffline();
  }
  /** Sound needs a first press, so the title waits for one. */
  ready(say) {
    const boot = document.getElementById('boot');
    boot.classList.add('ready');
    say.textContent =
      this.device === 'touch'
        ? 'Tap to step on court'
        : 'Press anything to step on court';
    const open = (e) => {
      // This press only opens the door: it must not also press what is behind it.
      e?.preventDefault?.();
      removeEventListener('keydown', open, true);
      boot.removeEventListener('pointerdown', open);
      this.opening = false;
      this.sound.wake();
      this.sound.levels();
      this.sound.press();
      this.sound.song = null;
      this.sound.play(this.sound.playing || 'club');
      boot.classList.add('gone');
      setTimeout(() => boot.remove(), 700);
      this.focusFirst();
    };
    this.opening = open;
    addEventListener('keydown', open, true);
    boot.addEventListener('pointerdown', open);
  }
  /** The window changed size, or the phone was turned. */
  refit() {
    const wide = this.stage.width > this.stage.height;
    // Turning a phone is sudden, and a camera that drifts after it feels seasick.
    if (this.wide !== undefined && wide !== this.wide)
      this.stage.rig.cut = true;
    this.wide = wide;
    this.session?.frameCourt?.();
    this.screen?.resize?.();
    this.makeRoom();
  }

  // -------------------------------------------------------------- keeping up to speed
  /** Begin with the picture that suited this device last time. */
  tune() {
    const auto = this.settings.quality === 'auto';
    const start = this.pickQuality();
    const { picture } = this.save.data;
    this.governor = new Governor({
      start,
      auto,
      dpr: devicePixelRatio || 1,
      at: auto && picture.from === start ? picture.at : 0,
    });
  }
  /**
   * Draw what the governor chose. A change of quality rebuilds the court, so in a rally
   * the picture only shrinks, and the rest waits for the point to end.
   */
  fitPicture() {
    const { stage, session, governor } = this;
    const { quality, scale } = governor.step;
    this.unfit =
      quality !== stage.quality &&
      !!session?.running &&
      !session.paused &&
      session.game.phase !== 'point';
    if (this.unfit) {
      stage.setScale(Math.min(stage.scale, 0.7));
      return;
    }
    if (quality !== stage.quality) stage.setQuality(quality);
    stage.setScale(scale);
    if (this.settings.quality === 'auto') {
      this.save.data.picture = { from: this.pickQuality(), at: governor.at };
      this.save.write();
    }
  }
  /** Frames a second in the corner, for finding out what a device can do. */
  showPace(ms) {
    if (!this.settings.pace) {
      this.pace?.el.remove();
      this.pace = null;
      return;
    }
    if (!this.pace) {
      this.pace = { el: h('div.pace'), ms: 0, n: 0 };
      this.root.append(this.pace.el);
    }
    const p = this.pace;
    p.ms += ms;
    p.n++;
    if (p.ms < 500) return;
    const { quality, ratio } = this.stage;
    p.el.textContent = `${Math.round((1000 * p.n) / p.ms)} fps, ${quality} ${Math.round(ratio * 100)}%`;
    p.ms = p.n = 0;
  }
  pickQuality() {
    const { quality } = this.settings;
    if (quality !== 'auto') return quality;
    const cores = navigator.hardwareConcurrency || 4;
    if (phone()) return cores >= 6 ? 'medium' : 'low';
    return cores >= 6 && !touchFirst() ? 'high' : 'medium';
  }
  applySettings(which) {
    const s = this.settings;
    this.root.classList.toggle('big', s.bigText);
    this.sound.levels();
    if (which === 'quality' && this.stage) {
      this.tune();
      this.stage.setQuality(this.governor.step.quality);
      this.stage.setScale(this.governor.step.scale);
      this.stage.dressed = null;
      if (this.session)
        this.stage.setLooks(
          this.session.setup.looks || [this.session.setup.look],
        );
      else this.backdrop?.dress(this.stage.venueId);
    }
    const live = this.session?.game;
    if (live) {
      if (which === 'footwork') live.footwork[0] = s.footwork;
      if (which === 'lets') live.lets = s.lets;
      if (which === 'dives') live.dives = s.dives;
      if (which === 'slowmo') live.slowmo = s.slowmo;
      if (which === 'safety') live.safety = s.safety;
      if (which === 'ball')
        this.stage.setBall(
          s.ball === 'auto' ? null : s.ball,
          this.session.setup.trail,
        );
      this.session.frameCourt();
    }
  }
  useDevice(kind) {
    this.device = kind;
    this.root.dataset.device = kind;
    this.hud.setDevice(kind, this.labels);
    this.session?.frameCourt?.();
  }

  /** What a player is holding, for telling them how to do something. */
  hands(seat = 0) {
    const kind = this.controls.seats[seat] || 'all';
    const { keys, mouse } = this.settings;
    if (kind === 'all')
      return { device: this.device, keys, mouse: mouse !== 'off' };
    const half = HALVES[kind];
    if (half) return { device: 'keys', keys: half, mouse: false };
    const device = kind.startsWith('pad') ? 'pad' : kind;
    return device === 'mouse'
      ? { device: 'keys', keys, mouse: true, only: true }
      : { device, keys, mouse: false };
  }
  /** "Press ↑", "Swipe up" or "Flick the right stick up". */
  howTo(shot, seat = 0, side = 0) {
    return howTo(shot, this.hands(seat), side);
  }
  get labels() {
    return [0, 1].map((seat) => {
      const { device, keys, only } = this.hands(seat);
      if (device === 'touch') return { focus: 'Focus', let: '' };
      if (device === 'pad') return { focus: 'LB', let: 'RB' };
      if (only) return { focus: 'Right button', let: '' };
      return { focus: keyName(keys.focus), let: keyName(keys.let) };
    });
  }

  // ----------------------------------------------------------------------- every frame
  frame(t) {
    requestAnimationFrame((n) => this.frame(n));
    const ms = t - this.last;
    this.last = t;
    if (this.halted || document.hidden) return;
    // Below fifteen frames a second the match slows down rather than skip.
    const dt = Math.min(1 / 15, Math.max(0, ms / 1000));
    const { governor } = this;
    // A new size leaves the canvas blank, so it changes just before drawing.
    if (this.unfit) this.fitPicture();
    const from = performance.now();
    (this.session || this.backdrop).tick(dt, t);
    this.screen?.tick?.(dt);
    this.showPace(ms);
    if (this.unfit) return;
    const probing = governor.probing;
    this.unfit = probing
      ? governor.cost(this.stage.finish() - from)
      : governor.frame(ms);
    // Before a match there is time to get it right: measure again after a change.
    if (probing && this.unfit && this.session && !this.session.running)
      governor.probe();
  }

  // --------------------------------------------------------------------------- screens
  show(name, params = {}, cut = false) {
    const next = screens[name](this, params);
    const over = next.over;
    this.clearScreen();
    this.screen = next;
    this.screenName = name;
    if (this.session && !over) {
      this.session.close();
      this.session = null;
      this.stage.dressed = null;
      cut = true;
    }
    this.controls.setMode('menu');
    this.controls.assign(['all', null]);
    // One thing at a time: the match display steps aside for a panel.
    this.hud.el.classList.toggle('away', !!over);
    this.layer.append(next.el);
    next.enter(cut);
    this.makeRoom();
    for (const p of panelsOf(next.el)) this.panels.observe(p);
    if (!this.opening) this.focusFirst();
  }
  clearScreen() {
    this.panels.disconnect();
    this.screen?.leave?.();
    this.screen?.el.remove();
    this.screen = null;
    this.stage.rig.free = null;
  }
  /** Keep whoever is standing for a picture clear of the panels. */
  makeRoom() {
    if (this.screen) this.stage.rig.free = openSpace(this.screen.el);
  }
  focusFirst() {
    if (this.device === 'touch') return;
    this.screen?.el
      .querySelector('[data-first]')
      ?.focus({ preventScroll: true });
  }
  back(to) {
    this.show(
      to,
      to === 'settings' || to === 'pause' ? { over: !!this.session } : {},
    );
  }
  stepBack() {
    if (!this.screen) return;
    if (this.screen.back) this.screen.back();
    else this.screen.el.querySelector('.back')?.click();
  }
  nav(dx, dy) {
    if (this.opening) {
      this.opening();
      return;
    }
    if (this.screen && moveFocus(this.screen.el, dx, dy)) this.sound.tick();
  }
  accept() {
    if (this.opening) {
      this.opening();
      return;
    }
    if (this.session?.skip()) return;
    const a = document.activeElement;
    if (this.screen?.el.contains(a)) a.nudge ? a.nudge(1) : a.click();
    else this.focusFirst();
  }
  /** Heavy scene changes wait for the next frame so the button press shows first. */
  curtainless(run) {
    cancelAnimationFrame(this.change);
    this.change = requestAnimationFrame(run);
  }
  curtain(run) {
    const c = h('div.curtain', {}, h('i'), h('i'));
    this.root.append(c);
    setTimeout(() => {
      run();
      setTimeout(() => {
        c.classList.add('lift');
        setTimeout(() => c.remove(), 450);
      }, 120);
    }, 260);
  }
  toast(text, hold = 3600) {
    const t = h('div.toast', {}, text);
    this.toasts.append(t);
    if (hold) setTimeout(() => t.remove(), hold);
  }

  // ---------------------------------------------------------------------------- playing
  get me() {
    const w = this.save.data.wardrobe;
    return {
      name: w.name || 'You',
      look: wardrobeLook(w),
      attrs: applyRacket(HUMAN, w.racket),
      trail: trailById(w.trail).color,
    };
  }
  begin(make, quick) {
    this.lastGame = make;
    this.curtain(() => {
      this.clearScreen();
      this.session?.close();
      this.stage.dressed = null;
      this.session = make();
      this.hud.el.classList.remove('away');
      this.session.start(quick);
    });
  }
  again() {
    this.begin(this.lastGame, true);
  }
  startLadder(rival) {
    const me = this.me;
    this.begin(
      () =>
        new MatchSession(this, {
          kind: 'ladder',
          venue: rival.venue,
          rival,
          names: [me.name, rival.name.split(' ')[0]],
          looks: [me.look, rival.look],
          trail: me.trail,
          attrs: [
            me.attrs,
            rivalAttributes(rival, OFFSETS[this.settings.level]),
          ],
          humans: [true, false],
          format: FORMATS[rival.format],
          tempo: rivalTempo(rival),
          onEnd: (r) => this.finishMatch(r),
        }),
    );
  }
  startQuick(q) {
    const me = this.me;
    const rival = rivalById(q.rival);
    this.begin(
      () =>
        new MatchSession(this, {
          kind: 'quick',
          venue: q.venue,
          rival,
          names: [me.name, rival.name.split(' ')[0]],
          looks: [me.look, rival.look],
          trail: me.trail,
          attrs: [me.attrs, rivalAttributes(rival)],
          humans: [true, false],
          format: FORMATS[q.format],
          tempo: rivalTempo(rival),
          onEnd: (r) => this.finishMatch(r),
        }),
    );
  }
  startVersus(v) {
    const me = this.me;
    const second = rivalById(v.second);
    const touch = v.seats[0] === 'touch';
    const s = this.settings.footwork;
    this.begin(
      () =>
        new MatchSession(this, {
          kind: 'versus',
          venue: v.venue,
          rival: second,
          names: [this.save.data.wardrobe.name || 'Player 1', 'Player 2'],
          looks: [me.look, second.look],
          trail: me.trail,
          attrs: [{ ...HUMAN }, { ...HUMAN }],
          humans: [true, true],
          footwork: touch ? ['auto', 'auto'] : [s, s],
          format: FORMATS[v.format],
          tempo: 0.97,
          seats: v.seats,
          onEnd: (r) => this.finishMatch(r),
        }),
    );
  }
  startDrill(id) {
    const drill = DRILLS.find((d) => d.id === id);
    const Kind = drill.solo ? WallSession : DrillSession;
    const me = this.me;
    this.begin(
      () =>
        new Kind(this, {
          drill,
          venue: 'club',
          look: me.look,
          attrs: me.attrs,
          trail: me.trail,
          onEnd: (out) => this.finishDrill(drill, out),
        }),
      true,
    );
  }
  startDaily(practice = false) {
    const me = this.me;
    const day = dayKey();
    this.begin(
      () =>
        new DrillSession(this, {
          daily: day,
          venue: 'riverside',
          look: me.look,
          attrs: applyRacket(HUMAN, 'loaner'),
          trail: me.trail,
          onEnd: (out) => this.finishDaily(day, out, practice),
        }),
      true,
    );
  }
  startLesson(first = false) {
    const me = this.me;
    this.begin(
      () =>
        new LessonSession(this, {
          venue: 'club',
          look: me.look,
          attrs: me.attrs,
          trail: me.trail,
          onEnd: () => {
            const fresh = !this.save.data.intro;
            this.save.data.intro = true;
            this.save.earn(fresh ? 30 : 0);
            this.show(first ? 'ladder' : 'training');
            this.toast(
              fresh
                ? 'That is every shot. Your first rival is waiting. 30 dots to start you off.'
                : 'That is every shot.',
            );
          },
        }),
      true,
    );
  }
  skipIntro() {
    this.save.data.intro = true;
    this.save.write();
    this.show('home');
  }
  pause() {
    const s = this.session;
    if (!s || !s.running || s.paused) return;
    s.pause(true);
    this.sound.back();
    this.show('pause');
  }
  resume() {
    this.hud.el.classList.remove('away');
    this.clearScreen();
    const s = this.session;
    if (!s) return;
    this.controls.assign(s.setup.seats || ['all', null]);
    this.controls.setMode('play');
    // A short breath before the ball moves again.
    let n = 3;
    const tick = () => {
      if (this.session !== s || this.screen) return;
      if (!n) {
        this.hud.tally(null);
        s.pause(false);
        if (s.game.players[s.game.turn].human || s.game.phase === 'ready')
          this.controls.arm(
            s.game.phase === 'ready' ? s.game.server : s.game.turn,
          );
        return;
      }
      this.hud.tally(String(n--));
      this.sound.tick();
      setTimeout(tick, 420);
    };
    tick();
  }
  leave() {
    const drill = this.session && !this.session.setup.kind;
    this.show(drill ? 'training' : 'home');
  }

  // ---------------------------------------------------------------------------- results
  finishMatch(r) {
    const { setup } = this.session;
    const { save } = this;
    const solo = setup.kind !== 'versus';
    const gain = [];
    let fresh = [false, false, false];
    const before = new Set(solo ? this.unlockedIds() : []);
    if (solo) {
      const t = save.data.stats;
      t.matches++;
      if (r.won) t.won++;
      t.points += r.points[0] + r.points[1];
      t.pointsWon += r.points[0];
      for (const k of [
        'hits',
        'perfect',
        'winners',
        'nicks',
        'dives',
        'volleys',
      ])
        t[k] += r[k];
      t.longest = Math.max(t.longest, r.longest);
      t.metres += r.distance;
      t.minutes += r.seconds / 60;
      const tier = Math.max(
        0,
        TIERS.findIndex((x) => x.venue === setup.rival.venue),
      );
      gain.push(
        r.won
          ? ['Match won', 20 + tier * 8]
          : ['Points fought for', 4 + r.points[0]],
      );
      if (setup.kind === 'ladder') {
        ({ fresh } = save.settle(setup.rival.id, r.stars, r.won));
        const n = fresh.filter(Boolean).length;
        if (n) gain.push([n === 1 ? 'New star' : `${n} new stars`, n * 20]);
      }
      if (r.perfect) gain.push(['Perfect shots', Math.min(20, r.perfect)]);
      if (r.nicks) gain.push(['Nicks', r.nicks * 5]);
      save.earn(gain.reduce((n, [, v]) => n + v, 0));
    }
    const unlocked = solo
      ? [...RACKETS, ...KITS].filter(
          (i) =>
            i.unlock &&
            !before.has(i.id) &&
            save.stars(i.unlock.rival) >= i.unlock.stars,
        )
      : [];
    this.controls.setMode('menu');
    this.show('result', { r, setup, gain, fresh, unlocked });
    if (solo) this.award(r);
    const champion =
      setup.kind === 'ladder' && setup.rival.id === 'zara' && fresh[0];
    if (champion)
      setTimeout(
        () =>
          this.toast('World number one. The whole club is on its feet.', 7000),
        1200,
      );
  }
  unlockedIds() {
    return [...RACKETS, ...KITS]
      .filter(
        (i) => i.unlock && this.save.stars(i.unlock.rival) >= i.unlock.stars,
      )
      .map((i) => i.id);
  }
  finishDrill(drill, out) {
    const d = (this.save.data.drills[drill.id] ||= { best: 0 });
    const had = medalFor(drill, d.best);
    const record = out.score > d.best;
    d.best = Math.max(d.best, out.score);
    const now = medalFor(drill, d.best);
    const gain =
      now > had
        ? [[now - had > 1 ? 'New medals' : 'New medal', (now - had) * 25]]
        : out.score
          ? [['Practice', 3]]
          : [];
    this.save.earn(gain.reduce((n, [, v]) => n + v, 0));
    this.show('drillResult', { drill, out, best: d.best, gain, record });
    this.award();
  }
  finishDaily(day, out, practice) {
    const d = this.save.data.daily;
    if (!practice && d.day !== day) {
      Object.assign(d, {
        streak: nextStreak(d, day),
        day,
        score: out.score,
        marks: out.marks,
        best: Math.max(d.best, out.score),
        played: d.played + 1,
      });
      this.save.earn(10 + out.score);
      this.toast(`${10 + out.score} dots for today’s ten`);
    } else if (practice) this.toast(`Practice: ${out.score} of 30`);
    this.show('daily');
    this.sound.applause(0.3 + out.score / 45, 0.6);
    this.award();
  }
  award(r) {
    const { save } = this;
    const state = {
      stats: save.data.stats,
      daily: save.data.daily,
      totalStars: save.totalStars,
      beaten: (id) => save.beaten(id),
      goldDrills: DRILLS.every(
        (d) => medalFor(d, save.data.drills[d.id]?.best || 0) === 3,
      ),
    };
    newlyEarned(state, save.data.achievements, r).forEach((a, i) => {
      save.data.achievements[a.id] = Date.now();
      setTimeout(
        () => {
          this.toast(`Achievement: ${a.name}`);
          this.sound.star(2);
        },
        1800 + i * 1300,
      );
    });
    save.write();
  }
}

const app = new App();
if (typeof __TEST__ !== 'undefined' && __TEST__) globalThis.app = app;
app.boot();
