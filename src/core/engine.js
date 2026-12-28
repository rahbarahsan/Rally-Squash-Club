// The match: movement, timing, rules, scoring and stamina. No browser code here.
import { T_ZONE, approach, clamp, lerp, sideOf, wrapAngle } from './court.js';
import {
  BALL,
  R,
  flightStep,
  looseStep,
  planShot,
  shotSpec,
  solveShot,
} from './flight.js';
import { chooseShot, noteShot, recoverySpot, tinRisk } from './ai.js';

/** Seconds from committing to a swing to the strings meeting the ball. */
export const SWING_LEAD = 0.085;
/** Length of the follow-through, which the animation reads as `player.swing`. */
export const FOLLOW = 0.5;
/** Ideal distance between body and ball at contact. */
export const SPACING = 0.82;
/** Diving: how far a body flies, how fast, and how long it takes to get up. */
export const DIVE = {
  travel: 1.6,
  speed: 6.4,
  slide: 0.6,
  down: 0.55,
  up: 0.5,
};
/** Share of the focus meter a dive costs: one of the two dots. */
export const DIVE_COST = 0.5;
/** Seconds a tossed ball hangs before the serve is struck. */
export const TOSS = 0.4;
export const HUMAN = {
  speed: 4,
  reach: 1.32,
  reaction: 0.1,
  accuracy: 0.9,
  power: 0.5,
  touch: 0.6,
  stamina: 0.8,
  timing: 0.17,
  volley: 0,
  read: 0,
  grit: 1,
};
export const FORMATS = {
  sprint: { name: 'Sprint', points: 5, games: 1 },
  short: { name: 'One game to 7', points: 7, games: 1 },
  single: { name: 'One game to 11', points: 11, games: 1 },
  best3short: { name: 'Best of 3 to 7', points: 7, games: 3 },
  best3: { name: 'Best of 3 to 11', points: 11, games: 3 },
  best5: { name: 'Best of 5 to 11', points: 11, games: 5 },
};
const freshTally = () => ({
  hits: 0,
  winners: 0,
  aces: 0,
  errors: 0,
  perfect: 0,
  streak: 0,
  volleys: 0,
  nicks: 0,
  dives: 0,
  tHeld: 0,
  tChecks: 0,
  distance: 0,
  shots: {},
});
const newPlayer = (id, attrs, human) => ({
  id,
  human,
  attrs,
  x: 0,
  z: T_ZONE.z,
  vx: 0,
  vz: 0,
  facing: 0,
  side: 1,
  prep: 0,
  split: 0,
  windup: 0,
  swing: 0,
  stance: 'ready',
  stroke: null,
  contact: null,
  reaction: null,
  stamina: 1,
  focus: 0,
  focusTime: 0,
  streak: 0,
  manual: 0,
  volley: false,
  queue: null,
  strike: null,
  plan: null,
  planAge: 0,
  peakAt: null,
  whiff: false,
  dive: null,
  willDive: true,
  blocked: 0,
  obstructed: null,
  appealUntil: -1,
  lost: 0,
  target: null,
  spot: null,
  asked: false,
  soft: 0,
  eta: 9,
  history: [],
});

export class SquashGame {
  constructor({
    mode = 'match',
    format = FORMATS.single,
    humans = [true, false],
    attrs = [{}, {}],
    footwork = ['auto', 'auto'],
    safety = false,
    slowmo = true,
    lets = 'auto',
    dives = true,
    tempo = 0.92,
    physics = {},
    server = 0,
    rng = Math.random,
  } = {}) {
    this.mode = mode;
    this.format = { ...format };
    this.rng = rng;
    this.tempo = tempo;
    this.physics = { ...BALL, ...physics };
    this.footwork = [...footwork];
    this.safety = safety;
    this.slowmo = slowmo;
    /** 'auto' leaves it to the referee, 'ask' to the players, 'off' plays on. */
    this.lets = lets === true ? 'auto' : lets || 'off';
    this.dives = dives;
    this.drama = 0;
    this.toss = null;
    this.players = [0, 1].map((id) =>
      newPlayer(id, { ...HUMAN, ...attrs[id] }, humans[id]),
    );
    this.tally = [freshTally(), freshTally()];
    this.score = [0, 0];
    this.games = [0, 0];
    this.gameScores = [];
    this.server = server;
    this.serveSide = [1, -1];
    this.events = [];
    this.elapsed = 0;
    this.clock = 0;
    this.sinceHit = 0;
    this.rally = 0;
    this.best = 0;
    this.returns = 0;
    this.faults = 0;
    this.paused = false;
    this.slow = 1;
    this.preview = [null, null];
    this.lastShot = null;
    this.lastWinner = null;
    this.turn = 0;
    this.lastHit = 0;
    this.ball = {
      x: 0,
      y: 1,
      z: 6,
      vx: 0,
      vy: 0,
      vz: 0,
      frontHit: false,
      bounces: 0,
    };
    if (mode === 'drill') this.phase = 'idle';
    else this.prepareServe();
  }
  /** Solo modes leave the second player off court. */
  get solo() {
    return this.mode !== 'match';
  }
  emit(type, data = {}) {
    this.events.push({ type, ...data });
  }
  drainEvents() {
    return this.events.splice(0);
  }

