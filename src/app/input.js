// Fingers, mice, keys and pads, all speaking the same swipe language.
import { StickFlick, SwipeTracker } from '../core/swipe.js';
import { clamp } from '../core/court.js';
import { HALVES } from './keys.js';

const ARROWS = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};
const SWIPES = {
  swipeUp: [0, -1],
  swipeDown: [0, 1],
  swipeLeft: [-1, 0],
  swipeRight: [1, 0],
};
const SHOTS = ['drive', 'drop', 'lob', 'boast', 'kill'];
/** How far from straight ahead a held direction points, in degrees. */
const AIM = 37;
const PAD_SHOTS = { 0: 'drive', 1: 'drop', 2: 'boast', 3: 'lob', 7: 'kill' };
/** How long a shot key waits for a direction pressed at almost the same time, in ms. */
const TOGETHER = 60;
/** A direction let go sooner than this, with no shot, was a shot of its own. */
const TAP = 260;
const now = () => performance.now();

export class Controls {
  /**
   * `on` receives: gesture(seat, swipe), shot(seat, {type, x}), preview(seat, swipe),
   * trail(seat, points, state), stick(seat, stick), focus, let, pause, device(kind),
   * and in menus nav(dx, dy), accept, back.
   */
  constructor(surface, settings, on) {
    this.surface = surface;
    this.settings = settings;
    this.on = on;
    this.mode = 'menu';
    this.device = null;
    this.keys = new Set();
    this.fingers = new Map();
    this.armed = [false, false];
    this.pads = new Map();
    this.assign(['all', null]);
    this.free = { tracker: new SwipeTracker(), rest: 0, x: 0, y: 0, t: 0 };
    const opt = { passive: false };
    surface.addEventListener('pointerdown', (e) => this.down(e), opt);
    addEventListener('pointermove', (e) => this.move(e), opt);
    addEventListener('pointerup', (e) => this.up(e));
    addEventListener('pointercancel', (e) => this.up(e, true));
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => this.keyDown(e));
    addEventListener('keyup', (e) => this.keyUp(e));
    addEventListener('blur', () => this.release());
  }
  /**
   * Who plays with what: 'all' for one player with everything, or for each of two
   * 'left' or 'right' (half a keyboard), 'mouse', 'pad0', 'pad1' or 'touch'.
   */
  assign(seats) {
    this.seats = seats;
    this.release();
  }
  seatOf(kind) {
    if (this.seats[0] !== 'all') return this.seats.indexOf(kind);
    return kind === 'mouse' && this.settings.mouse === 'off' ? -1 : 0;
  }
  /** Everyone playing on the keyboard, and which keys are theirs. */
  get typists() {
    if (this.seats[0] === 'all') return [{ seat: 0, keys: this.settings.keys }];
    return this.seats.flatMap((kind, seat) =>
      HALVES[kind] ? [{ seat, keys: HALVES[kind] }] : [],
    );
  }
  /** Left and right Shift are one key unless two people are sharing the keyboard. */
  code(e) {
    return this.seats[0] === 'all' && e.code === 'ShiftRight'
      ? 'ShiftLeft'
      : e.code;
  }
  release() {
    this.keys.clear();
    for (const f of this.fingers.values()) {
      this.on.trail?.(f.seat, null, 'cancel');
      if (f.stick) this.on.stick?.(f.seat, null);
    }
    this.fingers.clear();
    for (const c of this.chords || []) clearTimeout(c?.timer);
    this.chords = [null, null];
    for (const a of this.aims || []) if (a) this.on.preview?.(a.seat, null);
    this.aims = [null, null];
  }
  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.release();
  }
  /** The ball is coming to this player: listen for a fresh swipe. */
  arm(seat) {
    this.armed[seat] = true;
    for (const f of this.fingers.values())
      if (f.seat === seat && f.tracker && f.spent) {
        f.spent = false;
        f.tracker.start(f.x, f.y, now());
      }
  }
  using(kind) {
    if (this.device === kind) return;
    this.device = kind;
    this.on.device?.(kind);
  }
  unit(touch) {
    const size = touch
      ? clamp(Math.min(innerWidth, innerHeight) * 0.33, 84, 180)
      : 150;
    return size / this.settings.swipeSize;
  }

  // -------------------------------------------------------------------- pointers
  down(e) {
    // Buttons over the court keep their own presses: capturing the pointer here would
    // send the click to the court instead.
    if (this.mode !== 'play' || e.target.closest?.('button')) return;
    const touch = e.pointerType !== 'mouse';
    this.using(touch ? 'touch' : 'keys');
    e.preventDefault();
    if (document.activeElement && document.activeElement !== document.body)
      document.activeElement.blur();
    let seat = this.seatOf(touch ? 'touch' : 'mouse');
    if (touch && this.seats[0] === 'touch' && this.seats[1] === 'touch')
      seat = e.clientX < innerWidth / 2 ? 0 : 1;
    if (seat < 0) return;
    if (!touch && e.button === 2) {
      this.on.focus(seat);
      return;
    }
    if (e.button > 0) return;
    const f = { seat, x: e.clientX, y: e.clientY, touch, spent: false };
    const left =
      this.settings.hand === 'left'
        ? e.clientX > innerWidth * 0.58
        : e.clientX < innerWidth * 0.42;
    const taken = [...this.fingers.values()].some(
      (o) => o.stick && o.seat === seat,
    );
    if (
      touch &&
      this.settings.footwork !== 'auto' &&
      this.seats[0] === 'all' &&
      left &&
      !taken
    ) {
      f.stick = { ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
      this.on.stick?.(seat, f.stick);
    } else {
      f.tracker = new SwipeTracker({ unit: this.unit(touch) });
      f.tracker.start(e.clientX, e.clientY, now());
      this.on.trail?.(seat, f.tracker.points, 'start');
    }
    this.fingers.set(e.pointerId, f);
    try {
      this.surface.setPointerCapture(e.pointerId);
    } catch {}
  }
  move(e) {
    if (this.mode !== 'play') return;
    const f = this.fingers.get(e.pointerId);
    if (!f) {
      if (
        e.pointerType === 'mouse' &&
        this.settings.mouse === 'free' &&
        !e.buttons
      )
        this.freeFlick(e);
      return;
    }
    e.preventDefault();
    if (f.stick) {
      const reach = 58;
      let dx = (e.clientX - f.stick.ox) / reach;
      let dy = (e.clientY - f.stick.oy) / reach;
      const m = Math.hypot(dx, dy);
      if (m > 1) {
        // The base trails the thumb, so changing direction is instant.
        f.stick.ox += (dx - dx / m) * reach;
        f.stick.oy += (dy - dy / m) * reach;
        dx /= m;
        dy /= m;
      }
      Object.assign(f.stick, { x: m < 0.16 ? 0 : dx, y: m < 0.16 ? 0 : dy });
      this.on.stick?.(f.seat, f.stick);
      return;
    }
    const base = now() - e.timeStamp;
    const list = e.getCoalescedEvents?.() || [];
    for (const c of list.length ? list : [e]) {
      f.x = c.clientX;
      f.y = c.clientY;
      if (f.spent) continue;
      const t = (c.timeStamp || e.timeStamp) + base;
      if (f.tracker.move(c.clientX, c.clientY, t)) {
        this.fire(f, f.tracker.finish());
        break;
      }
    }
    if (!f.spent) {
      this.on.trail?.(f.seat, f.tracker.points, 'move');
      this.on.preview?.(f.seat, f.tracker.read());
    }
  }
  up(e, cancelled = false) {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    this.fingers.delete(e.pointerId);
    if (f.stick) {
      this.on.stick?.(f.seat, null);
      return;
    }
    if (f.spent) return;
    const read = cancelled ? null : f.tracker.finish();
    if (read) this.fire(f, read);
    else this.on.trail?.(f.seat, null, 'cancel');
    this.on.preview?.(f.seat, null);
  }
  fire(f, read) {
    f.spent = true;
    this.on.preview?.(f.seat, null);
    if (!read) return;
    this.on.trail?.(f.seat, f.tracker.points, 'done');
    this.on.gesture(f.seat, read);
  }
  /** Optional on a computer: flick the mouse without holding a button. */
  freeFlick(e) {
    const seat = this.seatOf('mouse');
    const f = this.free;
    const t = now();
    const dt = Math.max(1, t - f.t);
    const speed =
      (Math.hypot(e.clientX - f.x, e.clientY - f.y) / this.unit(false) / dt) *
      1000;
    const [px, py, pt] = [f.x, f.y, f.t];
    Object.assign(f, { x: e.clientX, y: e.clientY, t });
    if (seat < 0 || !this.armed[seat]) return;
    if (!f.tracker.active) {
      if (dt < 60 && speed > 3.2 && t > f.rest) f.tracker.start(px, py, pt);
      return;
    }
    if (t - pt > 90) {
      f.tracker.reset();
      this.on.trail?.(seat, null, 'cancel');
      return;
    }
    f.tracker.unit = this.unit(false);
    const done = f.tracker.move(e.clientX, e.clientY, t);
    const read = f.tracker.read();
    this.on.trail?.(seat, f.tracker.points, 'move');
    this.on.preview?.(seat, read);
    if (done || (read && read.length > 1.15)) {
      this.on.trail?.(seat, f.tracker.points, 'done');
      f.tracker.reset();
      f.rest = t + 260;
      this.armed[seat] = false;
      this.on.preview?.(seat, null);
      this.on.gesture(seat, read);
    }
  }

  // ------------------------------------------------------------------------ keys
  keyDown(e) {
    const typing =
      /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) &&
      e.target.type !== 'range' &&
      e.target.type !== 'checkbox';
    if (this.capture) {
      e.preventDefault();
      this.capture(e.code);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.mode === 'menu') {
      if (e.code === 'Escape') {
        e.preventDefault();
        this.on.back();
      } else if (ARROWS[e.code] && !typing) {
        const [dx, dy] = ARROWS[e.code];
        if (e.target.type === 'range' && dx) return;
        e.preventDefault();
        this.using('keys');
        this.on.nav(dx, dy);
      }
      return;
    }
    if (typing) return;
    const code = this.code(e);
    if (code === 'Escape' || code === this.settings.keys.pause) {
      e.preventDefault();
      if (!e.repeat) this.on.pause();
      return;
    }
    for (const { seat, keys } of this.typists) {
      const what = Object.keys(keys).find((k) => keys[k] === code);
      if (!what) continue;
      e.preventDefault();
      this.using('keys');
      if (e.repeat || this.keys.has(code)) return;
      this.keys.add(code);
      if (what === 'swipeLeft' || what === 'swipeRight')
        this.point(seat, code, keys);
      else if (SWIPES[what]) this.press(seat, SWIPES[what][1], keys);
      else if (SHOTS.includes(what)) {
        if (this.aims[seat]) this.aims[seat].used = true;
        this.on.shot(seat, { type: what, x: this.aim(keys) || undefined });
        this.showAim(seat, keys);
      } else if (what === 'focus') this.on.focus(seat);
      else if (what === 'let') this.on.let(seat);
      return;
    }
  }
  keyUp(e) {
    const code = this.code(e);
    this.keys.delete(code);
    for (const { seat, keys } of this.typists) {
      if (code !== keys.swipeLeft && code !== keys.swipeRight) continue;
      const a = this.aims[seat];
      if (a?.code === code) {
        this.aims[seat] = null;
        // Let go at once without a shot: into the near side wall, or across court.
        if (!a.used && now() - a.at < TAP)
          this.play(seat, { x: a.x, y: 0, at: a.at });
      }
      this.showAim(seat, keys);
    }
  }
  /** A direction is held to aim with, so nothing is hit until something else happens. */
  point(seat, code, keys) {
    const x = this.aim(keys);
    const waiting = this.chords[seat];
    this.aims[seat] = { seat, code, x, at: now(), used: !!waiting || !x };
    if (waiting) this.playChord(seat);
    else this.showAim(seat, keys);
  }
  /** Up or down. If a direction is held it goes that way, if not it waits a moment for one. */
  press(seat, y, keys) {
    clearTimeout(this.chords[seat]?.timer);
    const c = { y, keys, at: now(), hard: this.keys.has(keys.hard) };
    this.chords[seat] = c;
    if (this.aim(keys)) this.playChord(seat);
    else c.timer = setTimeout(() => this.playChord(seat), TOGETHER);
  }
  /** Which way the held keys point: -1, 1, or 0 for neither or both. */
  aim(keys) {
    const l = this.keys.has(keys.left) || this.keys.has(keys.swipeLeft);
    const r = this.keys.has(keys.right) || this.keys.has(keys.swipeRight);
    return r - l;
  }
  /** Mark where the ball would go for as long as a direction is held. */
  showAim(seat, keys) {
    const x = this.aim(keys);
    this.on.preview?.(
      seat,
      x ? { angle: x * AIM, power: 0.66, scoop: false, length: 1 } : null,
    );
  }
  playChord(seat) {
    const c = this.chords[seat];
    this.chords[seat] = null;
    if (!c) return;
    clearTimeout(c.timer);
    if (this.aims[seat]) this.aims[seat].used = true;
    c.hard ||= this.keys.has(c.keys.hard);
    this.play(seat, { ...c, x: this.aim(c.keys) });
    this.showAim(seat, c.keys);
  }
  /** Turn keys into the swipe they stand for. */
  play(seat, { x, y, hard, at }) {
    if (this.mode !== 'play' || (!x && !y)) return;
    const up = y < 0;
    const gesture = {
      angle: up ? x * AIM : (Math.atan2(x, -y) * 180) / Math.PI,
      power: y > 0 ? (hard ? 1 : 0.3) : 0.66,
      scoop: up && !!hard,
      length: 1,
      ago: (now() - at) / 1000,
    };
    this.on.trail?.(seat, gesture, 'key');
    this.on.gesture(seat, gesture);
  }

  // ------------------------------------------------------------------------ pads
  poll(t) {
    let pads = [];
    try {
      pads = navigator.getGamepads?.() || [];
    } catch {
      // Some embedding pages forbid gamepads outright.
    }
    const out = [];
    for (const pad of pads) {
      if (!pad?.connected || pad.mapping !== 'standard') continue;
      const slot = out.length;
      let s = this.pads.get(pad.index);
      if (!s)
        this.pads.set(
          pad.index,
          (s = { was: [], flick: new StickFlick(), next: 0 }),
        );
      const [lx, ly, rx, ry] = pad.axes;
      const press = pad.buttons.map((b) => b.pressed);
      const hit = (i) => press[i] && !s.was[i];
      const busy =
        press.some(Boolean) ||
        Math.hypot(lx, ly) > 0.4 ||
        Math.hypot(rx, ry) > 0.4;
      if (busy) this.using('pad');
      const seat =
        this.seats[0] === 'all' ? 0 : this.seats.indexOf(`pad${slot}`);
      if (this.mode === 'menu') {
        const dx =
          Math.abs(lx) > 0.55
            ? Math.sign(lx)
            : press[14]
              ? -1
              : press[15]
                ? 1
                : 0;
        const dy =
          Math.abs(ly) > 0.55
            ? Math.sign(ly)
            : press[12]
              ? -1
              : press[13]
                ? 1
                : 0;
        if (!dx && !dy) s.next = 0;
        else if (t > s.next) {
          this.on.nav(
            Math.abs(lx) > Math.abs(ly) || !dy ? dx : 0,
            Math.abs(lx) > Math.abs(ly) || !dy ? 0 : dy,
          );
          s.next = t + (s.next ? 150 : 380);
        }
        if (hit(0)) this.on.accept();
        if (hit(1)) this.on.back();
        if (hit(9)) this.on.start?.();
      } else if (seat >= 0) {
        const g = s.flick.sample(rx, ry, t);
        if (g) {
          this.on.trail?.(seat, g, 'key');
          this.on.gesture(seat, g);
        }
        for (const [i, type] of Object.entries(PAD_SHOTS))
          if (hit(+i))
            this.on.shot(seat, {
              type,
              x:
                press[14] || lx < -0.6
                  ? -1
                  : press[15] || lx > 0.6
                    ? 1
                    : undefined,
            });
        if (hit(4) || hit(6)) this.on.focus(seat);
        if (hit(5)) this.on.let(seat);
        if (hit(9)) this.on.pause();
      }
      s.was = press;
      out.push({ seat, x: lx, y: ly, pad });
    }
    this.live = out;
    return out;
  }
  /** Movement for each seat this frame. */
  sample() {
    const inputs = [
      { x: 0, z: 0 },
      { x: 0, z: 0 },
    ];
    if (this.seats[0] === 'all') {
      const k = this.settings.keys;
      const on = (c) => (this.keys.has(c) ? 1 : 0);
      inputs[0].x += on(k.right) - on(k.left);
      inputs[0].z += on(k.down) - on(k.up);
    }
    for (const f of this.fingers.values())
      if (f.stick) {
        inputs[f.seat].x += f.stick.x;
        inputs[f.seat].z += f.stick.y;
      }
    for (const p of this.live || [])
      if (p.seat >= 0) {
        const m = Math.hypot(p.x, p.y);
        if (m < 0.22) continue;
        const k = (Math.min(1, m) - 0.22) / 0.78 / m;
        inputs[p.seat].x += p.x * k;
        inputs[p.seat].z += p.y * k;
      }
    return inputs;
  }
  rumble(seat, strong, ms) {
    if (!this.settings.rumble) return;
    for (const p of this.live || [])
      if (p.seat === seat)
        p.pad.vibrationActuator
          ?.playEffect?.('dual-rumble', {
            duration: ms,
            strongMagnitude: strong,
            weakMagnitude: strong * 0.6,
          })
          .catch(() => {});
  }
  get padCount() {
    return (this.live || []).length;
  }
}
