// What the menus look at: the court from above with your player on it, or one player
// standing for a portrait.
import { SquashGame } from '../core/engine.js';
import { VENUES } from '../view/venues.js';
import { wardrobeLook } from '../core/gear.js';

export class Backdrop {
  constructor(app) {
    this.app = app;
    this.stage = app.stage;
    this.game = new SquashGame({ mode: 'drill', humans: [true, false] });
    this.game.hide = [false, true];
    this.game.players[1].x = 40;
    this.goal = { x: 0, z: 5.6 };
    this.kind = null;
  }
  get look() {
    return wardrobeLook(this.app.save.data.wardrobe);
  }
  /** Show `look` at `venue`. Rebuilds only what changed. */
  dress(venue, look = this.look) {
    const key = JSON.stringify(look);
    if (this.stage.venueId !== venue) this.stage.setVenue(venue);
    if (this.stage.dressed !== key) {
      this.stage.setLooks([look]);
      this.stage.dressed = key;
    }
    const v = VENUES[venue];
    this.app.sound.setRoom(venue);
    this.app.sound.setMurmur(v.crowd * 0.25);
  }
  show(kind, { cut = false } = {}) {
    const p = this.game.players[0];
    if (this.kind !== kind || cut) {
      // Upright phones leave little room, so the camera needs a longer run-up there.
      const z = innerHeight > innerWidth ? 7.4 : 4.6;
      if (kind === 'portrait')
        Object.assign(p, { x: 0, z, vx: 0, vz: 0, facing: 0, calm: true });
      for (const a of this.stage.people) a.pose.feet = null;
      this.game.ball.x = 0;
    }
    this.kind = kind;
    this.stage.rig.set(kind, { cut });
    this.stage.setZones([]);
  }
  /** Send the player to a spot on the court. */
  send(x, z) {
    this.goal = { x, z };
  }
  tick(dt, t) {
    this.app.controls.poll(t);
    const g = this.game;
    const p = g.players[0];
    const input = { x: 0, z: 0 };
    if (this.kind === 'plan') {
      const dx = this.goal.x - p.x;
      const dz = this.goal.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.12)
        Object.assign(input, {
          x: (dx / d) * Math.min(1, d * 1.6),
          z: (dz / d) * Math.min(1, d * 1.6),
        });
    }
    // The ball is out of sight, but it is what the eyes follow.
    const face =
      this.kind === 'portrait'
        ? { x: Math.sin(t * 0.0005) * 0.7, y: 1.5, z: 0.2 }
        : { x: this.goal.x * 1.6, y: 0.4, z: this.goal.z - 4 };
    Object.assign(g.ball, { vx: 0, vy: 0, vz: 0 }, face);
    p.stamina = 1;
    g.update(dt, [input, {}]);
    g.drainEvents();
    p.calm = this.kind !== 'plan';
    if (p.calm) p.facing *= Math.exp(-dt * 6);
    Object.assign(g.ball, face);
    g.noBall = true;
    this.stage.render(g, dt, { bare: true });
  }
}