  // ---------------------------------------------------------------- set-up
  prepareServe() {
    this.phase = 'ready';
    this.clock = 0;
    this.rally = 0;
    this.sinceHit = 0;
    if (this.solo) this.server = 0;
    const side = this.serveSide[this.server];
    this.players.forEach((p, id) => {
      const serving = id === this.server;
      const spot = this.serveSpot(id);
      const near = Math.hypot(p.x - spot.x, p.z - spot.z) < 0.6;
      Object.assign(p, {
        x: near ? p.x : spot.x,
        z: near ? p.z : spot.z,
        vx: 0,
        vz: 0,
        prep: 0,
        split: 0,
        windup: 0,
        swing: 0,
        side: serving ? -side : -side,
        stance: 'ready',
        contact: null,
        reaction: null,
        manual: 0,
        queue: null,
        strike: null,
        plan: null,
        peakAt: null,
        whiff: false,
        volley: false,
        dive: null,
        blocked: 0,
        obstructed: null,
        appealUntil: -1,
        lost: 0,
      });
    });
    this.toss = null;
    this.drama = 0;
    this.lastHit = this.server;
    this.turn = this.solo ? 0 : 1 - this.server;
    this.holdBall();
    this.emit('ready', { server: this.server, matchPoint: this.matchPoint() });
  }
  /** Server in the box, receiver in the opposite back quarter. */
  serveSpot(id) {
    const side = this.serveSide[this.server];
    return id === this.server
      ? { x: side * 2.35, z: 6.25 }
      : { x: -side * 1.75, z: 7.35 };
  }
  holdBall() {
    const p = this.players[this.server];
    const t = this.toss ? this.toss.t : 0;
    Object.assign(this.ball, {
      x: p.x + p.side * 0.42,
      y: 1.02 + t * (TOSS - t) * 7.2,
      z: p.z - 0.34,
      vx: 0,
      vy: 0,
      vz: 0,
      frontHit: false,
      bounces: 0,
    });
  }
  /** Which player, if any, wins the match by taking the next point. */
  matchPoint() {
    if (this.solo) return null;
    const need = Math.ceil(this.format.games / 2);
    for (const id of [0, 1])
      if (
        this.games[id] === need - 1 &&
        this.score[id] >= this.format.points - 1 &&
        this.score[id] - this.score[1 - id] >= 1
      )
        return id;
    return null;
  }
  /** Drill feed: a ball arriving off the front wall towards a floor target. */
  feed({ x, z, height = 1.7, time = 1, from = 0 }) {
    const p = this.players[0];
    const start = { x: from, y: height, z: R + 0.01 };
    Object.assign(this.ball, start, {
      vx: (x - start.x) / time,
      vy: (R - start.y + 0.5 * 9.81 * time * time) / time,
      vz: (z - start.z) / time,
      frontHit: true,
      bounces: 0,
    });
    Object.assign(p, {
      queue: null,
      strike: null,
      plan: null,
      peakAt: null,
      reaction: null,
      volley: false,
    });
    this.phase = 'rally';
    this.turn = 0;
    this.lastHit = 1;
    this.sinceHit = 1;
    this.rally = 0;
    this.emit('feed', { x, z });
  }

  /** Stop a drill ball once it has been judged. */
  endBall() {
    if (this.mode !== 'drill') return;
    this.phase = 'idle';
    for (const p of this.players)
      Object.assign(p, {
        strike: null,
        queue: null,
        plan: null,
        windup: 0,
        dive: p.dive,
      });
  }

  // -------------------------------------------------------------- shot input
  /**
   * Ask a player to hit `{ type, x, power }`. `x` runs -1 (left wall) to 1. The
   * swing fires at the best moment; how close the request was to it sets quality.
   */
  intend(id, intent) {
    if (this.paused) return false;
    const p = this.players[id];
    if (this.phase === 'ready') {
      if (this.server !== id || this.clock < 0.25 || this.toss) return false;
      this.toss = { t: 0, intent };
      this.emit('toss', { id });
      return true;
    }
    if (this.phase !== 'rally' || p.strike) return false;
    if (p.dive) {
      // Change your mind in the air: the last swipe before contact wins.
      if (p.dive.hit) return false;
      Object.assign(p.dive.shot, {
        type: intent.type || 'lob',
        x: intent.x,
        power: intent.power ?? 0.5,
      });
      return true;
    }
    if (this.turn !== id) {
      this.emit('timing', { id, grade: 'wait' });
      return false;
    }
    const b = this.ball;
    p.queue = {
      type: intent.type || 'drive',
      x: intent.x,
      power: intent.power ?? 0.6,
      at: this.elapsed,
      late: p.peakAt === null ? 0 : this.elapsed - p.peakAt,
    };
    // Swiping before the bounce asks for a volley, if the ball is there to take.
    p.volley = b.bounces === 0;
    this.trySwing(p);
    return true;
  }
  setPreview(id, intent) {
    this.preview[id] = intent;
  }
  activateFocus(id) {
    const p = this.players[id];
    if (p.focus < 1 || this.phase !== 'rally') return false;
    p.focus = 0;
    p.focusTime = 2.4;
    this.emit('focus', { id });
    return true;
  }
  gainFocus(id, amount) {
    const p = this.players[id];
    const before = p.focus;
    // Rivals time nearly everything, so theirs fills more slowly to stay special.
    p.focus = clamp(
      p.focus + amount * (p.human ? (p.attrs.focusGain ?? 1) : 0.4),
      0,
      1,
    );
    if (before < 1 && p.focus >= 1) this.emit('focus-ready', { id });
  }

