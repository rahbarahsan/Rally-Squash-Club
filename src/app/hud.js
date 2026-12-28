// What sits over the court during play: score, focus, captions, the referee and
// the trace of each swipe.
import { clamp, lerp } from '../core/court.js';
import { ICONS, h, squash, svg } from './dom.js';
import { keyName } from './input.js';

const YOU = '#d5fa68';
const RIVAL = '#ff8f72';
const GRADES = {
  perfect: ['Perfect', 'perfect'],
  early: ['Early', 'off'],
  late: ['Late', 'off'],
  stretch: ['Full stretch', 'off'],
  wait: ['Wait for it', 'quiet'],
};

export class Hud {
  constructor(root, { onPause, onFocus, onLet }) {
    this.root = root;
    const row = (who) => {
      const r = {};
      r.el = h(
        `div.row.${who}`,
        {},
        h(
          'div.line',
          {},
          (r.serve = h('i.serve', { 'aria-hidden': 'true' })),
          (r.name = h('span.name')),
          (r.games = h('span.games')),
          (r.score = h('b.score', {}, '0')),
        ),
        h('div.stamina', { 'aria-hidden': 'true' }, (r.bar = h('i'))),
      );
      return r;
    };
    this.rows = [row('you'), row('rival')];
    this.board = h(
      'div.board',
      { role: 'status', 'aria-label': 'Score' },
      this.rows.map((r) => r.el),
      (this.tag = h('div.tag')),
    );
    this.drill = h(
      'div.board.drill',
      { hidden: true },
      (this.drillName = h('div.name')),
      (this.drillScore = h('b.score', {}, '0')),
      (this.drillDots = h('div.balls')),
    );
    this.pause = h(
      'button.round.pause',
      { 'aria-label': 'Pause', onclick: onPause },
      svg(ICONS.pause, 26),
    );
    this.focusers = [0, 1].map((id) =>
      h(
        `button.focus.seat${id}`,
        { 'aria-label': 'Use focus', onclick: () => onFocus(id), tabIndex: -1 },
        h('span.two', {}, h('i'), h('i')),
        h('small', {}, 'Focus'),
      ),
    );
    this.let = h(
      'button.let',
      { hidden: true, onclick: () => onLet(this.letFor ?? 0), tabIndex: -1 },
      'Ask for a let',
      (this.letKey = h('kbd')),
    );
    this.caption = h('div.caption', { 'aria-live': 'polite' });
    this.ref = h(
      'div.ref',
      { hidden: true, role: 'status' },
      (this.refCall = h('b')),
      (this.refWhy = h('span')),
    );
    this.call = h(
      'div.callout',
      { hidden: true, 'aria-live': 'polite' },
      (this.callBig = h('b')),
      (this.callSmall = h('span')),
    );
    this.grade = [0, 1].map(() => h('div.grade'));
    this.hint = h('div.hint', { hidden: true });
    this.count = h('div.count', { hidden: true });
    this.canvas = h('canvas.trails', { 'aria-hidden': 'true' });
    this.g = this.canvas.getContext('2d');
    this.el = h(
      'div.hud',
      { hidden: true },
      this.canvas,
      this.board,
      this.drill,
      this.pause,
      this.focusers,
      this.let,
      this.caption,
      this.ref,
      this.call,
      this.grade,
      this.hint,
      this.count,
    );
    root.append(this.el);
    this.trails = [];
    this.sticks = [null, null];
    this.seen = {};
    addEventListener('resize', () => this.fit());
  }
  fit() {
    const r = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = innerWidth * r;
    this.canvas.height = innerHeight * r;
    this.ratio = r;
  }
  open({ names, drill, solo, seats = 1, device, keys, layout }) {
    this.el.hidden = false;
    this.el.dataset.layout = layout || 'play';
    this.fit();
    this.board.hidden = !!drill;
    this.drill.hidden = !drill;
    if (drill) this.drillName.textContent = drill;
    this.rows.forEach((r, i) => {
      r.name.textContent = names?.[i] || '';
      r.el.hidden = solo && i === 1;
    });
    this.focusers.forEach((b, i) => (b.hidden = i >= seats));
    this.setDevice(device, keys);
    this.clear();
  }
  close() {
    this.el.hidden = true;
    this.clear();
  }
  clear() {
    this.trails = [];
    this.sticks = [null, null];
    this.seen = {};
    this.caption.replaceChildren();
    for (const e of [this.ref, this.call, this.hint, this.let, this.count])
      e.hidden = true;
    for (const g of this.grade) g.className = 'grade';
    this.tag.textContent = '';
  }
  setDevice(device, keys) {
    this.el.dataset.device = device || 'touch';
    const pad = device === 'pad';
    this.letKey.textContent =
      device === 'touch' ? '' : pad ? 'RB' : keyName(keys?.let || 'KeyE');
    this.focusers.forEach(
      (b) =>
        (b.querySelector('small').textContent =
          device === 'touch'
            ? 'Focus'
            : pad
              ? 'LB'
              : keyName(keys?.focus || 'Space')),
    );
  }
  /** Points, games won and who serves. The changed digit squashes. */
  score(score, games, server, need = 1) {
    this.rows.forEach((r, i) => {
      const text = String(score[i]);
      if (r.score.textContent !== text) {
        r.score.textContent = text;
        if (score[i]) squash(r.score);
      }
      r.serve.classList.toggle('on', server === i);
      r.games.replaceChildren(
        ...(need > 1
          ? Array.from({ length: need }, (_, k) =>
              h(`i${k < games[i] ? '.won' : ''}`),
            )
          : []),
      );
    });
  }
  note(text) {
    if (this.tag.textContent !== text) this.tag.textContent = text;
  }
  vitals(players) {
    players.forEach((p, i) => {
      const key = `s${i}`;
      const v = Math.round(p.stamina * 50) / 50;
      if (this.seen[key] !== v) {
        this.seen[key] = v;
        this.rows[i].bar.style.transform = `scaleX(${v})`;
        this.rows[i].bar.classList.toggle('low', v < 0.35);
      }
      const b = this.focusers[i];
      if (b.hidden) return;
      const f = Math.round(p.focus * 40) / 40;
      if (this.seen[`f${i}`] !== f) {
        this.seen[`f${i}`] = f;
        const [one, two] = b.firstChild.children;
        one.style.setProperty('--fill', clamp(f * 2, 0, 1));
        two.style.setProperty('--fill', clamp(f * 2 - 1, 0, 1));
        one.classList.toggle('ready', f >= 0.5);
        two.classList.toggle('ready', f >= 1);
        b.classList.toggle('full', f >= 1);
        b.disabled = f < 1;
      }
      b.classList.toggle('live', p.focusTime > 0);
    });
  }
  showGrade(seat, grade, at, streak = 0) {
    const g = GRADES[grade];
    if (!g) return;
    const el = this.grade[seat];
    el.textContent =
      grade === 'perfect' && streak > 1 ? `Perfect × ${streak}` : g[0];
    el.className = 'grade';
    void el.offsetWidth;
    el.className = `grade show ${g[1]}`;
    el.style.left = `${clamp(at.x, 70, innerWidth - 70)}px`;
    el.style.top = `${clamp(at.y, 90, innerHeight - 60)}px`;
  }
  /** A word at a spot on the court, for drills. */
  pop(text, at, tone = 'perfect') {
    const el = this.grade[1];
    el.textContent = text;
    el.className = 'grade';
    void el.offsetWidth;
    el.className = `grade show ${tone}`;
    el.style.left = `${clamp(at.x, 80, innerWidth - 80)}px`;
    el.style.top = `${clamp(at.y, 100, innerHeight - 60)}px`;
  }
  /** The drama line. A second line lands on the first and flattens it. */
  drama(text, tone = 'doubt') {
    clearTimeout(this.captionTimer);
    this.caption.replaceChildren(h(`p.${tone}`, {}, text));
    this.captionTimer = setTimeout(() => this.caption.replaceChildren(), 2600);
  }
  dramaBack(text) {
    clearTimeout(this.captionTimer);
    this.caption.querySelectorAll('p').forEach((p) => p.classList.add('flat'));
    this.caption.append(h('p.back', {}, text));
    this.captionTimer = setTimeout(() => this.caption.replaceChildren(), 1900);
  }
  referee(call, why) {
    this.refCall.textContent = call;
    this.refWhy.textContent = why;
    this.ref.hidden = false;
    this.ref.dataset.call = call;
    squash(this.refCall);
    clearTimeout(this.refTimer);
    this.refTimer = setTimeout(() => (this.ref.hidden = true), 2400);
  }
  announce(big, small, { hold = 1500, tone = '' } = {}) {
    this.callBig.textContent = big;
    this.callSmall.textContent = small || '';
    this.call.className = `callout ${tone}`;
    this.call.hidden = false;
    squash(this.callBig, 140);
    clearTimeout(this.callTimer);
    if (hold)
      this.callTimer = setTimeout(() => (this.call.hidden = true), hold);
  }
  hush() {
    this.call.hidden = true;
  }
  offerLet(seat, on) {
    this.letFor = seat;
    this.let.hidden = !on;
  }
  /** `swipe` is an angle for the little demonstrating arrow, if there is one. */
  showHint(text, swipe) {
    if (!text) {
      this.hint.hidden = true;
      return;
    }
    if (this.hint.dataset.text === text && !this.hint.hidden) return;
    this.hint.dataset.text = text;
    this.hint.replaceChildren(
      ...(swipe ? [swipeGlyph(swipe)] : []),
      h('span', {}, text),
    );
    this.hint.hidden = false;
  }
  tally(text) {
    this.count.hidden = !text;
    if (text && this.count.textContent !== text) {
      this.count.textContent = text;
      squash(this.count, 130);
    }
  }
  drillState(score, marks, total) {
    if (this.drillScore.textContent !== String(score)) {
      this.drillScore.textContent = score;
      squash(this.drillScore);
    }
    this.drillDots.replaceChildren(
      ...Array.from({ length: total }, (_, i) =>
        h('i', { class: marks[i] === undefined ? '' : `m${marks[i]}` }),
      ),
    );
  }

