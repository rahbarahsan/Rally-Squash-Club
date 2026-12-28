// Every sound is synthesised, so there is nothing to license and nothing to load.
import { clamp, lerp } from '../core/court.js';

const VENUE_ROOM = {
  cellar: { size: 0.5, wet: 0.3, tone: 2600 },
  riverside: { size: 1.4, wet: 0.36, tone: 3400 },
  club: { size: 0.8, wet: 0.22, tone: 3600 },
  station: { size: 2.6, wet: 0.36, tone: 3000 },
  desert: { size: 0.5, wet: 0.1, tone: 5200 },
  rooftop: { size: 0.9, wet: 0.16, tone: 5000 },
  arena: { size: 2.2, wet: 0.3, tone: 3800 },
};

export class Sound {
  constructor(settings) {
    this.settings = settings;
    this.ready = false;
    this.voices = 0;
  }
  /** Browsers only allow sound after a press, so this is called from one. */
  wake() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC({ latencyHint: 'interactive' }));
    const gain = (to, v = 1) => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(to);
      return g;
    };
    const limiter = ctx.createDynamicsCompressor();
    Object.entries({
      threshold: -10,
      knee: 8,
      ratio: 8,
      attack: 0.002,
      release: 0.12,
    }).forEach(([k, v]) => (limiter[k].value = v));
    limiter.connect(ctx.destination);
    this.master = gain(limiter);
    this.fx = gain(this.master);
    this.crowd = gain(this.master);
    this.music = gain(this.master, 0);
    this.ui = gain(this.master);
    this.room = ctx.createConvolver();
    this.wet = gain(this.master, 0.2);
    this.room.connect(this.wet);
    this.send = gain(this.room);
    this.fx.connect(this.send);
    this.noise = this.makeNoise(2);
    this.ready = true;
    this.setRoom(this.venue || 'club');
    this.levels();
    this.startCrowd();
  }
  levels() {
    if (!this.ready) return;
    const s = this.settings;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : s.master, t, 0.03);
    this.fx.gain.setTargetAtTime(s.effects, t, 0.03);
    this.ui.gain.setTargetAtTime(s.effects * 0.8, t, 0.03);
    this.crowd.gain.setTargetAtTime(s.crowd, t, 0.05);
    this.music.gain.setTargetAtTime(
      this.playing ? s.music * 0.5 : 0,
      t,
      this.playing ? 0.4 : 0.8,
    );
  }
  makeNoise(seconds) {
    const { ctx } = this;
    const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  setRoom(venue) {
    this.venue = venue;
    if (!this.ready) return;
    const { ctx } = this;
    const r = VENUE_ROOM[venue] || VENUE_ROOM.club;
    const n = Math.floor(ctx.sampleRate * r.size);
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let low = 0;
      for (let i = 0; i < n; i++) {
        const k = i / n;
        low += (Math.random() * 2 - 1 - low) * lerp(0.7, 0.12, k);
        d[i] = low * Math.pow(1 - k, 3.2);
      }
      // A squash court is a box: a few hard early echoes.
      for (const [ms, a] of [
        [11, 0.5],
        [19, 0.4],
        [27, 0.32],
        [41, 0.24],
      ])
        d[Math.floor((ms + c * 2.3) * 0.001 * ctx.sampleRate)] += a;
    }
    this.room.buffer = b;
    this.wet.gain.value = r.wet;
  }
  // ---------------------------------------------------------------- building blocks
  burst({
    at = 0,
    time = 0.05,
    type = 'bandpass',
    from = 1500,
    to = from,
    q = 1,
    gain = 0.5,
    attack = 0.001,
    pan = 0,
    out = this.fx,
  }) {
    const { ctx } = this;
    const t = ctx.currentTime + at;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + time);
    s.connect(f).connect(g).connect(this.pan(pan, out));
    s.start(t, Math.random() * 1.6);
    s.stop(t + attack + time + 0.02);
  }
  tone({
    at = 0,
    time = 0.1,
    type = 'sine',
    from = 440,
    to = from,
    gain = 0.3,
    attack = 0.002,
    pan = 0,
    out = this.fx,
  }) {
    const { ctx } = this;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + time);
    o.connect(g).connect(this.pan(pan, out));
    o.start(t);
    o.stop(t + attack + time + 0.02);
  }
  pan(v, out) {
    if (!v || !this.ctx.createStereoPanner) return out;
    const p = this.ctx.createStereoPanner();
    p.pan.value = clamp(v, -0.8, 0.8);
    p.connect(out);
    return p;
  }

  // ------------------------------------------------------------------- the court
  hit(e) {
    if (!this.ready) return;
    const p = clamp((e.speed - 7) / 22, 0, 1);
    const pan = e.x / 5;
    const near = lerp(0.65, 1, clamp(e.z / 9, 0, 1));
    const v = near * lerp(0.35, 1, p) * (e.serve ? 0.8 : 1);
    // Strings: a crisp slap, a short woody thump and the ring of the frame.
    this.burst({
      time: lerp(0.03, 0.05, p),
      from: lerp(1500, 2600, p),
      to: 700,
      q: 0.8,
      gain: 1.15 * v,
      pan,
    });
    this.tone({
      time: 0.07,
      from: lerp(260, 330, p),
      to: 120,
      gain: 0.75 * v,
      pan,
    });
    this.tone({
      time: 0.09,
      type: 'triangle',
      from: lerp(760, 980, p),
      to: 640,
      gain: 0.16 * v,
      pan,
    });
    if (e.grade === 'perfect') {
      this.tone({ time: 0.16, type: 'triangle', from: 1568, gain: 0.13, pan });
      this.tone({
        at: 0.045,
        time: 0.22,
        type: 'triangle',
        from: 2349,
        gain: 0.1,
        pan,
      });
    }
    if (e.focused) this.tone({ time: 0.5, from: 120, to: 38, gain: 0.9 });
  }
  wall(e) {
    if (!this.ready) return;
    const p = clamp((e.speed - 5) / 22, 0, 1);
    const pan = e.x / 4.5;
    if (e.surface === 'floor') {
      const v = lerp(0.16, 0.4, p) * (e.loose ? 0.5 : 1);
      this.tone({ time: 0.05, from: 210, to: 92, gain: v, pan });
      this.burst({ time: 0.022, from: 900, to: 400, gain: v * 0.5, pan });
      return;
    }
    const front = e.surface === 'front';
    const v = lerp(0.3, 1, p) * (front ? 1 : 0.7);
    this.tone({
      time: front ? 0.11 : 0.08,
      from: front ? 190 : 230,
      to: front ? 66 : 105,
      gain: 0.95 * v,
      pan,
    });
    this.burst({
      time: 0.035,
      from: lerp(900, 1700, p),
      to: 320,
      q: 0.6,
      gain: 0.7 * v,
      pan,
    });
  }
  tin() {
    if (!this.ready) return;
    for (const [f, g, t] of [
      [212, 0.4, 0.5],
      [337, 0.36, 0.42],
      [519, 0.3, 0.5],
      [811, 0.22, 0.36],
      [1290, 0.16, 0.26],
      [2140, 0.1, 0.16],
    ])
      this.tone({
        time: t,
        type: 'square',
        from: f * (0.99 + Math.random() * 0.02),
        gain: g * 0.36,
      });
    this.burst({ time: 0.12, from: 3200, to: 700, q: 0.5, gain: 0.8 });
  }
  nick() {
    if (!this.ready) return;
    [1318, 1760, 2637].forEach((f, i) =>
      this.tone({
        at: i * 0.05,
        time: 0.3,
        type: 'triangle',
        from: f,
        gain: 0.12,
      }),
    );
  }
  squeak(x = 0, hard = 0.5) {
    if (!this.ready || this.ctx.currentTime < (this.lastSqueak || 0)) return;
    this.lastSqueak = this.ctx.currentTime + 0.16;
    const f = 1900 + Math.random() * 1300;
    const t = 0.05 + Math.random() * 0.07;
    this.tone({
      time: t,
      type: 'sawtooth',
      from: f,
      to: f * (1.15 + Math.random() * 0.25),
      gain: 0.018 + hard * 0.03,
      attack: 0.012,
      pan: x / 5,
    });
    this.burst({
      time: t,
      from: f * 1.3,
      to: f * 1.6,
      q: 9,
      gain: 0.1 + hard * 0.12,
      attack: 0.01,
      pan: x / 5,
    });
  }
  step(x = 0, v = 0.5) {
    if (!this.ready) return;
    this.tone({ time: 0.045, from: 130, to: 58, gain: 0.12 * v, pan: x / 5 });
    this.burst({ time: 0.02, from: 600, to: 250, gain: 0.07 * v, pan: x / 5 });
  }
  dive() {
    if (!this.ready) return;
    this.burst({
      time: 0.32,
      from: 420,
      to: 1300,
      q: 0.7,
      gain: 0.3,
      attack: 0.12,
    });
  }
  slide() {
    if (!this.ready) return;
    this.tone({ time: 0.12, from: 110, to: 42, gain: 0.9 });
    this.burst({
      time: 0.55,
      from: 1500,
      to: 500,
      q: 0.8,
      gain: 0.24,
      attack: 0.03,
    });
    this.squeak(0, 1);
  }
  whoosh(v = 0.5) {
    if (!this.ready) return;
    this.burst({
      time: 0.11,
      from: 700,
      to: 2400,
      q: 1.2,
      gain: 0.1 + 0.16 * v,
      attack: 0.03,
    });
  }
  focus() {
    if (!this.ready) return;
    this.tone({ time: 0.7, from: 660, to: 110, gain: 0.35, attack: 0.02 });
    this.burst({
      time: 0.7,
      from: 5000,
      to: 200,
      q: 1.5,
      gain: 0.22,
      attack: 0.02,
    });
  }
  focusReady() {
    if (!this.ready) return;
    this.tone({
      time: 0.12,
      type: 'triangle',
      from: 880,
      gain: 0.14,
      out: this.ui,
    });
    this.tone({
      at: 0.09,
      time: 0.2,
      type: 'triangle',
      from: 1318,
      gain: 0.14,
      out: this.ui,
    });
  }

  // ---------------------------------------------------------------------- crowd
  startCrowd() {
    const { ctx } = this;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = 'bandpass';
    low.frequency.value = 420;
    low.Q.value = 0.7;
    this.murmur = ctx.createGain();
    this.murmur.gain.value = 0;
    const wob = ctx.createOscillator();
    const depth = ctx.createGain();
    wob.frequency.value = 0.31;
    depth.gain.value = 0.004;
    wob.connect(depth).connect(this.murmur.gain);
    wob.start();
    s.connect(low).connect(this.murmur).connect(this.crowd);
    s.start();
  }
  /** Background chatter: 0 silence, 1 a full arena between points. */
  setMurmur(v) {
    if (this.ready)
      this.murmur.gain.setTargetAtTime(v * 0.05, this.ctx.currentTime, 0.5);
  }
  applause(size = 0.6, warmth = 0.5) {
    if (!this.ready || size <= 0.03) return;
    const { ctx } = this;
    const time = 1.1 + size * 1.7;
    const claps = Math.round(20 + size * 90);
    for (let i = 0; i < claps; i++) {
      const at = Math.pow(Math.random(), 0.8) * time;
      const fade = Math.min(1, at * 7 + 0.25) * (1 - at / time) + 0.05;
      this.burst({
        at,
        time: 0.014 + Math.random() * 0.02,
        from: 900 + Math.random() * 1500,
        to: 700,
        q: 1.6,
        gain: (0.05 + Math.random() * 0.09) * (0.4 + size) * fade,
        pan: Math.random() * 1.4 - 0.7,
        out: this.crowd,
      });
    }
    if (warmth > 0.3) this.voicesUp(size * warmth, time, 'ah');
    void ctx;
  }
  /** Many voices at once: a cheer opens up, a gasp falls away. */
  voicesUp(size, time = 1.4, kind = 'ah') {
    if (!this.ready) return;
    const { ctx } = this;
    const t = ctx.currentTime;
    const shape = {
      ah: [
        [720, 5],
        [1180, 6],
        [2500, 7],
      ],
      oh: [
        [420, 6],
        [820, 7],
        [2300, 9],
      ],
    }[kind];
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(
      0.5 * size + 0.001,
      t + (kind === 'oh' ? 0.16 : 0.24),
    );
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    shape.forEach(([f, q], i) => {
      const b = ctx.createBiquadFilter();
      b.type = 'bandpass';
      b.Q.value = q;
      b.frequency.setValueAtTime(f * (kind === 'oh' ? 1.12 : 0.9), t);
      b.frequency.linearRampToValueAtTime(
        f * (kind === 'oh' ? 0.86 : 1.06),
        t + time * 0.7,
      );
      const v = ctx.createGain();
      v.gain.value = [1, 0.7, 0.22][i];
      s.connect(b).connect(v).connect(g);
    });
    g.connect(this.crowd);
    s.start(t, Math.random());
    s.stop(t + time + 0.05);
  }
  gasp(size = 0.6) {
    this.voicesUp(size, 0.9, 'oh');
  }

  // ------------------------------------------------------------------------- menus
  tick() {
    if (this.ready)
      this.tone({ time: 0.03, from: 520, to: 380, gain: 0.07, out: this.ui });
  }
  press() {
    if (!this.ready) return;
    this.tone({ time: 0.09, from: 340, to: 120, gain: 0.32, out: this.ui });
    this.burst({ time: 0.02, from: 1400, to: 600, gain: 0.16, out: this.ui });
  }
  back() {
    if (this.ready)
      this.tone({ time: 0.09, from: 170, to: 300, gain: 0.2, out: this.ui });
  }
  no() {
    if (this.ready)
      this.tone({
        time: 0.13,
        type: 'square',
        from: 150,
        to: 110,
        gain: 0.07,
        out: this.ui,
      });
  }
  star(i = 0) {
    if (!this.ready) return;
    const f = [784, 988, 1318][i] || 1318;
    this.tone({
      time: 0.35,
      type: 'triangle',
      from: f,
      gain: 0.2,
      out: this.ui,
    });
    this.tone({
      at: 0.06,
      time: 0.4,
      type: 'sine',
      from: f * 2,
      gain: 0.08,
      out: this.ui,
    });
  }
  coin(n = 5) {
    if (!this.ready) return;
    for (let i = 0; i < Math.min(9, n); i++)
      this.tone({
        at: i * 0.055,
        time: 0.1,
        type: 'triangle',
        from: 1180 + i * 40,
        to: 1500 + i * 40,
        gain: 0.07,
        out: this.ui,
      });
  }

  // ------------------------------------------------------------------------- music
  /** A small looping groove written as patterns; `mood` picks the key and speed. */
  play(mood = 'club') {
    this.playing = mood;
    this.levels();
    if (!this.ready || this.song === mood) return;
    this.song = mood;
    clearInterval(this.clock);
    const M =
      {
        club: {
          bpm: 96,
          root: 45,
          chords: [
            [0, 3, 7, 10],
            [5, 8, 12, 15],
            [-2, 2, 5, 9],
            [3, 7, 10, 14],
          ],
          swing: 0.16,
        },
        final: {
          bpm: 116,
          root: 43,
          chords: [
            [0, 3, 7, 12],
            [-4, 0, 3, 8],
            [-2, 2, 5, 10],
            [-5, -1, 2, 7],
          ],
          swing: 0.02,
        },
        calm: {
          bpm: 80,
          root: 48,
          chords: [
            [0, 4, 7, 11],
            [-3, 0, 4, 7],
            [5, 9, 12, 16],
            [-5, -1, 2, 5],
          ],
          swing: 0.12,
        },
      }[mood] || null;
    if (!M) return;
    const step = 60 / M.bpm / 4;
    let next = this.ctx.currentTime + 0.1;
    let i = 0;
    const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
    const tune = [
      0,
      null,
      2,
      null,
      null,
      3,
      null,
      1,
      null,
      2,
      null,
      null,
      3,
      null,
      1,
      null,
    ];
    const note = (at, n, time, gain, type, cut) => {
      const { ctx } = this;
      const o = ctx.createOscillator();
      const f = ctx.createBiquadFilter();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.value = midi(n);
      o.detune.value = (Math.random() - 0.5) * 7;
      f.type = 'lowpass';
      f.frequency.setValueAtTime(cut, at);
      f.frequency.exponentialRampToValueAtTime(
        Math.max(120, cut * 0.35),
        at + time,
      );
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(gain, at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, at + time);
      o.connect(f).connect(g).connect(this.music);
      o.start(at);
      o.stop(at + time + 0.03);
    };
    this.clock = setInterval(() => {
      if (!this.playing || this.ctx.state !== 'running') {
        next = Math.max(next, this.ctx.currentTime + 0.1);
        return;
      }
      while (next < this.ctx.currentTime + 0.28) {
        const s = i % 16;
        const bar = Math.floor(i / 16);
        const chord = M.chords[bar % 4];
        const at = next + (s % 2 ? step * M.swing : 0);
        const now = at - this.ctx.currentTime;
        const full = bar % 16 >= 2;
        if (s === 0 || s === 7 || s === 10)
          note(
            at,
            M.root - 12 + chord[0],
            step * (s ? 1.6 : 2.8),
            0.34,
            'triangle',
            420,
          );
        if (s === 0 || s === 6)
          for (const [k, n] of chord.entries())
            note(
              at + k * 0.008,
              M.root + 12 + n,
              step * (s ? 3 : 5),
              0.05,
              'sawtooth',
              1100,
            );
        if (
          full &&
          tune[(s + (bar % 2) * 3) % 16] !== null &&
          Math.random() < 0.82
        )
          note(
            at,
            M.root + 24 + chord[tune[(s + (bar % 2) * 3) % 16]],
            step * 2.4,
            0.075,
            'triangle',
            2600,
          );
        if (full && (s === 0 || s === 8 || (s === 11 && bar % 2)))
          this.tone({
            at: now,
            time: 0.13,
            from: 120,
            to: 42,
            gain: 0.5,
            out: this.music,
          });
        if (full && (s === 4 || s === 12))
          this.burst({
            at: now,
            time: 0.09,
            from: 1900,
            to: 1200,
            q: 0.8,
            gain: 0.15,
            out: this.music,
          });
        if (full && s % 2 === 0)
          this.burst({
            at: now,
            time: s % 4 === 2 ? 0.05 : 0.022,
            type: 'highpass',
            from: 7600,
            gain: 0.05,
            out: this.music,
          });
        // The hook: a ball bouncing to rest, once every four bars.
        if (bar % 4 === 3 && [8, 11, 13, 14, 15].includes(s))
          this.tone({
            at: now,
            time: 0.06,
            from: 250,
            to: 105,
            gain: 0.3,
            out: this.music,
          });
        next += step;
        i++;
      }
    }, 90);
  }
  quiet() {
    this.playing = null;
    this.levels();
  }
  /** Hush everything while the game is in the background. */
  sleep(on) {
    this.muted = on;
    this.levels();
  }
}