  // ----------------------------------------------------------------- contact
  /** How playable a ball is from a position: 1 ideal, 0 awkward, -1 no contact. */
  comfort(p, b, x = p.x, z = p.z) {
    const d = Math.hypot(b.x - x, b.z - z);
    const reach = p.attrs.reach;
    if (!b.frontHit || d > reach || b.y < 0.075 || b.y > 2.4) return -1;
    const space =
      d < SPACING
        ? 1 - ((SPACING - d) / SPACING) * 0.75
        : 1 - (d - SPACING) / (reach - SPACING);
    const height =
      b.y < 0.45
        ? lerp(0.35, 1, (b.y - 0.075) / 0.375)
        : b.y < 1.25
          ? 1
          : lerp(1, 0.4, (b.y - 1.25) / 1.15);
    const behind = clamp((b.z - z - 0.2) / 0.9, 0, 1);
    return clamp(space * 0.68 + height * 0.32 - behind * 0.2, 0, 1);
  }
  /** Best reachable contact on the ball's coming flight. */
  findContact(id, volley = this.players[id].volley) {
    const p = this.players[id];
    const b = { ...this.ball };
    const speed = this.speedOf(p);
    const dt = 1 / 90;
    const delay = Math.max(
      0,
      (p.human ? 0.1 : p.attrs.reaction) - this.sinceHit,
    );
    let best = null;
    let last = null;
    for (let i = 1; i <= 300; i++) {
      const s = flightStep(b, dt, this.physics);
      const t = i * dt;
      if (s.fault) break;
      if (!b.frontHit || b.y < 0.12 || b.y > 2.25) continue;
      if (b.bounces === 0 && !volley) continue;
      const side = Math.abs(b.x) > 1 ? sideOf(b.x) : b.x - p.x < 0 ? -1 : 1;
      const spot = {
        x: clamp(b.x - side * SPACING * 0.96, -2.78, 2.78),
        z: clamp(b.z + 0.16, 0.62, 9.25),
      };
      const run = Math.hypot(p.x - spot.x, p.z - spot.z);
      const slack = t - delay - 0.05 - run / speed;
      const ease = this.comfort(p, b, spot.x, spot.z);
      const entry = {
        ...spot,
        t,
        at: this.elapsed + t,
        bx: b.x,
        by: b.y,
        bz: b.z,
        reachable: slack > -(p.attrs.reach - SPACING) / speed,
        slack,
      };
      last = entry;
      if (!entry.reachable) continue;
      const score =
        ease +
        clamp(slack, -0.25, 0.12) * 2.2 -
        t * (p.human ? 0.3 : lerp(0.2, 0.55, p.attrs.volley));
      if (!best || score > best.score) best = { ...entry, score };
    }
    return best || last;
  }
  speedOf(p) {
    // Heavy legs are what finally ends the longest rallies.
    const tired = lerp(0.68, 1, clamp(p.stamina / 0.5, 0, 1));
    const auto = p.human && this.footwork[p.id] === 'auto' ? 0.93 : 1;
    // Balance is still coming back while the follow-through finishes.
    const settle = p.swing > 0.18 ? 0.5 : 1;
    return p.attrs.speed * tired * auto * settle;
  }
  /** Commit to the swing when the ball is about to pass its easiest point. */
  trySwing(p) {
    if (
      p.strike ||
      this.phase !== 'rally' ||
      this.turn !== p.id ||
      p.whiff ||
      this.sinceHit < 0.16
    )
      return;
    const ready = p.human ? !!p.queue : this.sinceHit > p.attrs.reaction * 0.8;
    const at = (steps) => {
      const b = { ...this.ball };
      let alive = true;
      for (let i = 0; i < steps && alive; i++)
        alive = !flightStep(b, 1 / 120, this.physics).fault;
      const t = steps / 120;
      return {
        b,
        value: alive
          ? this.comfort(p, b, p.x + p.vx * t * 0.7, p.z + p.vz * t * 0.7)
          : -1,
      };
    };
    const lead = Math.round(SWING_LEAD * 120);
    const now = at(lead);
    const soon = at(lead + 3);
    const peaking = now.value >= 0 && soon.value <= now.value;
    if (peaking && p.peakAt === null && now.b.bounces > 0)
      p.peakAt = this.elapsed;
    if (now.value < 0) return;
    // Leave a stretched volley alone if the ball will sit up after the bounce.
    if (now.b.bounces === 0 && (!p.volley || now.value < 0.5)) return;
    if (!peaking && now.value < 0.95) return;
    let shot = p.queue;
    if (!ready) {
      const lastChance = at(lead + 9).value < 0;
      if (!(p.human && this.safety && lastChance)) return;
      shot = { type: 'drive', power: 0.45, at: this.elapsed, late: 0.12 };
    }
    if (!p.human) shot = chooseShot(this, p, now.b);
    p.strike = { left: SWING_LEAD, shot, wait: this.elapsed - shot.at };
    p.side = now.b.x - p.x < 0 ? -1 : 1;
    p.stroke =
      now.b.bounces === 0 ? (now.b.y > 1.75 ? 'overhead' : 'volley') : 'ground';
    p.contact = { x: now.b.x, y: now.b.y, z: now.b.z };
    p.stance = 'strike';
    this.emit('swing', { id: p.id, stroke: p.stroke });
  }
  /** A contact only a full-length dive can reach, or null. */
  findDive(p) {
    const b = { ...this.ball };
    const dt = 1 / 90;
    const arm = p.attrs.reach * 0.94;
    let best = null;
    for (let i = 1; i <= 60; i++) {
      if (flightStep(b, dt, this.physics).fault) break;
      const t = i * dt;
      if (!b.frontHit || t < 0.2 || b.y > 1.15 || b.y < 0.07) continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      const travel = d - arm;
      if (travel < 0.12 || travel > DIVE.travel) continue;
      if (travel / Math.max(0.05, t - 0.06) > DIVE.speed) continue;
      // Prefer a ball at shin to knee height, met with the least desperation.
      const score = -travel * 0.6 - Math.abs(b.y - 0.35) * 0.5 - t * 0.35;
      if (!best || score > best.score)
        best = { t, travel, score, x: b.x, y: b.y, z: b.z, d };
      best.last = t;
    }
    return best;
  }
  /** A dive has to be earned: one full dot of focus, and the legs to leave the floor. */
  canDive(p) {
    return (
      this.dives &&
      (this.mode !== 'match' || p.focus >= DIVE_COST - 1e-6) &&
      p.stamina >= 0.04
    );
  }
  /** Launch when running will not get there but flying might. */
  tryDive(p) {
    if (p.dive || p.strike || p.whiff || !this.canDive(p)) return;
    if (p.human ? !p.queue : !p.willDive) return;
    if (this.sinceHit < 0.3 || !this.ball.frontHit) return;
    if (p.plan && p.plan.reachable && p.plan.slack > -0.04) return;
    const c = this.findDive(p);
    if (!c || c.last > 0.44) return;
    const dx = (c.x - p.x) / c.d;
    const dz = (c.z - p.z) / c.d;
    const shot = p.human
      ? { ...p.queue }
      : {
          type: this.rng() < 0.75 ? 'lob' : 'drive',
          x: -sideOf(c.x),
          power: 0.5,
        };
    p.dive = {
      t: 0,
      hitAt: c.t,
      travel: c.travel,
      x0: p.x,
      z0: p.z,
      dx,
      dz,
      point: { x: c.x, y: c.y, z: c.z },
      shot,
      hit: false,
    };
    p.side = c.x - p.x < 0 ? -1 : 1;
    p.contact = { x: c.x, y: c.y, z: c.z };
    p.stroke = 'dive';
    p.queue = null;
    if (this.mode === 'match') p.focus = Math.max(0, p.focus - DIVE_COST);
    p.stamina = Math.max(0, p.stamina - 0.14);
    this.tally[p.id].dives++;
    this.drama = c.t + 0.12;
    this.emit('dive', { id: p.id, x: p.x, z: p.z, dx, dz, time: c.t });
  }
  /** Fly, meet the ball, slide, lie there for a moment, scramble up. */
  runDive(p, dt) {
    const d = p.dive;
    d.t += dt;
    const ox = p.x;
    const oz = p.z;
    if (d.t <= d.hitAt) {
      const k = d.t / d.hitAt;
      const go = k * (0.55 + 0.45 * k);
      p.x = d.x0 + d.dx * d.travel * go;
      p.z = d.z0 + d.dz * d.travel * go;
    } else {
      const k = 1 - Math.exp(-(d.t - d.hitAt) * 6.5);
      p.x = d.x0 + d.dx * (d.travel + DIVE.slide * k);
      p.z = d.z0 + d.dz * (d.travel + DIVE.slide * k);
    }
    p.x = clamp(p.x, -2.75, 2.75);
    p.z = clamp(p.z, 0.6, 9.2);
    p.vx = (p.x - ox) / Math.max(dt, 1e-4);
    p.vz = (p.z - oz) / Math.max(dt, 1e-4);
    if (!d.hit && d.t >= d.hitAt) {
      d.hit = true;
      if (this.phase === 'rally' && this.turn === p.id) {
        const quality = clamp(
          0.5 + p.attrs.touch * 0.14 + this.rng() * 0.12,
          0,
          0.8,
        );
        const { type } = d.shot;
        this.strikeBall(
          p.id,
          type === 'kill' ? 'drop' : type,
          d.shot,
          quality,
          'dive',
        );
        p.swing = 0;
        p.dive = d;
      }
    }
    if (d.t > d.hitAt + DIVE.down + DIVE.up) {
      p.dive = null;
      p.vx = p.vz = 0;
    }
  }