  // ------------------------------------------------------------------ swipe traces
  trail(seat, points, state) {
    if (state === 'key') {
      // Keys and pads have no path, so sketch the swipe they stand for.
      const a = (points.angle * Math.PI) / 180;
      const [cx, cy] = [innerWidth * (seat ? 0.62 : 0.5), innerHeight * 0.8];
      const l = 46 + 70 * points.power;
      const t = performance.now();
      const path = [];
      for (let i = 0; i <= 8; i++) {
        const k = i / 8;
        const dip = points.scoop ? Math.sin(k * Math.PI) * 34 : 0;
        path.push({
          x: cx + Math.sin(a) * l * (k - 0.5) * 2,
          y: cy - Math.cos(a) * l * (k - 0.5) * 2 + dip,
          t,
        });
      }
      this.trails.push({ seat, points: path, done: t, grow: t });
      return;
    }
    const live = this.trails.find((x) => x.seat === seat && !x.done);
    if (state === 'cancel') {
      if (live) live.done = performance.now() - 200;
      return;
    }
    if (!live) this.trails.push({ seat, points: [...(points || [])], done: 0 });
    else if (points) live.points = [...points];
    if (state === 'done') {
      const t = this.trails.find((x) => x.seat === seat && !x.done);
      if (t) t.done = performance.now();
    }
  }
  stick(seat, s) {
    this.sticks[seat] = s ? { ...s } : null;
  }
  paint() {
    const { g } = this;
    if (!this.trails.length && !this.sticks[0] && !this.sticks[1] && this.blank)
      return;
    const t = performance.now();
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    g.clearRect(0, 0, innerWidth, innerHeight);
    g.lineCap = g.lineJoin = 'round';
    this.trails = this.trails.filter((x) => !x.done || t - x.done < 420);
    for (const x of this.trails) {
      const fade = x.done ? 1 - (t - x.done) / 420 : 1;
      let p = x.points;
      if (x.grow)
        p = p.slice(0, Math.max(2, Math.ceil(((t - x.grow) / 110) * p.length)));
      if (p.length < 2) continue;
      g.strokeStyle = x.seat ? RIVAL : YOU;
      const n = p.length;
      for (let i = 1; i < n; i++) {
        const k = i / (n - 1);
        g.globalAlpha = fade * lerp(0.12, 0.95, k);
        g.lineWidth = lerp(3, 15, k) * lerp(0.4, 1, fade);
        g.beginPath();
        g.moveTo(p[i - 1].x, p[i - 1].y);
        g.lineTo(p[i].x, p[i].y);
        g.stroke();
      }
      g.globalAlpha = fade;
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(p[n - 1].x, p[n - 1].y, 5 * fade + 1, 0, 7);
      g.fill();
    }
    this.sticks.forEach((s, i) => {
      if (!s) return;
      g.globalAlpha = 0.5;
      g.strokeStyle = '#fff';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(s.ox, s.oy, 58, 0, 7);
      g.stroke();
      g.globalAlpha = 0.9;
      g.fillStyle = i ? RIVAL : YOU;
      g.beginPath();
      g.arc(s.ox + s.x * 40, s.oy + s.y * 40, 25, 0, 7);
      g.fill();
    });
    g.globalAlpha = 1;
    this.blank = !this.trails.length && !this.sticks[0] && !this.sticks[1];
  }
}

/** A looping sketch of one swipe: 'up', 'down', 'side', 'scoop', 'angle' or 'chop'. */
export function swipeGlyph(kind, size = 54) {
  const path = {
    up: 'M32 52 C31 38 32 26 32 12',
    slow: 'M32 52 C31 38 32 26 32 12',
    down: 'M32 12 C33 26 32 38 32 52',
    chop: 'M32 10 L32 54',
    side: 'M52 34 C38 31 26 32 12 33',
    angle: 'M44 52 C40 38 32 24 20 13',
    scoop: 'M20 20 C20 56 40 58 44 12',
  }[kind];
  const t = document.createElement('template');
  t.innerHTML = `<svg class="glyph ${kind}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true"><path d="${path}" pathLength="100"/><circle r="6"><animateMotion dur="${kind === 'slow' ? 2.2 : kind === 'chop' ? 1 : 1.5}s" repeatCount="indefinite" keyPoints="0;0;1;1" keyTimes="0;.25;.6;1" calcMode="spline" keySplines="0 0 1 1;.3 0 .2 1;0 0 1 1" path="${path}"/></circle></svg>`;
  return t.content.firstChild;
}
