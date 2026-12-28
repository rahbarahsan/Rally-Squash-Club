// Feet that think ahead. A foot in the air lands where the body is going to be, the
// body passes over it, and only then does it leave the floor again. Each foot is held
// by its ball, so it can pivot and lift its heel without sliding.
import { clamp, lerp, smooth, wrapAngle } from '../core/court.js';
import { foresee } from '../core/glide.js';
import { Spring, bearing, ease } from './spring.js';

/** The height of a step, from floor to floor. */
const arc = (t) => Math.pow(Math.sin(Math.pow(t, 0.85) * Math.PI), 2);
/** How far a planted foot may turn in and out from the hips, in radians. */
const TURN_IN = 0.28;
const TURN_OUT = 0.82;

const newFoot = (side) => ({
  side,
  /** The ball of the foot on the floor, and which way it points. */
  bx: 0,
  bz: 0,
  yaw: 0,
  /** Height of the ball of the foot, and the angle of the sole: heel up is positive. */
  lift: 0,
  pitch: 0,
  /** 0 on the floor, then 0..1 through the air. */
  swing: 0,
  /** Steps a second, were it to keep this up. */
  pace: 4,
  from: { x: 0, z: 0, yaw: 0, pitch: 0 },
  to: { x: 0, z: 0, yaw: 0 },
  clear: 0.05,
  kick: 0,
  toeUp: 0,
  spin: new Spring(),
  sole: new Spring(),
  held: new Spring(),
  tx: new Spring(),
  tz: new Spring(),
  tyaw: new Spring(),
  sx: new Spring(),
  sz: new Spring(),
  sy: new Spring(),
  /** The ankle, worked out from the rest. */
  x: 0,
  z: 0,
  up: 0,
  landed: false,
});

export class Footwork {
  constructor(size) {
    /** From the ankle forward to the ball of the foot, and up from the floor. */
    this.reach = Math.max(0.1, -size.ball.z);
    this.ankle = size.ankle;
    this.scale = size.top / 1.8;
    this.feet = null;
    this.lunging = false;
    this.lead = 0;
    /** -1 left foot forward, 1 right foot forward. */
    this.stride = 0;
  }
  /** Stand still, feet under the hips. */
  stand(p, yaw, calm = 0) {
    this.feet = [newFoot(-1), newFoot(1)];
    for (const f of this.feet) {
      const h = this.home(f.side, p, yaw, 0, calm);
      Object.assign(f, { bx: h.x, bz: h.z, yaw: h.yaw });
      f.spin.set(f.yaw);
      this.seat(f);
    }
    this.lunging = false;
    this.split = 0;
  }
  /** Where a foot rests when the hips are at `at`. */
  home(side, at, yaw, run, calm = 0) {
    const wide = lerp(lerp(0.215, 0.115, calm), 0.075, run) * this.scale;
    const out = side * wide;
    const fwd = 0.07;
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    return {
      x: at.x + c * out - s * fwd,
      z: at.z - s * out - c * fwd,
      yaw: yaw - side * lerp(lerp(0.24, 0.16, calm), 0.04, run),
    };
  }
  /** The ankle follows from the ball of the foot, which is what grips the floor. */
  seat(f, push = 0) {
    const a = f.pitch + push;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const back = this.reach * c - this.ankle * Math.max(0, s) * 0.6;
    f.x = f.bx + Math.sin(f.yaw) * back;
    f.z = f.bz + Math.cos(f.yaw) * back;
    f.up =
      f.lift +
      (a > 0 ? this.reach * s : -0.05 * s) +
      this.ankle * (c - 1) * 0.6;
  }
  begin(f, dur, to, { clear = 0.05, kick = 0, toeUp = 0 } = {}) {
    f.swing = 1e-3;
    f.pace = 1 / dur;
    f.from = { x: f.bx, z: f.bz, yaw: f.yaw, pitch: f.pitch };
    f.to = { ...to };
    Object.assign(f, { clear, kick, toeUp, next: null });
    f.tx.set(to.x);
    f.tz.set(to.z);
    f.tyaw.set(to.yaw);
  }

  /**
   * `c`: { yaw, hip, hipGoal, calm, run, hit }. `hit`, when a stroke is near, is
   * { eta, tau, spot, yaw, side, low, short }: seconds to contact, stroke time, where
   * the body will be, which way it will face, and how far it has to stretch.
   */
  step(p, dt, c) {
    const speed = Math.hypot(p.vx, p.vz);
    if (!c.hit) this.lunging = false;
    if (this.hop(p, c, speed, dt)) return;
    if (c.hit?.tau >= 0) this.hold(p, c);
    else if (!c.hit || !this.lunge(p, c)) this.travel(p, c, speed);
    for (const f of this.feet) this.carry(f, p, c, speed, dt);
    this.measure(p, c);
  }