  // ------------------------------------------------------------ interference
  /** Is the other player in this one's way to the ball, or in the swing? */
  watchInterference(p, dt) {
    const o = this.players[1 - p.id];
    if (!p.plan || p.strike || p.dive || o.dive || this.lets === 'off') return;
    const gx = p.plan.x - p.x;
    const gz = p.plan.z - p.z;
    const len = Math.hypot(gx, gz);
    const ox = o.x - p.x;
    const oz = o.z - p.z;
    let inPath = false;
    if (len > 0.35 && p.plan.reachable) {
      const t = (ox * gx + oz * gz) / (len * len);
      const off = Math.abs(ox * gz - oz * gx) / len;
      inPath = t > 0.08 && t < 0.96 && off < 0.4 && Math.hypot(ox, oz) < 1.0;
    }
    const eta = p.plan.at - this.elapsed;
    const inSwing =
      eta < 0.2 &&
      p.plan.reachable &&
      Math.hypot(o.x - p.plan.bx, o.z - p.plan.bz) < 0.5;
    p.blocked =
      inPath || inSwing ? p.blocked + dt : Math.max(0, p.blocked - dt * 1.5);
    if (p.blocked <= (inSwing ? 0.09 : 0.3) || p.appealUntil >= this.elapsed)
      return;
    p.appealUntil = this.elapsed + 0.9;
    // What the referee saw, in case it costs this player the ball.
    p.obstructed =
      this.ruling(p) === 'stroke' || p.obstructed === 'stroke'
        ? 'stroke'
        : 'let';
    this.emit('interference', { id: p.id, ask: this.lets === 'ask' });
    if (this.lets === 'ask' && !p.human && this.rng() < 0.6) this.appeal(p.id);
  }
  /** Blocked with a clear swing at the ball is a stroke; blocked on the way is a let. */
  ruling(p) {
    const o = this.players[1 - p.id];
    if (!p.plan?.reachable) return 'nolet';
    const near = Math.hypot(p.x - p.plan.bx, p.z - p.plan.bz) < 1.45;
    const crowding = Math.hypot(o.x - p.plan.bx, o.z - p.plan.bz) < 0.8;
    return near && crowding ? 'stroke' : 'let';
  }
  /** Ask the referee. A let replays the rally, a stroke wins it. */
  appeal(id) {
    const p = this.players[id];
    if (
      this.phase !== 'rally' ||
      this.turn !== id ||
      this.solo ||
      this.lets !== 'ask'
    )
      return null;
    if (p.appealUntil < this.elapsed) {
      this.emit('decision', { id, call: 'play' });
      return 'play';
    }
    return this.decide(id, this.ruling(p));
  }
  decide(id, call) {
    this.emit('decision', { id, call });
    if (call === 'let') this.replayPoint();
    else
      this.award(
        call === 'stroke' ? id : 1 - id,
        call === 'stroke' ? 'Stroke' : 'No let',
      );
    return call;
  }
  replayPoint() {
    this.phase = 'point';
    this.clock = 0.5;
    this.replaying = true;
    for (const p of this.players)
      Object.assign(p, {
        strike: null,
        queue: null,
        plan: null,
        windup: 0,
        reaction: null,
        focusTime: 0,
      });
    this.emit('let', { rally: this.rally });
  }

