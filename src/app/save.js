// Everything the player keeps: settings, ladder stars, wardrobe, records.
import { RIVALS, TIERS } from '../core/rivals.js';
import {
  DEFAULT_WARDROBE,
  EXTRAS,
  KITS,
  RACKETS,
  TRAILS,
} from '../core/gear.js';
import { KEYS } from './keys.js';

const KEY = 'rally-squash-club-4';
export const DEFAULTS = {
  version: 5,
  intro: false,
  settings: {
    footwork: 'auto',
    mouse: 'off',
    swipeSize: 1,
    hand: 'right',
    camera: 'court',
    guides: true,
    replays: true,
    slowmo: true,
    lets: 'auto',
    dives: true,
    safety: false,
    tempo: 1,
    level: 0,
    quality: 'auto',
    shake: true,
    bigText: false,
    pace: false,
    ball: 'auto',
    master: 0.9,
    effects: 1,
    crowd: 0.8,
    music: 0.55,
    rumble: true,
    keys: { ...KEYS },
  },
  wardrobe: { ...DEFAULT_WARDROBE },
  owned: { kit: [], racket: [], trail: [], extra: [] },
  dots: 0,
  ladder: {},
  drills: {},
  daily: { day: null, score: 0, marks: [], streak: 0, best: 0, played: 0 },
  stats: {
    matches: 0,
    won: 0,
    points: 0,
    pointsWon: 0,
    hits: 0,
    perfect: 0,
    winners: 0,
    nicks: 0,
    dives: 0,
    volleys: 0,
    longest: 0,
    metres: 0,
    minutes: 0,
  },
  achievements: {},
  /** The last quick match asked for, to offer again. */
  quick: { rival: null, venue: 'club', format: 'short' },
  /** Where the picture settled on this device: see view/governor.js. */
  picture: { from: null, at: 0 },
};
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
/** Fill gaps in an older or damaged save without losing what is there. */
export function mend(saved, base = DEFAULTS) {
  const out = {};
  for (const [k, v] of Object.entries(base)) {
    const has = saved?.[k];
    if (plain(v) && Object.keys(v).length)
      out[k] = mend(plain(has) ? has : {}, v);
    else if (has === undefined || (v !== null && typeof has !== typeof v))
      out[k] = structuredClone(v);
    else out[k] = has;
  }
  // Open-ended maps keep entries the defaults do not know about.
  if (plain(saved))
    for (const k of Object.keys(saved)) if (!(k in out)) out[k] = saved[k];
  return out;
}

export class Save {
  constructor(store = safeStorage()) {
    this.store = store;
    let saved = null;
    try {
      saved = JSON.parse(store.getItem(KEY) || 'null');
    } catch {}
    this.fresh = !saved;
    this.data = mend(saved);
    // Version 5 made keys the normal way to play on a computer.
    if (saved && !(saved.version >= 5)) this.data.settings.mouse = 'off';
    this.data.version = DEFAULTS.version;
  }
  write() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 200);
  }
  flush() {
    clearTimeout(this.timer);
    try {
      this.store.setItem(KEY, JSON.stringify(this.data));
    } catch {}
  }
  reset() {
    const { settings } = this.data;
    this.data = mend({ settings });
    this.flush();
  }

  // ---------------------------------------------------------------- ladder
  record(id) {
    return (
      this.data.ladder[id] || { stars: [false, false, false], won: 0, lost: 0 }
    );
  }
  beaten(id) {
    return this.record(id).stars[0];
  }
  stars(id) {
    return this.record(id).stars.filter(Boolean).length;
  }
  get totalStars() {
    return RIVALS.reduce((n, r) => n + this.stars(r.id), 0);
  }
  /** First rival still to beat, or null once the ladder is climbed. */
  get next() {
    return RIVALS.find((r) => !this.beaten(r.id)) || null;
  }
  unlocked(id) {
    const at = RIVALS.findIndex((r) => r.id === id);
    return at <= 0 || this.beaten(RIVALS[at - 1].id);
  }
  get rank() {
    return RIVALS.filter((r) => this.beaten(r.id)).length;
  }
  get tier() {
    return TIERS.find((t) => t.venue === (this.next || RIVALS.at(-1)).venue);
  }
  /** Merge a ladder result. Returns which stars and dots are new. */
  settle(id, met, won) {
    const old = this.record(id);
    const stars = old.stars.map((had, i) => had || !!met[i]);
    const fresh = stars.map((has, i) => has && !old.stars[i]);
    this.data.ladder[id] = {
      stars,
      won: old.won + (won ? 1 : 0),
      lost: old.lost + (won ? 0 : 1),
    };
    return { stars, fresh };
  }
  earn(n) {
    this.data.dots = Math.max(0, this.data.dots + Math.round(n));
    this.write();
  }

  // ------------------------------------------------------------------ shop
  /** 'owned', 'locked' (earned from a rival), or the price in dots. */
  status(kind, item) {
    if (item.unlock)
      return this.stars(item.unlock.rival) >= item.unlock.stars
        ? 'owned'
        : 'locked';
    if (!item.cost || this.data.owned[kind].includes(item.id)) return 'owned';
    return item.cost;
  }
  buy(kind, item) {
    const price = this.status(kind, item);
    if (typeof price !== 'number' || price > this.data.dots) return false;
    this.data.dots -= price;
    this.data.owned[kind].push(item.id);
    this.write();
    return true;
  }
}
export const SHOP = {
  kit: KITS,
  racket: RACKETS,
  trail: TRAILS,
  extra: EXTRAS,
};

function safeStorage() {
  try {
    const s = globalThis.localStorage;
    s.setItem('rally-test', '1');
    s.removeItem('rally-test');
    return s;
  } catch {
    // Private windows: play on, just without saving.
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  }
}