  // ------------------------------------------------------------------ deciding
  /** The little jump as the other player hits, so both feet are ready to go. */
  hop(p, c, speed, dt) {
    const [L, R] = this.feet;
    const starting = p.split > 0.2 && !(this.split > 0.2);
    this.split = p.split;
    if (starting && !c.calm && speed < 1.5 && !L.swing && !R.swing) {
      const at = foresee(p, 0.2);
      for (const f of this.feet) {
        const h = this.home(f.side, at, bearing(c.hip, c.hipGoal, 0.7), 0);
        // A touch wider than usual: that is the point of it.
        h.x += Math.cos(c.hip) * f.side * 0.045;
        h.z -= Math.sin(c.hip) * f.side * 0.045;
        this.begin(f, 0.19, h, { clear: 0.05 });
        f.fixed = true;
      }
    }
    if (!(L.fixed && L.swing) && !(R.fixed && R.swing)) return false;
    for (const f of this.feet) this.carry(f, p, c, speed, dt);
    this.measure(p, c);
    return true;
  }
  /** Which foot is worse placed for where the body is going, and by how much. */
  travel(p, c, speed) {
    const { feet } = this;
    const { hit } = c;
    const pace = clamp(speed / 3.6, 0, 1);
    const air = lerp(lerp(0.29, 0.21, pace), 0.34, c.calm);
    const floor = lerp(lerp(0.28, 0.17, pace), 0.42, c.calm);
    const at = foresee(p, air);
    const v = Math.hypot(at.vx, at.vz);
    const yaw = bearing(c.hip, c.hipGoal, 0.8);
    const [L, R] = feet;
    const airborne = L.swing > 0 ? L : R.swing > 0 ? R : null;
    Object.assign(this, { air, floor });

    if (v < 0.5 && speed < 1) {
      // Coming to rest: tidy up whichever foot is furthest from home.
      if (airborne) return;
      const rest = foresee(p, 0.45);
      const goals = feet.map((f) => this.resting(f, p, c, yaw));
      const need = feet.map((f, i) => {
        const off = Math.hypot(goals[i].x - f.bx, goals[i].z - f.bz);
        const twist = Math.abs(wrapAngle(goals[i].yaw - f.yaw));
        return off / 0.1 + Math.max(0, twist - 0.3) / 0.45;
      });
      // On a tie, the foot on the side we are moving to goes first.
      const drift =
        (rest.x - p.x) * Math.cos(yaw) - (rest.z - p.z) * Math.sin(yaw);
      const i = need[0] + (drift < 0 ? 0.3 : 0) > need[1] ? 0 : 1;
      if (need[i] < 1) return;
      const g = goals[i];
      const off = Math.hypot(g.x - feet[i].bx, g.z - feet[i].bz);
      this.begin(feet[i], clamp(0.17 + off * 0.2, 0.18, 0.3), g, {
        clear: 0.03 + off * 0.07,
      });
      feet[i].next = 'home';
      return;
    }

    // Moving: how far each foot will trail behind its own side of the hips by the time
    // a step taken now would land.
    const dx = at.x - p.x || at.vx;
    const dz = at.z - p.z || at.vz;
    const len = Math.hypot(dx, dz) || 1;
    const [ux, uz] = [dx / len, dz / len];
    const run = c.run;
    const trail = feet.map((f) => {
      const h = this.home(f.side, at, yaw, run, c.calm);
      return (h.x - f.bx) * ux + (h.z - f.bz) * uz;
    });
    let next = trail[0] > trail[1] ? 0 : 1;
    if (Math.abs(trail[0] - trail[1]) < 0.07 && !airborne)
      next = this.opening(p, c, ux, uz, hit);
    if (airborne) {
      // Both feet leave the floor for an instant, but only at a run.
      const last = airborne === L ? 0 : 1;
      if ((1 - airborne.swing) / airborne.pace > 0.045 * run) return;
      next = 1 - last;
    }
    const stay = 1 - next;
    const limit = v * floor * 0.5 + 0.07;
    const behind = airborne ? trail[next] - v * air : trail[stay];
    if (behind < limit && trail[next] < limit + 0.62) return;
    const f = feet[next];
    const span = clamp(trail[next] + v * floor * 0.5, 0, 1.6);
    this.begin(f, air, this.landing(f, at, yaw, c), {
      clear: 0.035 + span * 0.05 + run * pace * 0.05,
      kick: run * pace * 0.75,
      toeUp: 0.14 * run,
    });
    f.next = 'run';
  }
  /** The first step from a standing start, chosen so the right foot arrives in front. */
  opening(p, c, ux, uz, hit) {
    const side = ux * Math.cos(c.hip) - uz * Math.sin(c.hip) > 0 ? 1 : 0;
    const go = p.goal ? Math.hypot(p.goal.x - p.x, p.goal.z - p.z) : 0;
    if (go < 0.95) return side;
    if (hit || p.spot) {
      const lead = (p.side || 1) > 0 ? 0 : 1;
      const steps = Math.max(1, Math.round((go - 0.35) / 0.85));
      return steps % 2 ? lead : 1 - lead;
    }
    // Otherwise cross over: push off the near foot and swing the far one through.
    return 1 - side;
  }
  /** Ahead of the hips by half of what they will cover while this foot is down. */
  landing(f, at, yaw, c) {
    // Slowing down, the feet spread again, ready to stop.
    const still = Math.hypot(at.vx, at.vz);
    const h = this.home(f.side, at, yaw, c.run * smooth(still / 2.4), c.calm);
    h.x += at.vx * this.floor * 0.5;
    h.z += at.vz * this.floor * 0.5;
    return h;
  }