  /** 0..1 for a contact, with a short grade the player can learn from. */
  grade(p, strike) {
    const b = this.ball;
    const reach = p.attrs.reach;
    const d = Math.hypot(b.x - p.x, b.z - p.z);
    const stretch = clamp((d - 0.95) / (reach - 0.95), 0, 1);
    const cramped = clamp((0.45 - d) / 0.45, 0, 1);
    const moving = clamp(Math.hypot(p.vx, p.vz) / 4.4, 0, 1);
    const low = clamp((0.24 - b.y) / 0.17, 0, 1);
    const tight = clamp((Math.abs(b.x) - 2.93) / 0.2, 0, 1);
    let quality =
      1 -
      0.42 * stretch -
      0.22 * cramped -
      0.08 * moving -
      0.13 * low -
      0.16 * tight -
      0.14 * clamp((0.5 - p.stamina) / 0.5, 0, 1);
    let grade = 'good';
    if (p.human) {
      const window =
        p.attrs.timing * (p.focusTime > 0 ? 2.2 : 1) + SWING_LEAD * 0.4;
      const early = Math.max(0, strike.wait - window);
      const late = Math.max(0, (strike.shot.late || 0) - 0.06);
      const timing = clamp(1 - early * 0.42 - late * 1.5, 0.66, 1);
      quality *= timing;
      if (late > 0.02) grade = 'late';
      else if (early > 0.3) grade = 'early';
      else if (early === 0 && stretch < 0.55 && cramped < 0.4)
        grade = 'perfect';
      if (grade === 'perfect') quality = Math.max(quality, 0.94);
    } else {
      quality *= 1 - this.rng() * (1 - p.attrs.accuracy) * 0.55;
      if (quality > 0.95) grade = 'perfect';
    }
    if (stretch > 0.7 && grade !== 'late') grade = 'stretch';
    return { quality: clamp(quality, 0.2, 1), grade, stretch };
  }
  /** Bend an ideal target by contact quality: loose, short, or into the tin. */
  scatter(spec, type, quality, p) {
    const rng = this.rng;
    const loose = 1 - quality;
    const attacking = type === 'drop' || type === 'kill' || type === 'boast';
    const out = { ...spec };
    out.x *= 1 - loose * (0.12 + 0.5 * rng());
    if (attacking) {
      out.z += loose * (0.5 + 1.6 * rng());
      out.height += loose * 0.35 * rng();
      const risk =
        quality >= 0.94 ? 0 : tinRisk(quality, p.attrs.touch, this.ball.z);
      if (rng() < risk) out.height = 0.3 + rng() * 0.2;
    } else {
      out.z -= loose * (0.6 + 3 * rng());
      if (type !== 'lob') out.height += loose * 0.5 * rng();
      if (loose > 0.45 && rng() < (loose - 0.45) * 0.5)
        out.height = 0.32 + rng() * 0.15;
    }
    out.z = clamp(out.z, 0.9, 8.9);
    if (type === 'drive' || type === 'cross' || type === 'kill')
      out.height = Math.max(
        out.height < 0.52 ? out.height : 0.64,
        out.height * lerp(1.08, 0.9, p.attrs.power),
      );
    return out;
  }
  serve(id, intent) {
    const p = this.players[id];
    this.toss = null;
    const x = -this.serveSide[id] || -1;
    const power = clamp(intent.power ?? 0.5, 0, 1);
    p.contact = { x: this.ball.x, y: this.ball.y, z: this.ball.z };
    p.stroke = 'serve';
    this.strikeBall(id, 'serve', { x: x * 0.95, power }, 1, 'good');
  }
  strikeBall(id, type, intent, quality, grade) {
    const p = this.players[id];
    const b = this.ball;
    const serve = type === 'serve';
    const spec = shotSpec(b, { ...intent, type });
    const perfect = grade === 'perfect';
    const focused = p.focusTime > 0;
    if (perfect && (type === 'drive' || type === 'cross'))
      spec.height = Math.max(1.02, spec.height - (focused ? 0.28 : 0.1));
    const plan = solveShot(
      b,
      serve ? spec : this.scatter(spec, type, quality, p),
      this.physics,
    );
    const pressure = Math.hypot(b.vx, b.vy, b.vz);
    const volley = !serve && b.bounces === 0;
    const diving = grade === 'dive';
    p.contact = { x: b.x, y: b.y, z: b.z };
    p.side = serve || diving ? p.side : b.x - p.x < 0 ? -1 : 1;
    p.swing = FOLLOW;
    // A drop is a caress and a drive is not: the follow-through should know.
    p.soft = { drop: 1, lob: 0.45, serve: 0.3, boast: 0.2 }[type] ?? 0;
    p.windup = 0;
    p.stance = 'strike';
    p.queue = null;
    p.strike = null;
    p.plan = null;
    Object.assign(b, {
      vx: plan.vx,
      vy: plan.vy,
      vz: plan.vz,
      frontHit: false,
      bounces: 0,
    });
    this.lastHit = id;
    this.turn = this.solo ? 0 : 1 - id;
    this.sinceHit = 0;
    this.phase = 'rally';
    this.rally++;
    this.best = Math.max(this.best, this.rally);
    this.preview[id] = null;
    const tally = this.tally[id];
    if (!serve) {
      tally.hits++;
      tally.shots[type] = (tally.shots[type] || 0) + 1;
      if (id === 0) this.returns++;
      if (volley) tally.volleys++;
      p.streak = perfect ? p.streak + 1 : 0;
      if (perfect) {
        tally.perfect++;
        tally.streak = Math.max(tally.streak, p.streak);
        // One good shot is worth a little; a run of them is worth a lot.
        this.gainFocus(id, Math.min(0.2, 0.03 + 0.035 * p.streak));
      }
      noteShot(p, b, plan);
    }
    if (focused) p.focusTime = 0;
    const rival = this.players[1 - id];
    if (!this.solo) {
      // Holding the T while the other player strikes is what good squash is.
      const held =
        Math.hypot(rival.x - T_ZONE.x, rival.z - T_ZONE.z) < T_ZONE.radius;
      this.tally[1 - id].tChecks++;
      if (held) {
        this.tally[1 - id].tHeld++;
        this.gainFocus(1 - id, 0.018);
      }
    }
    const next = this.players[this.turn];
    Object.assign(next, {
      split: 0.24,
      queue: null,
      strike: null,
      plan: null,
      planAge: 0,
      peakAt: null,
      whiff: false,
      volley: !next.human && this.rng() < next.attrs.volley,
      willDive: next.human || this.rng() < (next.attrs.grit ?? 0.4),
      blocked: 0,
      obstructed: null,
      appealUntil: -1,
      lost: 0,
    });
    this.lastShot = { id, type, quality, grade, plan, serve };
    this.emit('hit', {
      id,
      shot: type,
      serve,
      grade,
      quality,
      volley,
      focused,
      streak: p.streak,
      dive: diving,
      side: p.side,
      target: plan.target,
      landing: plan.landing,
      speed: Math.hypot(plan.vx, plan.vy, plan.vz),
      incoming: pressure,
      x: b.x,
      y: b.y,
      z: b.z,
    });
  }

