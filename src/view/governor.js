// Decides how much picture a device can draw at full speed. It is only told how long
// things take and answers with a step on a ladder, best picture first, so all of it
// can be tested without a screen.

/** Frames further apart than this make a rally stutter, in milliseconds. */
const STUTTER = 19.5;
/** What one frame should cost, leaving a little of a sixtieth of a second to spare. */
const GOAL = 12;
/** Waiting for the graphics to finish takes time too, so a first look is forgiving. */
const FINE = 20;

const SCALES = {
  high: [1, 0.84, 0.7],
  medium: [1, 0.84, 0.7],
  low: [1, 0.84, 0.7, 0.58, 0.5],
};
/** How sharp each quality draws before scaling. */
export const SHARP = { low: 1, medium: 1.5, high: 2 };
/** Roughly what a pixel costs in each: reflections, glow and shadows come off in turn. */
const PIXEL = { low: 0.6, medium: 1, high: 1.6 };

/** Every step from `start` down. A quality the player chose never changes, only its size. */
export function ladder(start, auto = true) {
  const all = ['high', 'medium', 'low'];
  const names = auto ? all.slice(all.indexOf(start)) : [start];
  return names.flatMap((quality) =>
    (auto ? SCALES[quality] : SCALES.low).map((scale) => ({ quality, scale })),
  );
}
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

export class Governor {
  /** `at` is the step that suited this device last time; `dpr` how sharp its screen is. */
  constructor({ start = 'medium', auto = true, at = 0, dpr = 2 } = {}) {
    this.steps = ladder(start, auto);
    this.dpr = dpr;
    this.at = Math.min(this.steps.length - 1, Math.max(0, at));
    // One better picture may be tried again: the last visit could have been a bad day.
    this.top = Math.max(0, this.at - 1);
    this.gaps = [];
    this.costs = [];
    this.good = 0;
    this.climbed = false;
    this.skip = 0;
    this.probing = false;
    this.sure = false;
    this.held = false;
  }
  get step() {
    return this.steps[this.at];
  }
  /** How much work the pixels of a step are, compared with others. */
  load({ quality, scale }) {
    const sharp = Math.min(this.dpr, SHARP[quality]) * scale;
    return sharp * sharp * PIXEL[quality];
  }
  /**
   * Time the next few frames properly. `sure` says frames are already known to be
   * late, so a cost that only just fits is not good enough.
   */
  probe(sure = false) {
    this.costs = [];
    this.skip = 3;
    this.sure = sure;
    this.probing = true;
  }
  move(at) {
    if (at === this.at) return false;
    this.at = at;
    this.gaps = [];
    this.good = 0;
    return true;
  }
  /** The gap since the frame before. True when the picture should change. */
  frame(ms) {
    if (ms > 250) {
      this.gaps = [];
      return false;
    }
    this.gaps.push(ms);
    if (this.gaps.length < 40) return false;
    const typical = median(this.gaps);
    this.gaps = [];
    if (typical > STUTTER) {
      this.good = 0;
      if (!this.held) this.probe(true);
      return false;
    }
    this.held = false;
    // Smooth for ten seconds or so: a better picture may fit after all.
    if (++this.good < 15) return false;
    this.climbed = this.at > this.top;
    return this.climbed && this.move(this.at - 1);
  }
  /** What one frame cost, processor and graphics together. True as above. */
  cost(ms) {
    if (this.skip > 0) {
      this.skip--;
      return false;
    }
    this.costs.push(ms);
    if (this.costs.length < 5) return false;
    const typical = median(this.costs);
    this.probing = false;
    this.gaps = [];
    if (typical <= (this.sure ? GOAL : FINE)) {
      // Quick to draw, yet late to arrive: a battery saver, or a busy phone. Making the
      // picture worse would change nothing, so leave it alone.
      this.held = this.sure;
      return false;
    }
    if (this.at === this.steps.length - 1) {
      this.held = true;
      return false;
    }
    // Aim straight for the step that should fit instead of creeping towards it, unless
    // the one below is where we just came from and is known to be fine.
    const room = this.load(this.step) * (GOAL / typical);
    let at = this.at + 1;
    if (!this.climbed)
      while (at < this.steps.length - 1 && this.load(this.steps[at]) > room)
        at++;
    this.climbed = false;
    this.top = this.at + 1;
    return this.move(at);
  }
}