  // ------------------------------------------------------------- the last two steps
  /** A spot in the hitting stance: `along` towards the ball, `across` to the right. */
  stance(hit, along, across) {
    const [c, s] = [Math.cos(hit.yaw), Math.sin(hit.yaw)];
    return {
      x: hit.spot.x - s * along + c * across,
      z: hit.spot.z - c * along - s * across,
    };
  }
  /** Side-on and coiled, weight back, before stepping in. */
  waiting(f, hit) {
    const lead = f === this.feet[hit.side > 0 ? 0 : 1];
    return {
      ...this.stance(hit, lead ? 0.2 : -0.16, f.side * 0.13),
      yaw: hit.yaw + hit.side * (lead ? 0.24 : -0.26),
    };
  }
  /** Step into the ball. True once the last stride has begun. */
  lunge(p, c) {
    const { hit } = c;
    const { feet } = this;
    if (!this.lunging) {
      let i = hit.side > 0 ? 0 : 1;
      const other = feet[1 - i];
      const left = hit.eta - 0.03;
      const far = (f) => {
        const t = this.striding(f, hit);
        return Math.hypot(t.x - f.bx, t.z - f.bz);
      };
      const time = (f) => clamp(0.13 + far(f) * 0.17, 0.16, 0.32);
      if (other.swing > 0) {
        const wait = (1 - other.swing) / other.pace;
        // No time to land that foot and swing the other through: hit off this one.
        if (left - wait < 0.13) i = 1 - i;
        else if (left - wait > time(feet[i])) return false;
        else if (wait > 0.02) return true;
      } else if (left > time(feet[i])) return false;
      const f = feet[i];
      this.lunging = true;
      this.lungeSide = hit.side;
      this.lead = i;
      if (f.swing > 0) {
        // Already in the air: this step becomes the lunge.
        f.clear = Math.min(f.clear, 0.09);
      } else
        this.begin(f, clamp(left, 0.12, 0.34), this.striding(f, hit), {
          clear: 0.045 + far(f) * 0.05,
        });
      f.toeUp = 0.2;
      f.kick = 0;
      f.next = 'lunge';
    }
    return true;
  }
  striding(f, hit) {
    const natural = f === this.feet[hit.side > 0 ? 0 : 1];
    return {
      ...this.stance(
        hit,
        0.36 + hit.low * 0.1 + hit.short * 0.8,
        f.side * (natural ? 0.1 : 0.06),
      ),
      yaw: hit.yaw + hit.side * 0.26,
    };
  }
  /** Through the ball: stay put, unless something has left a foot out of reach. */
  hold(p, c) {
    for (const f of this.feet) {
      if (f.swing) continue;
      const off = Math.hypot(f.bx - p.x, f.bz - p.z);
      if (off > 1.25 && !this.feet.some((o) => o.swing))
        this.begin(f, 0.2, this.home(f.side, p, c.hip, 0), { clear: 0.05 });
    }
  }