  // ------------------------------------------------------------------ scoring
  award(winner, reason) {
    if (this.phase !== 'rally') return;
    // Advantage: being blocked only matters if it cost the point.
    const wronged = this.players[1 - winner];
    if (
      this.lets === 'auto' &&
      !this.solo &&
      reason === 'Double bounce' &&
      this.turn === wronged.id &&
      wronged.obstructed
    ) {
      const call = wronged.obstructed;
      wronged.obstructed = null;
      this.decide(wronged.id, call);
      return;
    }
    this.lastWinner = winner;
    this.clock = 0;
    this.preview = [null, null];
    for (const p of this.players) {
      p.strike = null;
      p.queue = null;
      p.windup = 0;
      p.plan = null;
      p.focusTime = 0;
    }
    if (this.solo) {
      this.faults++;
      this.phase = this.mode === 'drill' ? 'idle' : 'point';
      this.players[0].reaction = this.mode === 'drill' ? null : 'lose';
      this.emit('point', { winner: 0, reason, rally: this.rally, solo: true });
      return;
    }
    const loser = 1 - winner;
    const clean = reason === 'Double bounce';
    const ruling = reason === 'Stroke' || reason === 'No let';
    const ace = clean && this.rally === 1;
    const tally = this.tally;
    if (clean) {
      tally[winner].winners++;
      if (ace) tally[winner].aces++;
      this.gainFocus(winner, 0.1);
    } else if (!ruling) tally[loser].errors++;
    this.players[winner].reaction = 'win';
    this.players[loser].reaction = 'lose';
    const handout = winner !== this.server;
    this.score[winner]++;
    this.server = winner;
    if (!handout) this.serveSide[winner] *= -1;
    const { points, games } = this.format;
    const gameWon =
      this.score[winner] >= points &&
      this.score[winner] - this.score[loser] >= 2;
    const info = {
      winner,
      reason,
      rally: this.rally,
      kind: ace ? 'ace' : clean ? 'winner' : ruling ? 'ruling' : 'error',
      shot: this.lastShot,
      score: [...this.score],
    };
    if (!gameWon) {
      this.phase = 'point';
      this.emit('point', info);
      return;
    }
    this.games[winner]++;
    this.gameScores.push([...this.score]);
    if (this.games[winner] > games / 2) {
      this.phase = 'over';
      this.emit('over', { ...info, games: [...this.games] });
    } else {
      this.phase = 'interval';
      this.emit('game', { ...info, games: [...this.games] });
    }
  }
  /** Leave the between-games interval. */
  nextGame() {
    if (this.phase !== 'interval') return;
    this.score = [0, 0];
    for (const p of this.players) p.stamina = 1;
    this.prepareServe();
  }

