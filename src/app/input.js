// Fingers, mice, keys and pads, all speaking the same swipe language.
import { StickFlick, SwipeTracker } from '../core/swipe.js';
import { clamp } from '../core/court.js';

const ARROWS = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};
const PAD_SHOTS = { 0: 'drive', 1: 'drop', 2: 'boast', 3: 'lob', 7: 'kill' };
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
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.release());
  }
  /** Who plays with what: 'all', 'keys', 'pad0', 'pad1' or 'touch' for each seat. */
  assign(seats) {
    this.seats = seats;
    this.release();
  }
  seatOf(kind) {
    if (this.seats[0] === 'all') return 0;
    return this.seats.indexOf(kind);
  }
  release() {
    this.keys.clear();
    for (const f of this.fingers.values()) {
      this.on.trail?.(f.seat, null, 'cancel');
      if (f.stick) this.on.stick?.(f.seat, null);
    }
    this.fingers.clear();
    clearTimeout(this.chordTimer);
    this.chord = null;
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
    let seat = this.seatOf(touch ? 'touch' : 'keys');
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
    const seat = this.seatOf('keys');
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
    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      if (!e.repeat) this.on.pause();
      return;
    }
    const seat = this.seatOf('keys');
    if (seat < 0) return;
    this.using('keys');
    const k = this.settings.keys;
    const mine = Object.values(k).includes(e.code) || ARROWS[e.code];
    if (mine) e.preventDefault();
    if (e.repeat || this.keys.has(e.code)) return;
    this.keys.add(e.code);
    if (ARROWS[e.code]) {
      // Wait a moment for a second arrow, so up and left can be one swipe.
      this.chord ||= { x: 0, y: 0, soft: false };
      this.chord.x += ARROWS[e.code][0];
      this.chord.y += ARROWS[e.code][1];
      this.chord.soft ||= e.shiftKey;
      clearTimeout(this.chordTimer);
      this.chordTimer = setTimeout(() => this.playChord(seat), 48);
      return;
    }
    const shot = ['drive', 'drop', 'lob', 'boast', 'kill'].find(
      (s) => k[s] === e.code,
    );
    if (shot) this.on.shot(seat, { type: shot, x: this.aim() });
    else if (e.code === k.focus) this.on.focus(seat);
    else if (e.code === k.let) this.on.let(seat);
  }
  aim() {
    const k = this.settings.keys;
    const l = this.keys.has(k.left) || this.keys.has('ArrowLeft');
    const r = this.keys.has(k.right) || this.keys.has('ArrowRight');
    return l === r ? undefined : l ? -1 : 1;
  }
  playChord(seat) {
    const c = this.chord;
    this.chord = null;
    if (!c || this.mode !== 'play' || (!c.x && !c.y)) return;
    const up = c.y < 0;
    const gesture = {
      angle: (Math.atan2(c.x * (up ? 0.75 : 1), -c.y) * 180) / Math.PI,
      power: c.y > 0 ? (c.soft ? 1 : 0.3) : 0.66,
      scoop: up && c.soft,
      length: 1,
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
    const keySeat = this.seatOf('keys');
    if (keySeat >= 0) {
      const k = this.settings.keys;
      const on = (c) => (this.keys.has(c) ? 1 : 0);
      inputs[keySeat].x += on(k.right) - on(k.left);
      inputs[keySeat].z += on(k.down) - on(k.up);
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
/** Readable names for keys, for settings and hints. */
export function keyName(code) {
  return (
    {
      Space: 'Space',
      ArrowUp: '↑',
      ArrowDown: '↓',
      ArrowLeft: '←',
      ArrowRight: '→',
      ShiftLeft: 'Shift',
      ShiftRight: 'Shift',
      Escape: 'Esc',
      Enter: 'Enter',
    }[code] ||
    code
      .replace(/^Key|^Digit/, '')
      .replace(/^Numpad/, 'Num ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
  );
}