  // -------------------------------------------------------------------- moving
  carry(f, p, c, speed, dt) {
    if (f.swing > 0) this.fly(f, p, c, dt);
    else this.press(f, p, c, speed, dt);
    this.seat(f);
  }
  /** Where a foot in the air should come down, or null to leave it be. */
  aim(f, p, c, rest) {
    if (f.next === 'lunge') {
      // The ball went to the other side after all: finish the step and think again.
      if (c.hit?.side === this.lungeSide) return this.striding(f, c.hit);
      this.lunging = false;
      return null;
    }
    const yaw = bearing(c.hip, c.hipGoal, 0.8);
    if (f.next === 'run') return this.landing(f, foresee(p, rest), yaw, c);
    return this.resting(f, p, c, yaw);
  }
  /** A foot's place once the body stops: side-on if there is a ball to wait for. */
  resting(f, p, c, yaw) {
    const at = foresee(p, 0.42);
    const { hit } = c;
    if (hit && Math.hypot(hit.spot.x - at.x, hit.spot.z - at.z) < 0.3)
      return this.waiting(f, hit);
    return this.home(f.side, at, yaw, 0, c.calm);
  }
  fly(f, p, c, dt) {
    // A lunge hurries or hangs so that it lands just before the strings meet the ball.
    if (f.next === 'lunge' && c.hit?.tau < 0) {
      const due = (1 - f.swing) / Math.max(0.04, c.hit.eta - 0.03);
      f.pace += (clamp(due, 2, 9) - f.pace) * (1 - Math.exp(-dt * 16));
    }
    f.swing = Math.min(1, f.swing + dt * f.pace);
    const t = f.swing;
    const rest = (1 - t) / f.pace;
    // Keep aiming at where the body will be, but settle before touching down.
    const open = 1 - smooth((t - 0.5) / 0.36);
    const goal = open > 0 && !f.fixed ? this.aim(f, p, c, rest) : null;
    if (goal) {
      const { to } = f;
      to.x = f.tx.to(lerp(to.x, goal.x, open), 19, dt);
      to.z = f.tz.to(lerp(to.z, goal.z, open), 19, dt);
    }
    // Feet can go on turning in the air for a little longer.
    if (!f.fixed) {
      const late = 1 - smooth((t - 0.68) / 0.26);
      const yaw = goal?.yaw ?? this.home(f.side, p, c.hip, c.run, c.calm).yaw;
      f.to.yaw = f.tyaw.to(bearing(f.to.yaw, yaw, late), 19, dt);
    }
    const go = ease(t);
    f.bx = lerp(f.from.x, f.to.x, go);
    f.bz = lerp(f.from.z, f.to.z, go);
    f.yaw = f.from.yaw + wrapAngle(f.to.yaw - f.from.yaw) * go;
    f.lift = arc(t) * f.clear;
    // Off the toe, heel to the back of the thigh, then down heel first.
    f.pitch = f.sole.to(
      f.from.pitch * (1 - ease(t * 1.2)) +
        f.kick * Math.pow(Math.sin(Math.min(1, t * 1.15) * Math.PI), 2) -
        f.toeUp * ease((t - 0.5) / 0.35),
      42,
      dt,
    );
    f.spin.set(f.yaw);
    if (t < 1) return;
    Object.assign(f, { swing: 0, landed: true, fixed: false, lift: 0 });
  }
  /** On the floor: the heel peels as the body goes past, and the foot pivots to follow. */
  press(f, p, c, speed, dt) {
    f.lift = 0;
    const past =
      speed > 0.4 ? ((p.x - f.bx) * p.vx + (p.z - f.bz) * p.vz) / speed : 0;
    let peel =
      smooth((past - 0.02) / 0.42) * 0.85 * smooth((speed - 0.5) / 1.5);
    const back = c.hit && f !== this.feet[this.lead] && this.lunging;
    if (back) peel = Math.max(peel, 0.5 + clamp(c.hit.short, 0, 0.5) * 0.7);
    // Turned further than an ankle can go: swivel on the ball of the foot.
    const twist = wrapAngle(f.yaw - c.hip) * -f.side;
    const over =
      twist > TURN_OUT
        ? twist - TURN_OUT
        : twist < -TURN_IN
          ? twist + TURN_IN
          : 0;
    f.yaw = f.spin.turn(f.yaw + over * f.side, 22, dt);
    peel = Math.max(peel, smooth(Math.abs(over) / 0.2) * 0.3);
    f.pitch = f.sole.to(peel, 20, dt);
  }
  /** How far one foot is in front of the other, for the arms to answer. */
  measure(p, c) {
    const ahead = (f) =>
      -(f.bx - p.x) * Math.sin(c.hip) - (f.bz - p.z) * Math.cos(c.hip);
    const [L, R] = this.feet;
    this.stride = clamp((ahead(R) - ahead(L)) / 0.8, -1, 1);
  }
}