  // ----------------------------------------------------------------- movement
  movePlayer(p, x, z, speed, dt) {
    const n = Math.hypot(x, z);
    if (n > 1) {
      x /= n;
      z /= n;
    }
    const dx = x * speed - p.vx;
    const dz = z * speed - p.vz;
    const d = Math.hypot(dx, dz);
    const grip = (n < 0.05 ? 30 : 17) * lerp(0.75, 1, p.stamina);
    const change = Math.min(1, (grip * dt) / Math.max(1e-4, d));
    p.vx += dx * change;
    p.vz += dz * change;
    if (p.strike || p.swing > FOLLOW - 0.13) {
      const plant = Math.exp(-dt * 10);
      p.vx *= plant;
      p.vz *= plant;
    }
    const ox = p.x;
    const oz = p.z;
    p.x = clamp(p.x + p.vx * dt, -2.88, 2.88);
    p.z = clamp(p.z + p.vz * dt, 0.55, 9.3);
    this.tally[p.id].distance += Math.hypot(p.x - ox, p.z - oz);
  }
  moveToward(p, target, speed, dt) {
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    const d = Math.hypot(dx, dz);
    // Brake early enough to arrive in balance instead of slamming to a halt.
    const f = Math.min(1, Math.sqrt(2 * 15 * Math.max(0, d - 0.03)) / speed);
    this.movePlayer(
      p,
      d > 0.03 ? (dx / d) * f : 0,
      d > 0.03 ? (dz / d) * f : 0,
      speed,
      dt,
    );
  }
  steer(p, input, dt) {
    if (p.dive) {
      this.runDive(p, dt);
      return;
    }
    const speed = this.speedOf(p);
    const receiving = this.phase === 'rally' && this.turn === p.id;
    p.planAge -= dt;
    if (receiving && (p.planAge <= 0 || !p.plan)) {
      p.plan = this.findContact(p.id);
      p.planAge = p.human ? 0.05 : 0.09;
    }
    if (!receiving) p.plan = null;
    if (p.human) {
      const mode = this.footwork[p.id];
      const n = Math.hypot(input.x || 0, input.z || 0);
      if (n > 0.05) {
        p.manual = 0.25;
        let { x, z } = input;
        // Assisted feet bend the run gently towards a good hitting position.
        if (mode === 'assist' && receiving && p.plan) {
          const dx = p.plan.x - p.x;
          const dz = p.plan.z - p.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.1 && (x * dx + z * dz) / (n * d) > 0.35) {
            x = lerp(x, (dx / d) * n, 0.4);
            z = lerp(z, (dz / d) * n, 0.4);
          }
        }
        this.movePlayer(p, x, z, speed, dt);
        return;
      }
      if (p.manual > 0 || this.phase !== 'rally' || mode === 'manual') {
        if (input.recover) this.moveToward(p, recoverySpot(this, p), speed, dt);
        else this.movePlayer(p, 0, 0, speed, dt);
        return;
      }
      if (mode === 'assist') {
        const near =
          receiving && p.plan
            ? Math.hypot(p.plan.x - p.x, p.plan.z - p.z) < 1.3
            : false;
        if (near) this.moveToward(p, p.plan, speed * 0.75, dt);
        else if (!receiving || input.recover)
          this.moveToward(p, recoverySpot(this, p), speed * 0.75, dt);
        else this.movePlayer(p, 0, 0, speed, dt);
        return;
      }
    }
    if (this.phase !== 'rally') {
      this.movePlayer(p, 0, 0, speed, dt);
      return;
    }
    const seen = this.sinceHit > (p.human ? 0.2 : p.attrs.reaction);
    const goal =
      receiving && seen && p.plan
        ? { ...p.plan }
        : recoverySpot(this, p, receiving);
    if (!receiving) this.giveWay(p, goal);
    this.moveToward(p, goal, receiving ? speed : speed * 0.86, dt);
  }
  /** Recover around the other player's run to the ball, not through it. */
  giveWay(p, goal) {
    const o = this.players[1 - p.id];
    if (this.solo || !o.plan || this.phase !== 'rally') return;
    const gx = o.plan.x - o.x;
    const gz = o.plan.z - o.z;
    const len = Math.hypot(gx, gz);
    if (len < 0.4) return;
    const t = clamp(((p.x - o.x) * gx + (p.z - o.z) * gz) / (len * len), 0, 1);
    const nx = p.x - (o.x + gx * t);
    const nz = p.z - (o.z + gz * t);
    const d = Math.hypot(nx, nz);
    // Clearing well is a skill. Beginners admire their shot from the middle of the road.
    const care = p.human
      ? 1
      : lerp(0.1, 1, clamp((p.attrs.wits - 0.1) / 0.6, 0, 1));
    if (d > 0.95) return;
    const k = ((0.95 - d) * 1.6 * care) / Math.max(d, 0.08);
    goal.x = clamp(goal.x + nx * k, -2.8, 2.8);
    goal.z = clamp(goal.z + nz * k, 0.8, 9.1);
  }
  /** Players cannot stand inside each other; the one not hitting gives way. */
  separate(dt = 1 / 120) {
    if (this.solo) return;
    const [a, b] = this.players;
    if (a.dive || b.dive) return;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const d = Math.hypot(dx, dz);
    const gap = 0.78;
    if (d >= gap) return;
    const nx = d > 1e-3 ? dx / d : 1;
    const nz = d > 1e-3 ? dz / d : 0;
    // Running into somebody costs you pace: that is what makes a block a block.
    if (d < 0.7)
      for (const [p, s] of [
        [a, 1],
        [b, -1],
      ]) {
        const into = (p.vx * nx + p.vz * nz) * s;
        if (into <= 0) continue;
        const lost = into * Math.min(1, dt * 14) * s;
        p.vx -= nx * lost;
        p.vz -= nz * lost;
      }
    // Shoulder to shoulder, bodies give; only a real overlap is forced apart.
    const push = Math.max((gap - d) * Math.min(1, dt * 9), 0.4 - d);
    const share = this.turn === 0 ? 0.15 : 0.85;
    a.x = clamp(a.x - nx * push * share, -2.88, 2.88);
    a.z = clamp(a.z - nz * push * share, 0.55, 9.3);
    b.x = clamp(b.x + nx * push * (1 - share), -2.88, 2.88);
    b.z = clamp(b.z + nz * push * (1 - share), 0.55, 9.3);
  }
  tire(p, dt) {
    const pace = Math.hypot(p.vx, p.vz) / 4.2;
    const drain = lerp(0.11, 0.046, p.attrs.stamina);
    const rest = this.phase === 'rally' ? 0.006 : 0.09;
    p.stamina = clamp(
      p.stamina + (pace > 0.45 ? -drain * pace * pace : rest) * dt,
      0,
      1,
    );
  }

  // -------------------------------------------------------------------- step
  update(realDt, input = {}) {
    if (this.paused || this.phase === 'over') return;
    const real = clamp(realDt, 0, 1 / 30);
    const inputs = Array.isArray(input) ? input : [input, {}];
    let slow = 1;
    for (const p of this.players)
      if (p.focusTime > 0) {
        p.focusTime = Math.max(0, p.focusTime - real);
        if (!(this.players[0].human && this.players[1].human)) slow = 0.42;
      }
    if (this.drama > 0 && this.slowmo)
      slow = Math.min(
        slow,
        this.players[0].human && this.players[1].human ? 0.55 : 0.27,
      );
    this.slow = approach(this.slow, slow, real * (slow < this.slow ? 9 : 3.2));
    const dt = real * this.tempo * this.slow;
    this.drama = Math.max(0, this.drama - dt);
    this.clock += dt;
    this.elapsed += dt;
    this.sinceHit += dt;
    for (const p of this.players) {
      p.swing = Math.max(0, p.swing - dt);
      p.split = Math.max(0, p.split - dt);
      p.manual = Math.max(0, p.manual - dt);
      this.tire(p, dt);
    }
    if (this.phase === 'point' || this.phase === 'interval') {
      let settled = true;
      for (const p of this.players) {
        if (p.dive) {
          this.runDive(p, dt);
          settled = false;
        } else if (this.clock > 1.05 && !(this.solo && p.id)) {
          // Walk to the next serve instead of teleporting there.
          const spot = this.serveSpot(p.id);
          this.moveToward(p, spot, 2.7, dt);
          if (Math.hypot(p.x - spot.x, p.z - spot.z) > 0.3) settled = false;
          if (this.clock > 1.25) p.reaction = null;
          this.face(p, dt);
        } else this.movePlayer(p, 0, 0, 1, dt);
        this.aimPose(p);
      }
      this.separate(dt);
      this.rollBall(dt);
      if (
        this.phase === 'point' &&
        this.clock > this.pause &&
        (settled || this.clock > 4)
      ) {
        this.replaying = false;
        this.prepareServe();
      }
      return;
    }
    if (this.phase === 'idle') {
      this.steer(this.players[0], inputs[0] || {}, dt);
      if (!this.players[0].dive) this.face(this.players[0], dt);
      this.aimPose(this.players[0]);
      this.rollBall(dt);
      return;
    }
    this.players.forEach((p, id) => {
      if (this.solo && id === 1) return;
      this.steer(p, inputs[id] || {}, dt);
    });
    this.separate(dt);
    if (this.phase === 'ready') {
      const server = this.players[this.server];
      if (this.toss) this.toss.t = Math.min(TOSS, this.toss.t + dt);
      this.holdBall();
      for (const p of this.players) {
        this.face(p, dt);
        this.aimPose(p);
      }
      if (this.toss) {
        server.target = { x: this.ball.x, y: 1.02, z: this.ball.z };
        server.eta = TOSS - this.toss.t;
        server.prep = approach(server.prep, 1, dt * 11);
        server.windup = clamp(1 - (TOSS - this.toss.t) / SWING_LEAD, 0, 1);
        if (this.toss.t >= TOSS) this.serve(this.server, this.toss.intent);
      } else if (!server.human && this.clock > 1.15)
        this.intend(this.server, { power: 0.2 + this.rng() * 0.7 });
      return;
    }
    for (const p of this.players) {
      if (!p.dive) this.face(p, dt);
      this.aimPose(p);
    }
    const hitter = this.players[this.turn];
    if (!hitter.dive) this.watchLost(hitter);
    if (!this.solo && this.phase === 'rally')
      this.watchInterference(hitter, dt);
    if (this.phase !== 'rally') return;
    if (hitter.dive) {
      // In the air: runDive makes the contact.
    } else if (hitter.strike) {
      hitter.strike.left -= dt;
      hitter.windup = clamp(1 - hitter.strike.left / SWING_LEAD, 0, 1);
      if (hitter.strike.left <= 0) this.connect(hitter);
    } else {
      this.trySwing(hitter);
      if (!hitter.strike) this.tryDive(hitter);
    }
    this.fly(dt);
  }
  /** Where the body is heading for contact, which the animation leads into. */
  aimPose(p) {
    p.calm =
      this.phase === 'point' ||
      this.phase === 'interval' ||
      this.phase === 'over';
    p.asked = !!p.queue;
    p.spot = null;
    if (p.dive) {
      p.target = p.dive.point;
      p.eta = Math.max(0, p.dive.hitAt - p.dive.t);
    } else if (p.strike) {
      p.target = p.contact;
      p.eta = p.strike.left;
    } else if (p.plan && this.turn === p.id && this.phase === 'rally') {
      p.target = { x: p.plan.bx, y: p.plan.by, z: p.plan.bz };
      p.spot = { x: p.plan.x, z: p.plan.z };
      p.eta = p.plan.reachable ? Math.max(0, p.plan.at - this.elapsed) : 9;
    } else {
      p.target = null;
      p.eta = 9;
    }
  }
  /** Announce a ball that running cannot reach: the cue to throw yourself at it. */
  watchLost(p) {
    if (p.lost < 0 || !p.plan || this.sinceHit < 0.32 || !this.ball.frontHit)
      return;
    if (p.plan.reachable || p.strike) {
      p.lost = 0;
      return;
    }
    p.lost++;
    if (p.lost < 9) return;
    const c = this.findDive(p);
    if (!c) return;
    p.lost = -1;
    const able = this.canDive(p);
    this.emit('lost', {
      id: p.id,
      human: p.human,
      willDive: able && p.willDive,
      able,
    });
    // A breath of slow motion, so there is time to swipe for it.
    if (p.human && able && !p.queue) this.drama = Math.max(this.drama, 0.16);
  }
  get pause() {
    return this.solo ? 1.1 : this.replaying ? 1.5 : 2;
  }
  connect(p) {
    const { shot } = p.strike;
    const strike = p.strike;
    const value = this.comfort(p, this.ball);
    p.windup = 0;
    if (value < 0) {
      // Only a late change of direction or a nick can get here: a clean miss.
      p.strike = null;
      p.queue = null;
      p.whiff = true;
      p.swing = FOLLOW;
      this.emit('miss', { id: p.id });
      return;
    }
    const { quality, grade, stretch } = this.grade(p, strike);
    if (!p.human) {
      const slip =
        stretch * 0.07 * (1.25 - p.attrs.accuracy) +
        (1 - p.attrs.accuracy) * 0.03;
      if (this.rng() < slip) {
        p.strike = null;
        p.whiff = true;
        p.swing = FOLLOW;
        this.emit('miss', { id: p.id });
        return;
      }
    }
    this.strikeBall(p.id, shot.type, shot, quality, grade);
  }
  face(p, dt) {
    const receiving = this.phase === 'rally' && this.turn === p.id;
    const b = this.ball;
    const d = Math.hypot(p.x - b.x, p.z - b.z);
    const near = receiving && b.frontHit && d < 4.6;
    p.prep = approach(p.prep, near ? 1 : 0, dt * (near ? 5.5 : 4));
    if (p.swing === 0 && !p.strike && p.stance === 'strike') p.stance = 'ready';
    if (p.swing === 0 && !p.strike) {
      if (near && p.plan) p.side = p.plan.bx - p.plan.x < 0 ? -1 : 1;
      p.stance = near
        ? 'prepare'
        : Math.hypot(p.vx, p.vz) > 0.3
          ? 'move'
          : 'ready';
    }
    const turn = near || p.swing > 0.1 || p.strike ? -p.side * 1.28 : 0;
    // Watch the ball while waiting on the T.
    const watch = turn || clamp(Math.atan2(p.x - b.x, p.z - b.z), -1.1, 1.1);
    p.facing += wrapAngle(watch - p.facing) * Math.min(1, dt * 11);
  }
  fly(dt) {
    const b = this.ball;
    const speed = Math.hypot(b.vx, b.vy, b.vz);
    const result = flightStep(b, dt, this.physics);
    for (const surface of result.events) {
      if (surface === 'nick') {
        this.tally[this.lastHit].nicks++;
        this.emit('nick', { id: this.lastHit, x: b.x, z: b.z });
      } else
        this.emit('bounce', {
          surface,
          x: b.x,
          y: b.y,
          z: b.z,
          speed,
          first: surface === 'floor' && b.bounces === 1,
          by: this.lastHit,
        });
    }
    if (!result.fault) return;
    if (result.fault === 'Tin')
      Object.assign(b, { vz: 1.4 + this.rng(), vx: b.vx * 0.2, vy: 0.4, z: R });
    if (result.fault === 'Out') {
      b.vz *= b.z < 1 ? -0.4 : 0.3;
      b.vx *= 0.3;
    }
    this.emit('dead', { reason: result.fault, x: b.x, y: b.y, z: b.z, speed });
    this.award(
      result.fault === 'Double bounce' ? this.lastHit : 1 - this.lastHit,
      result.fault,
    );
  }
  rollBall(dt) {
    if (looseStep(this.ball, dt) === 'floor')
      this.emit('bounce', {
        surface: 'floor',
        x: this.ball.x,
        y: R,
        z: this.ball.z,
        speed: 3,
        loose: true,
      });
  }

  // --------------------------------------------------------------- for display
  /** Where and when this player will meet the ball, for the timing ring. */
  forecast(id = 0) {
    const p = this.players[id];
    if (this.phase !== 'rally' || this.turn !== id || !p.plan) return null;
    return {
      t: Math.max(0, p.plan.at - this.elapsed),
      x: p.plan.bx,
      y: p.plan.by,
      z: p.plan.bz,
      reachable: p.plan.reachable,
    };
  }
  /** The path a shot would take if struck now, or from the forecast contact. */
  shotPreview(id = 0, intent = this.preview[id]) {
    if (!intent) return null;
    const p = this.players[id];
    const b = this.ball;
    if (this.phase === 'ready') {
      if (this.server !== id) return null;
      const x = -this.serveSide[id] * 0.95;
      return planShot(b, { type: 'serve', x, power: intent.power });
    }
    if (this.phase !== 'rally' || this.turn !== id) return null;
    const from = p.plan
      ? { x: p.plan.bx, y: p.plan.by, z: p.plan.bz }
      : { x: b.x, y: Math.max(0.3, b.y), z: b.z };
    return planShot({ ...b, ...from }, intent, this.physics);
  }
}
