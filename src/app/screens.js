// Every screen outside play. Panels are built like a front wall: plaster, a red line
// along the top, and the action in the tin along the bottom.
import { ACHIEVEMENTS } from '../core/achievements.js';
import {
  DRILLS,
  MEDALS,
  dayKey,
  medalFor,
  shareText,
  wallText,
} from '../core/drills.js';
import {
  BODIES,
  EXTRAS,
  EYES,
  HAIR_COLORS,
  HAIR_STYLES,
  KITS,
  RACKETS,
  SKINS,
  TRAILS,
  kitById,
  racketById,
} from '../core/gear.js';
import { FORMATS } from '../core/engine.js';
import { RIVALS, TIERS, goalsFor, rivalById } from '../core/rivals.js';
import notices from '../../THIRD_PARTY_NOTICES.md';
import { VENUES } from '../view/venues.js';
import {
  ICONS,
  chipGrid,
  dots,
  fill,
  h,
  levelRow,
  rich,
  squash,
  stepRow,
  svg,
} from './dom.js';
import { swipeGlyph } from './hud.js';
import {
  HALVES,
  KEYS,
  KEY_GROUPS,
  capsFor,
  howToAim,
  keyName,
} from './keys.js';
import { VERSION, fullscreen, playLink, share, turning } from './platform.js';

const stars = (list) =>
  h(
    'span.stars',
    { 'aria-label': `${list.filter(Boolean).length} of 3 stars` },
    list.map((on) => h(`i${on ? '.on' : ''}`, {}, svg(ICONS.star, 20))),
  );
const back = (app, to = 'home') =>
  h(
    'button.back',
    { 'aria-label': 'Back', onclick: () => app.back(to) },
    svg(ICONS.back, 26),
  );
/** The front-wall panel used by most screens. */
const wall = (cls, title, body, tin, app, to) =>
  h(
    `section.wall.${cls}`,
    {},
    h('header', {}, back(app, to), h('h1', {}, title)),
    h('div.body', {}, body),
    tin ? h('footer.tin', {}, tin) : null,
  );
const go = (label, run, props = {}) =>
  h('button.go', { onclick: run, 'data-first': true, ...props }, label);

const KINDS = [
  ['up', 'Drive', 'drive'],
  ['angle', 'Crosscourt', 'cross'],
  ['scoop', 'Lob', 'lob'],
  ['down', 'Drop', 'drop'],
  ['chop', 'Kill', 'kill'],
  ['side', 'Boast', 'boast'],
];
/** The keys for a shot, drawn as keys: ← or → + ↑. */
const caps = (shot, keys) =>
  h(
    'span.caps',
    {},
    capsFor(shot, keys).map((set, i) => [
      i ? h('i', {}, '+') : null,
      set.flatMap((k, j) => [j ? h('i', {}, 'or') : null, h('kbd', {}, k)]),
    ]),
  );
/** True for somebody playing with keys rather than drawing their shots. */
const typing = (app) => {
  const { device, mouse } = app.hands();
  return device === 'keys' && !mouse;
};
/** Every shot, and the swipe or the keys that play it. */
const grammar = (app) => {
  const { keys } = app.hands();
  const typed = typing(app);
  return h(
    `div.grammar${typed ? '.typed' : ''}`,
    {},
    KINDS.map(([swipe, name, shot]) =>
      h(
        'figure',
        {},
        typed ? caps(shot, keys) : swipeGlyph(swipe, 58),
        h('figcaption', {}, name),
      ),
    ),
    typed ? h('p', {}, rich(howToAim(keys))) : null,
  );
};
/** A line that says how sharing went, and the action that does it. */
function sharing(words) {
  const status = h('p.said', { role: 'status' });
  const send = async () => {
    const r = await share(words());
    status.textContent =
      {
        shared: 'Shared.',
        copied: 'Copied. Paste it anywhere.',
        failed: 'Copying is blocked in this browser.',
      }[r] || '';
  };
  return [status, send];
}

// ------------------------------------------------------------------------------- home
export function home(app) {
  const { save, stage, backdrop } = app;
  const next = save.next;
  const today = dayKey();
  const played = save.data.daily.day === today;
  const zones = [
    {
      id: 'ladder',
      x: 0,
      z: 2.75,
      w: 6.4,
      d: 5.4,
      stand: [-2.2, 4.3],
      name: 'Ladder',
      text: next ? `Next up: ${next.name}` : 'You are world number one',
      run: () => app.show('ladder'),
      first: true,
    },
    {
      id: 'daily',
      x: 2.4,
      z: 6.28,
      w: 1.6,
      d: 1.6,
      stand: [1.1, 6.3],
      name: 'Daily Ten',
      text: played ? `${save.data.daily.score}/30 today` : 'Ten new balls',
      run: () => app.show('daily'),
    },
    {
      id: 'training',
      x: -2.4,
      z: 6.28,
      w: 1.6,
      d: 1.6,
      stand: [-1.1, 6.3],
      name: 'Training',
      text: '',
      run: () => app.show('training'),
    },
    {
      id: 'two',
      x: 1.6,
      z: 8.42,
      w: 3.2,
      d: 2.6,
      stand: [2.75, 8.9],
      name: 'Two players',
      text: 'Same screen',
      run: () => app.show('versus'),
    },
    {
      id: 'quick',
      x: -1.6,
      z: 8.42,
      w: 3.2,
      d: 2.6,
      stand: [-2.75, 8.9],
      name: 'Quick match',
      text: 'Any rival, any court',
      run: () => app.show('quick'),
    },
  ];
  const buttons = zones.map((z) => {
    const b = h(
      `button.zone.${z.id}`,
      { onclick: z.run, 'data-first': z.first },
      h('b', {}, z.name),
      z.text ? h('span', {}, z.text) : null,
      z.id === 'ladder'
        ? h(
            'span.climb',
            {},
            h(
              'span',
              {},
              svg(ICONS.star, 18),
              `${save.totalStars} of ${RIVALS.length * 3}`,
            ),
            next ? h('span', {}, VENUES[next.venue].name) : null,
          )
        : null,
    );
    const lit = () => {
      backdrop.send(...z.stand);
      stage.zones.forEach((o, i) => (o.dim = zones[i] !== z));
      app.sound.tick();
    };
    b.addEventListener('pointerenter', lit);
    b.addEventListener('focus', lit);
    return b;
  });
  const map = h('nav.map', { 'aria-label': 'Main menu' }, buttons);
  const foot = h(
    'div.rail',
    {},
    h('button', { onclick: () => app.show('locker') }, 'Locker'),
    h('button', { onclick: () => app.show('records') }, 'Records'),
    h('button', { onclick: () => app.show('settings') }, 'Settings'),
  );
  const el = h(
    'main.home',
    {},
    h(
      'div.mast',
      {},
      h(
        'h1.mark',
        { 'aria-label': 'Rally Squash Club' },
        h('span', {}, 'Rally'),
        h('small', {}, 'Squash Club'),
      ),
      h(
        'div.purse',
        {},
        dots(save.data.dots),
        turning.can
          ? h(
              'button.round',
              { 'aria-label': 'Turn the picture', onclick: turning.toggle },
              svg(ICONS.turn, 24),
            )
          : null,
        fullscreen.can
          ? h(
              'button.round',
              { 'aria-label': 'Full screen', onclick: fullscreen.toggle },
              svg(ICONS.full, 22),
            )
          : null,
      ),
    ),
    map,
    foot,
  );
  const place = () => {
    const [w, hh] = [innerWidth, innerHeight];
    const wide = w > hh * 1.15;
    const top = wide ? Math.max(66, hh * 0.13) : Math.max(76, hh * 0.115);
    const bottom = wide ? Math.max(58, hh * 0.11) : Math.max(74, hh * 0.1);
    const side = wide ? Math.max(18, w * 0.03) : 14;
    stage.rig.plan = {
      x: side,
      y: top,
      w: w - side * 2,
      h: hh - top - bottom,
      wide,
    };
    const { w: rw, h: rh } = stage.rig.plan;
    const s = wide
      ? Math.min(rw / 9.75, rh / 6.4)
      : Math.min(rw / 6.4, rh / 9.75);
    const [cx, cy] = [side + rw / 2, top + rh / 2];
    map.style.setProperty('--m', `${s}px`);
    zones.forEach((z, i) => {
      // Front wall on the left in landscape, at the top in portrait.
      const [px, py, pw, ph] = wide
        ? [cx + (z.z - 4.875) * s, cy - z.x * s, z.d * s, z.w * s]
        : [cx + z.x * s, cy + (z.z - 4.875) * s, z.w * s, z.d * s];
      Object.assign(buttons[i].style, {
        left: `${px - pw / 2}px`,
        top: `${py - ph / 2}px`,
        width: `${pw}px`,
        height: `${ph}px`,
      });
    });
    el.classList.toggle('wide', wide);
  };
  return {
    el,
    enter(cut) {
      place();
      backdrop.dress(save.tier.venue);
      el.classList.toggle(
        'light',
        VENUES[save.tier.venue].floor.type === 'wood',
      );
      backdrop.show('plan', { cut });
      stage.setZones(
        zones.map((z) => ({
          x: z.x,
          z: z.z,
          w: z.w - 0.12,
          d: z.d - 0.12,
          color: z.id === 'ladder' ? '#d5fa68' : '#ffffff',
        })),
      );
      stage.zones.forEach((z) => (z.dim = true));
      app.sound.play('club');
    },
    resize: place,
    back: () => {},
  };
}

// ----------------------------------------------------------------------------- ladder
export function ladder(app, { rival: wanted } = {}) {
  const { save } = app;
  let ready = false;
  let who = rivalById(wanted || (save.next || RIVALS.at(-1)).id);
  const list = h('div.rungs', { role: 'listbox', 'aria-label': 'Rivals' });
  const card = h('div.card');
  const rows = new Map();
  // Top of the ladder first, the way it hangs on a club wall.
  for (const tier of [...TIERS].reverse()) {
    const people = RIVALS.filter((r) => r.venue === tier.venue).reverse();
    list.append(
      h('h2', {}, tier.name, h('small', {}, VENUES[tier.venue].name)),
    );
    for (const r of people) {
      const at = RIVALS.indexOf(r);
      const open = save.unlocked(r.id);
      const row = h(
        `button.rung${open ? '' : '.locked'}${save.beaten(r.id) ? '.beaten' : ''}`,
        {
          role: 'option',
          onclick: () => pick(r),
          onfocus: () => app.device !== 'touch' && pick(r),
        },
        h('i.rank', {}, String(RIVALS.length - at)),
        h('span', {}, r.name),
        open ? stars(save.record(r.id).stars) : svg(ICONS.lock, 18, 'Locked'),
      );
      rows.set(r.id, row);
      list.append(row);
      if (at === save.rank)
        list.append(
          h(
            'div.rung.me',
            {},
            h('i.rank', {}, svg(ICONS.right, 18)),
            h('span', {}, save.data.wardrobe.name || 'You'),
          ),
        );
    }
  }
  if (save.rank >= RIVALS.length)
    list.prepend(
      h(
        'div.rung.me',
        {},
        h('i.rank', {}, '1'),
        h('span', {}, save.data.wardrobe.name || 'You'),
      ),
    );
  function pick(r) {
    who = r;
    for (const [id, row] of rows)
      row.setAttribute('aria-selected', id === r.id);
    const open = save.unlocked(r.id);
    const rec = save.record(r.id);
    const f = FORMATS[r.format];
    const before = RIVALS[RIVALS.indexOf(r) - 1];
    fill(
      card,
      h('h1', {}, r.name),
      h('p.tag', {}, r.tag),
      h('p.where', {}, `${VENUES[r.venue].name}. ${f.name}.`),
      h('p.tip', {}, r.tip),
      h(
        'ul.goals',
        {},
        goalsFor(r).map((g, i) =>
          h(
            `li${rec.stars[i] ? '.done' : ''}`,
            {},
            svg(ICONS.star, 22),
            g.text,
          ),
        ),
      ),
      rec.won + rec.lost
        ? h(
            'p.met',
            {},
            `Met ${rec.won + rec.lost} ${rec.won + rec.lost === 1 ? 'time' : 'times'}: ${rec.won} won, ${rec.lost} lost`,
          )
        : null,
      h(
        'div.tin',
        {},
        open
          ? go(rec.stars[0] ? 'Play again' : 'Play', () => app.startLadder(r))
          : h('p.wait', {}, svg(ICONS.lock, 20), `Beat ${before.name} first`),
      ),
    );
    if (ready) app.curtainless(() => app.backdrop.dress(r.venue, r.look));
  }
  const flip = (d) => {
    const i = Math.min(RIVALS.length - 1, Math.max(0, RIVALS.indexOf(who) + d));
    pick(RIVALS[i]);
    rows.get(RIVALS[i].id).scrollIntoView({ block: 'center' });
  };
  const el = h(
    'main.board-screen',
    {},
    h('div.side', {}, h('header', {}, back(app), h('h1', {}, 'Ladder')), list),
    h('section.wall.rival-panel', {}, card),
    h(
      'div.flip',
      {},
      h(
        'button.round',
        { 'aria-label': 'Previous rival', onclick: () => flip(-1) },
        svg(ICONS.left, 28),
      ),
      h(
        'button.round',
        { 'aria-label': 'Next rival', onclick: () => flip(1) },
        svg(ICONS.right, 28),
      ),
    ),
  );
  return {
    el,
    enter() {
      pick(who);
      ready = true;
      app.backdrop.dress(who.venue, who.look);
      app.backdrop.show('portrait', { cut: true });
      rows.get(who.id).scrollIntoView({ block: 'center' });
      requestAnimationFrame(() =>
        app.device === 'touch'
          ? null
          : card.querySelector('.go')?.focus({ preventScroll: true }),
      );
    },
  };
}

// ------------------------------------------------------------------------ quick match
const LEVELS = [
  [-2, 'Gentlest'],
  [-1, 'Gentler'],
  [0, 'As they are'],
  [1, 'Tougher'],
  [2, 'Toughest'],
];
const lengthOptions = Object.entries(FORMATS).map(([k, f]) => [k, f.name]);
const venueOptions = Object.entries(VENUES).map(([v, { name }]) => [v, name]);
/** Every rival by level, easiest first. */
const everyone = TIERS.map((t) => ({
  name: t.level,
  options: RIVALS.filter((r) => r.venue === t.venue).map((r) => [
    r.id,
    r.name.split(' ')[0],
  ]),
}));
export function quick(app) {
  const { save } = app;
  const q = save.data.quick;
  // Nobody asked for yet: somebody a new player can beat, but has to work for.
  if (!RIVALS.some((r) => r.id === q.rival))
    q.rival = RIVALS[Math.min(RIVALS.length - 1, Math.max(3, save.rank))].id;
  if (!VENUES[q.venue]) q.venue = 'club';
  if (!FORMATS[q.format]) q.format = 'short';
  const face = () => {
    save.write();
    app.curtainless(() => app.backdrop.dress(q.venue, rivalById(q.rival).look));
  };
  const tag = h('p.tag');
  const describe = () => {
    const r = rivalById(q.rival);
    tag.replaceChildren(h('b', {}, r.name), ` ${r.tag}`);
  };
  describe();
  const el = h(
    'main.set.pick',
    {},
    wall(
      'form',
      'Quick match',
      [
        chipGrid('Rival', everyone, q.rival, (v) => {
          q.rival = v;
          describe();
          face();
        }),
        tag,
        stepRow('Court', venueOptions, q.venue, (v) => {
          q.venue = v;
          face();
        }),
        stepRow('Length', lengthOptions, q.format, (v) => {
          q.format = v;
          save.write();
        }),
      ],
      go('Play', () => app.startQuick(q)),
      app,
    ),
  );
  return {
    el,
    enter: () => (
      app.backdrop.dress(q.venue, rivalById(q.rival).look),
      app.backdrop.show('portrait', { cut: true })
    ),
  };
}

// ------------------------------------------------------------------------ two players
export function versus(app) {
  const v = (app.versus ||= {
    venue: 'club',
    format: 'short',
    seats: null,
    second: 'astrid',
    names: ['Player one', 'Player two'],
  });
  const body = h('div');
  const tin = h('div');
  const face = () => app.curtainless(() => app.backdrop.dress(v.venue));
  const draw = () => {
    const pads = app.controls.padCount;
    const touch = app.device === 'touch' && pads === 0;
    const sources = touch
      ? []
      : [
          ['left', 'Keys W A S D'],
          ['right', 'Arrow keys'],
          ['mouse', 'Mouse'],
          ...Array.from({ length: pads }, (_, i) => [
            `pad${i}`,
            `Gamepad ${i + 1}`,
          ]),
        ];
    if (touch) v.seats = ['touch', 'touch'];
    else if (
      !v.seats ||
      v.seats[0] === 'touch' ||
      v.seats.some((s) => !sources.some(([k]) => k === s))
    )
      v.seats =
        pads > 1
          ? ['pad0', 'pad1']
          : pads
            ? ['right', 'pad0']
            : ['left', 'right'];
    const ready = touch || v.seats[0] !== v.seats[1];
    const how = (kind) => {
      const k = HALVES[kind];
      if (!k) return null;
      const n = (x) => keyName(k[x]);
      return `Hold ${n('hard')} on the ${kind} for a lob or kill. ${n('focus')} for focus.`;
    };
    fill(
      body,
      h(
        'p.lead',
        {},
        touch
          ? 'Hold the screen between you. Swipe on your own half; the feet look after themselves.'
          : 'One court, one screen, one keyboard. Connect a gamepad and it joins the list. The feet look after themselves.',
      ),
      ...(touch
        ? []
        : [
            stepRow(
              'Player one',
              sources,
              v.seats[0],
              (s) => ((v.seats[0] = s), redraw()),
              { note: how(v.seats[0]) },
            ),
            stepRow(
              'Player two',
              sources,
              v.seats[1],
              (s) => ((v.seats[1] = s), redraw()),
              { note: how(v.seats[1]) },
            ),
          ]),
      stepRow('Court', venueOptions, v.venue, (x) => ((v.venue = x), face())),
      stepRow('Length', lengthOptions, v.format, (x) => (v.format = x)),
      stepRow(
        'Player two plays as',
        RIVALS.map((r) => [r.id, r.name]),
        v.second,
        (x) => (v.second = x),
      ),
    );
    tin.replaceChildren(
      ready
        ? go('Play', () => app.startVersus(v))
        : h('p.wait', {}, 'Pick a different control for each player'),
    );
    drawn = `${pads}${app.device}`;
  };
  let drawn = '';
  const redraw = () => {
    const i = [...body.children].indexOf(document.activeElement);
    draw();
    body.children[i]?.focus();
  };
  const el = h('main.set', {}, wall('form', 'Two players', body, tin, app));
  draw();
  return {
    el,
    enter: () => (
      app.backdrop.dress(v.venue),
      app.backdrop.show('portrait', { cut: true })
    ),
    tick: () => drawn !== `${app.controls.padCount}${app.device}` && redraw(),
  };
}

// --------------------------------------------------------------------------- training
export function training(app) {
  const { save } = app;
  const { keys } = app.hands();
  const typed = typing(app);
  const row = (d) => {
    const best = save.data.drills[d.id]?.best || 0;
    const m = medalFor(d, best);
    const next = d.medals[m];
    return h(
      'button.drill-row',
      { onclick: () => app.startDrill(d.id), 'data-first': d.id === 'length' },
      typed ? caps(d.shot || 'drive', keys) : swipeGlyph(d.swipe, 46),
      h('span.t', {}, h('b', {}, d.name), h('small', {}, d.note)),
      h(
        'span.m',
        {},
        h(
          'span.medals',
          { 'aria-label': m ? `${MEDALS[m - 1]} medal` : 'No medal yet' },
          [1, 2, 3].map((k) => h(`i.m${k}${m >= k ? '.on' : ''}`)),
        ),
        h(
          'small',
          {},
          best
            ? `Best ${best}${next ? `, ${MEDALS[m].toLowerCase()} at ${next}` : ''}`
            : `${MEDALS[0]} at ${d.medals[0]}`,
        ),
      ),
    );
  };
  const el = h(
    'main.set.full',
    {},
    wall(
      typed ? 'list.typed' : 'list',
      'Training',
      [
        h(
          'button.drill-row.lesson',
          { onclick: () => app.startLesson() },
          typed ? h('span') : swipeGlyph('up', 46),
          h(
            'span.t',
            {},
            h('b', {}, 'First swings'),
            h('small', {}, 'Every shot, one at a time. Two minutes.'),
          ),
        ),
        ...DRILLS.map(row),
      ],
      null,
      app,
    ),
  );
  return {
    el,
    enter: () => (
      app.backdrop.dress('club'),
      app.backdrop.show('portrait', { cut: true })
    ),
  };
}

// -------------------------------------------------------------------------- daily ten
export function daily(app) {
  const { save } = app;
  const today = dayKey();
  const d = save.data.daily;
  const done = d.day === today;
  const [status, send] = sharing(() =>
    shareText(today, d.marks, d.streak, playLink()),
  );
  const marks = done
    ? h(
        'div.marks',
        { 'aria-label': `${d.score} of 30` },
        d.marks.map((m) => h(`i.m${m}`, {}, m ? `${m}` : '')),
      )
    : null;
  const el = h(
    'main.set',
    {},
    wall(
      'form',
      'Daily Ten',
      [
        h(
          'p.lead',
          {},
          'Ten balls, ten rings. Everyone in the world gets the same ten today, and one scored go at them.',
        ),
        done
          ? h('p.huge', {}, String(d.score), h('small', {}, 'out of 30'))
          : null,
        marks,
        h(
          'dl.facts',
          {},
          h('div', {}, h('dt', {}, 'Best'), h('dd', {}, String(d.best))),
          h(
            'div',
            {},
            h('dt', {}, 'Days running'),
            h('dd', {}, String(d.streak)),
          ),
          h('div', {}, h('dt', {}, 'Played'), h('dd', {}, String(d.played))),
        ),
        status,
      ],
      done
        ? [
            go('Share result', send),
            h(
              'button.go.second',
              { onclick: () => app.startDaily(true) },
              'Practise again',
            ),
          ]
        : go('Play today’s ten', () => app.startDaily()),
      app,
    ),
  );
  return {
    el,
    enter: () => (
      app.backdrop.dress('riverside'),
      app.backdrop.show('portrait', { cut: true })
    ),
  };
}

// ----------------------------------------------------------------------------- locker
const shirt = (k) => {
  const t = document.createElement('template');
  const id = `k${k.id}`;
  const fill =
    {
      hoops: `<path d="M12 22h24v4H12zM12 30h24v4H12z"/>`,
      stripes:
        '<path d="M16 12h2v30h-2zM21 12h2v30h-2zM26 12h2v30h-2zM31 12h2v30h-2z"/>',
      half: '<path d="M24 8h16v36H24z"/>',
      yoke: '<path d="M6 6h36v13H6z"/>',
      band: '<path d="M10 20h28v7H10z"/>',
      sash: '<path d="M12 12l6-3 20 27-4 6z"/>',
      panel: '<path d="M10 20h5v24h-5zM33 20h5v24h-5z"/>',
      fade: `<path d="M8 26h32v18H8z" opacity=".75"/>`,
    }[k.pattern] || '';
  t.innerHTML = `<svg viewBox="0 0 48 48" width="60" height="60" aria-hidden="true"><clipPath id="${id}"><path d="M17 6c2 4 12 4 14 0l11 6-4 10-5-2v23H15V20l-5 2L6 12z"/></clipPath><g clip-path="url(#${id})"><rect width="48" height="48" fill="${k.main}"/><g fill="${k.trim}">${fill}</g></g><path d="M17 6c2 4 12 4 14 0l11 6-4 10-5-2v23H15V20l-5 2L6 12z" fill="none" stroke="rgba(16,40,36,.35)"/></svg>`;
  return t.content.firstChild;
};
const racketIcon = (r) => {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 48 48" width="60" height="60" aria-hidden="true"><g transform="rotate(38 24 24)"><path d="M20 12h8M19 16h10M20 20h8M22 7v17M26 7v17" stroke="${r.style.strings}" stroke-width=".8" opacity=".9"/><path d="M24 3c7 0 8 9 6 14-1 4-4 8-6 12-2-4-5-8-6-12-2-5-1-14 6-14z" fill="none" stroke="${r.style.frame}" stroke-width="2.600"/><path d="M24 28v6" stroke="${r.style.accent}" stroke-width="3"/><path d="M24 34v11" stroke="${r.style.grip}" stroke-width="4" stroke-linecap="round"/></g></svg>`;
  return t.content.firstChild;
};
export function locker(app, { tab = 'you' } = {}) {
  const { save } = app;
  const w = save.data.wardrobe;
  const purse = h('span.purse');
  const pane = h('div.pane');
  const tin = h('div');
  const wear = (patch) => {
    Object.assign(w, patch);
    save.write();
    app.curtainless(() => app.backdrop.dress('club'));
  };
  const swatches = (label, list, key) => {
    const row = h('div.swatches', { role: 'radiogroup', 'aria-label': label });
    list.forEach((c, i) => {
      const b = h('button', {
        role: 'radio',
        'aria-label': `${label} ${i + 1}`,
        'aria-checked': w[key] === c,
        style: { '--c': c },
        onclick: () => {
          wear({ [key]: c });
          row
            .querySelectorAll('button')
            .forEach((o) => o.setAttribute('aria-checked', o === b));
        },
      });
      row.append(b);
    });
    return h('div.field', {}, h('span.what', {}, label), row);
  };
  const text = (label, key, max, clean) =>
    h(
      'label.field',
      {},
      h('span.what', {}, label),
      h('input', {
        value: w[key],
        maxLength: max,
        autocomplete: 'off',
        spellcheck: false,
        onchange: (e) => {
          e.target.value = clean(e.target.value);
          wear({ [key]: e.target.value });
        },
      }),
    );
  const tiles = (kind, list, icon, current) => {
    const box = h('div.tiles');
    const draw = () =>
      box.replaceChildren(
        ...list.map((it) => {
          const st = save.status(kind, it);
          const on = w[current] === it.id;
          return h(
            `button.tile${on ? '.on' : ''}${st === 'locked' ? '.locked' : ''}`,
            {
              'aria-pressed': on,
              onclick: () => {
                if (st === 'owned') wear({ [current]: it.id });
                else if (st === 'locked') {
                  app.sound.no();
                  tell(
                    `${it.name}: beat ${rivalById(it.unlock.rival).name}${it.unlock.stars > 1 ? ` with all ${it.unlock.stars} stars` : ''}.`,
                  );
                  return;
                } else if (save.buy(kind, it)) {
                  app.sound.coin(8);
                  wear({ [current]: it.id });
                  purse.replaceChildren(dots(save.data.dots));
                  squash(purse.firstChild);
                  tell(`${it.name} is yours.`);
                } else {
                  app.sound.no();
                  tell(
                    `${it.name} costs ${st} dots. You have ${save.data.dots}.`,
                  );
                  return;
                }
                const at = [...box.children].indexOf(document.activeElement);
                draw();
                box.children[at]?.focus();
              },
            },
            icon(it),
            h('b', {}, it.name),
            it.note ? h('small', {}, it.note) : null,
            it.bars
              ? h(
                  'span.bars',
                  {},
                  ['Power', 'Touch', 'Timing', 'Speed'].map((n, i) =>
                    h('span', {}, n, h('i', { style: { '--v': it.bars[i] } })),
                  ),
                )
              : null,
            st === 'owned'
              ? null
              : st === 'locked'
                ? svg(ICONS.lock, 18, 'Locked')
                : dots(st),
          );
        }),
      );
    draw();
    return box;
  };
  const tell = (msg) => {
    tin.replaceChildren(h('p.wait', { role: 'status' }, msg));
  };
  const tabs = {
    you: [
      'You',
      () => [
        stepRow(
          'Body',
          BODIES.map((b) => [b.id, b.name]),
          w.person,
          (v) => wear({ person: v }),
        ),
        swatches('Skin', SKINS, 'skin'),
        swatches('Eyes', EYES, 'eyes'),
        stepRow('Hair', HAIR_STYLES, w.style, (v) => wear({ style: v })),
        swatches('Hair colour', HAIR_COLORS, 'hair'),
        stepRow(
          'Beard',
          [
            ['none', 'None'],
            ['stubble', 'Stubble'],
            ['goatee', 'Goatee'],
            ['full', 'Full'],
          ],
          w.beard,
          (v) => wear({ beard: v }),
        ),
        text('Name on your shirt', 'name', 12, (v) =>
          v.replace(/[^\p{L}\p{N} .'’-]/gu, '').trim(),
        ),
        text(
          'Number',
          'number',
          3,
          (v) => v.replace(/[^\p{L}\p{N}?!]/gu, '') || '7',
        ),
      ],
    ],
    kit: [
      'Kit',
      () => [
        tiles('kit', KITS, shirt, 'kit'),
        stepRow(
          'Top',
          [
            ['sleeves', 'Short sleeves'],
            ['vest', 'Sleeveless'],
          ],
          w.sleeves,
          (v) => wear({ sleeves: v }),
        ),
        stepRow(
          'Bottom',
          [
            ['shorts', 'Shorts'],
            ['skirt', 'Skirt'],
          ],
          w.shorts,
          (v) => wear({ shorts: v }),
        ),
        tiles(
          'extra',
          EXTRAS,
          (x) =>
            h('span.chip', {
              style: { '--c': Object.values(x.gear)[0] || 'transparent' },
            }),
          'extra',
        ),
      ],
    ],
    racket: ['Racket', () => [tiles('racket', RACKETS, racketIcon, 'racket')]],
    trail: [
      'Ball trail',
      () => [
        tiles(
          'trail',
          TRAILS,
          (x) => h('span.streak', { style: { '--c': x.color || '#ff632e' } }),
          'trail',
        ),
      ],
    ],
  };
  const bar = h('div.tabs', { role: 'tablist' });
  const open = (k) => {
    bar
      .querySelectorAll('button')
      .forEach((b) => b.setAttribute('aria-selected', b.dataset.k === k));
    pane.replaceChildren(...tabs[k][1]());
    pane.scrollTop = 0;
    tin.replaceChildren(
      h(
        'p.wait',
        {},
        {
          you: 'Changes save as you make them',
          kit: `Wearing ${kitById(w.kit).name}`,
          racket: racketById(w.racket).note,
          trail: 'Earn dots by winning, training and playing the Daily Ten',
        }[k],
      ),
    );
  };
  for (const [k, [label]] of Object.entries(tabs))
    bar.append(
      h(
        'button',
        {
          role: 'tab',
          'data-k': k,
          onclick: () => open(k),
          'data-first': k === tab,
        },
        label,
      ),
    );
  purse.append(dots(save.data.dots));
  const el = h(
    'main.set.locker',
    {},
    h(
      'section.wall.form',
      {},
      h('header', {}, back(app), h('h1', {}, 'Locker'), purse),
      bar,
      h('div.body', {}, pane),
      h('footer.tin', {}, tin),
    ),
  );
  open(tab);
  return {
    el,
    enter: () => (
      app.backdrop.dress('club'),
      app.backdrop.show('portrait', { cut: true })
    ),
  };
}

// ---------------------------------------------------------------------------- records
export function records(app) {
  const { save } = app;
  const s = save.data.stats;
  const got = save.data.achievements;
  const n = Object.keys(got).length;
  const fact = (k, v) => h('div', {}, h('dt', {}, k), h('dd', {}, v));
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '0%');
  const el = h(
    'main.set.full',
    {},
    wall(
      'list',
      'Records',
      [
        h(
          'dl.facts.many',
          {},
          fact('Matches', String(s.matches)),
          fact('Won', pct(s.won, s.matches)),
          fact('Points won', pct(s.pointsWon, s.points)),
          fact('Longest rally', String(s.longest)),
          fact('Winners', String(s.winners)),
          fact('Perfect shots', String(s.perfect)),
          fact('Nicks', String(s.nicks)),
          fact('Dives', String(s.dives)),
          fact('Distance run', `${(s.metres / 1000).toFixed(1)} km`),
        ),
        h('h2', {}, `Achievements, ${n} of ${ACHIEVEMENTS.length}`),
        h(
          'ul.feats',
          {},
          ACHIEVEMENTS.map((a) =>
            h(
              `li${got[a.id] ? '.on' : ''}`,
              {},
              h('i', {}, got[a.id] ? svg(ICONS.tick, 18, 'Earned') : null),
              h('span', {}, h('b', {}, a.name), h('small', {}, a.note)),
            ),
          ),
        ),
      ],
      null,
      app,
    ),
  );
  return {
    el,
    enter: () => (
      app.backdrop.dress('club'),
      app.backdrop.show('portrait', { cut: true })
    ),
  };
}

// --------------------------------------------------------------------------- settings
export function settings(app, { from = 'home', over = false } = {}) {
  const { save } = app;
  // Only what matters to the device in hand.
  const touch = app.device === 'touch';
  const s = save.data.settings;
  const set = (k) => (v) => {
    s[k] = v;
    save.write();
    app.applySettings(k);
  };
  const yes = [
    [true, 'On'],
    [false, 'Off'],
  ];
  const board = h('div');
  /** Each key is a button: press it, then press the key you want instead. */
  const drawKeys = (at) => {
    fill(
      board,
      KEY_GROUPS.map(([title, names]) => [
        h('h3', {}, title),
        names.swipeLeft
          ? h(
              'p.aside',
              {},
              rich(`${howToAim(s.keys)} A quick tap on its own plays a boast.`),
            )
          : null,
        h(
          'div.keys',
          {},
          Object.entries(names).map(([k, label]) => {
            const b = h(
              'button.key',
              {
                'data-k': k,
                onclick: () => {
                  drawKeys();
                  const now = board.querySelector(`[data-k=${k}]`);
                  now.classList.add('wait');
                  now.lastChild.textContent = 'Press a key';
                  now.focus();
                  app.controls.capture = (code) => {
                    app.controls.capture = null;
                    if (code === 'ShiftRight') code = 'ShiftLeft';
                    if (code !== 'Escape') {
                      // Taking a key that is in use swaps the two.
                      const other = Object.keys(KEYS).find(
                        (o) => s.keys[o] === code,
                      );
                      if (other) s.keys[other] = s.keys[k];
                      s.keys[k] = code;
                      save.write();
                      app.useDevice('keys');
                    }
                    drawKeys(k);
                  };
                },
              },
              h('span', {}, label),
              h('kbd', {}, keyName(s.keys[k])),
            );
            return b;
          }),
        ),
      ]),
      h(
        'button.plain',
        {
          onclick: () => {
            Object.assign(s.keys, KEYS);
            save.write();
            app.useDevice('keys');
            drawKeys();
          },
        },
        'Put the keys back as they were',
      ),
    );
    if (at) board.querySelector(`[data-k=${at}]`).focus();
  };
  drawKeys();
  let sure = false;
  const wipe = h(
    'button.plain',
    {
      onclick: () => {
        if (!sure) {
          sure = true;
          wipe.textContent =
            'Press again to erase the ladder, dots and records';
          return;
        }
        save.reset();
        app.toast('Progress erased');
        app.show('home', {}, true);
      },
    },
    'Erase progress',
  );
  const group = (title, ...rows) =>
    h('section.group', {}, h('h2', {}, title), rows);
  const body = [
    touch
      ? null
      : group(
          'Keys',
          h('p', {}, 'Press one, then the key you would rather use.'),
          board,
        ),
    group(
      'Controls',
      stepRow(
        'Footwork',
        [
          ['auto', 'Automatic'],
          ['assist', 'Assisted'],
          ['manual', 'Manual'],
        ],
        s.footwork,
        set('footwork'),
        {
          note: (v) =>
            ({
              auto: 'You swipe, the feet find the ball',
              assist: 'You steer, with a hand on your back',
              manual: 'Every step is yours',
            })[v],
        },
      ),
      touch
        ? null
        : stepRow(
            'Play with the mouse',
            [
              ['off', 'Off'],
              ['hold', 'Hold and flick'],
              ['free', 'Just flick'],
            ],
            s.mouse,
            set('mouse'),
            {
              note: (v) =>
                ({
                  off: 'Play with the keys',
                  hold: 'Hold the left button and draw the shot',
                  free: 'Draw the shot without pressing anything',
                })[v],
            },
          ),
      stepRow(
        'Swipe length',
        [
          [0.75, 'Long'],
          [1, 'Normal'],
          [1.35, 'Short'],
        ],
        s.swipeSize,
        set('swipeSize'),
      ),
      touch
        ? stepRow(
            'Swiping hand',
            [
              ['right', 'Right'],
              ['left', 'Left'],
            ],
            s.hand,
            set('hand'),
            { note: 'Which side of a touchscreen steers' },
          )
        : null,
      stepRow('Help with late swipes', yes, s.safety, set('safety'), {
        note: 'Plays a safe drive if you miss your moment',
      }),
      stepRow('Rumble', yes, s.rumble, set('rumble')),
    ),
    group(
      'On court',
      stepRow(
        'Camera',
        [
          ['court', 'Courtside'],
          ['close', 'Close'],
          ['tv', 'Television'],
        ],
        s.camera,
        set('camera'),
      ),
      stepRow('Aiming guides', yes, s.guides, set('guides'), {
        note: 'Show where the ball will land',
      }),
      stepRow(
        'Lets',
        [
          ['auto', 'Referee decides'],
          ['ask', 'You ask'],
          ['off', 'Off'],
        ],
        s.lets,
        set('lets'),
        {
          note: (v) =>
            ({
              auto: 'Only called if being blocked costs you the ball',
              ask: 'A button appears when somebody is in your way',
              off: 'Play on, whoever is in the way',
            })[v],
        },
      ),
      stepRow('Dives', yes, s.dives, set('dives'), {
        note: 'One yellow dot each, earned by playing well',
      }),
      stepRow('Replays', yes, s.replays, set('replays')),
      stepRow('Slow-motion dives', yes, s.slowmo, set('slowmo')),
      stepRow(
        'Game speed',
        [
          [0.75, '75%'],
          [0.85, '85%'],
          [1, '100%'],
          [1.1, '110%'],
        ],
        s.tempo,
        set('tempo'),
      ),
      stepRow('Ladder difficulty', LEVELS, s.level, set('level')),
    ),
    group(
      'Sound',
      levelRow('Everything', s.master, set('master')),
      levelRow('Ball and feet', s.effects, set('effects')),
      levelRow('Crowd', s.crowd, set('crowd')),
      levelRow('Music', s.music, set('music')),
    ),
    group(
      'Picture',
      stepRow(
        'Quality',
        [
          ['auto', 'Automatic'],
          ['low', 'Low'],
          ['medium', 'Medium'],
          ['high', 'High'],
        ],
        s.quality,
        set('quality'),
      ),
      stepRow(
        'Ball colour',
        [
          ['auto', 'To suit the court'],
          ['#ffffff', 'White'],
          ['#ffe14a', 'Yellow'],
          ['#ff5a26', 'Orange'],
          ['#59e0ff', 'Blue'],
        ],
        s.ball,
        set('ball'),
      ),
      stepRow('Camera shake', yes, s.shake, set('shake')),
      stepRow(
        'Larger text',
        [
          [false, 'Off'],
          [true, 'On'],
        ],
        s.bigText,
        set('bigText'),
      ),
      fullscreen.can
        ? stepRow(
            'Full screen',
            [
              [false, 'Off'],
              [true, 'On'],
            ],
            fullscreen.on,
            () => fullscreen.toggle(),
          )
        : null,
      touch
        ? h(
            'p.aside',
            {},
            'The game turns with your phone. If it stays put, rotation is locked in your phone’s own settings.',
          )
        : null,
      stepRow(
        'Show frame rate',
        [
          [false, 'Off'],
          [true, 'On'],
        ],
        s.pace,
        set('pace'),
        { note: 'Sixty frames a second is as smooth as it gets' },
      ),
    ),
    over
      ? null
      : group(
          'About',
          h(
            'p',
            {},
            `Rally Squash Club ${VERSION}. Bodies sculpted from the MakeHuman base mesh, which its makers gave to everyone. Lettering in Anybody and Instrument Sans.`,
          ),
          h(
            'button.plain',
            { onclick: () => app.show('licences') },
            'Licences',
          ),
          wipe,
        ),
  ];
  const el = h(
    'main.set.full',
    {},
    wall('list', 'Settings', body, null, app, from),
  );
  return {
    el,
    over,
    enter: () =>
      over ||
      (app.backdrop.dress('club'),
      app.backdrop.show('portrait', { cut: true })),
    leave: () => (app.controls.capture = null),
  };
}
export function licences(app) {
  // The notices are short on markup, so headings and fenced text are all there is to do.
  const parts = notices.split(/^```$/m).flatMap((text, i) =>
    i % 2
      ? [h('pre', {}, text.trim())]
      : text
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter((p) => p && !p.startsWith('# '))
          .map((p) =>
            p.startsWith('## ') ? h('h2', {}, p.slice(3)) : h('p', {}, p),
          ),
  );
  const el = h(
    'main.set.full',
    {},
    wall('list', 'Licences', h('div.legal', {}, parts), null, app, 'settings'),
  );
  return {
    el,
    enter: () => (
      app.backdrop.dress('club'),
      app.backdrop.show('portrait', { cut: true })
    ),
  };
}

// ------------------------------------------------------------------------------ pause
export function pause(app) {
  const el = h(
    'main.set.pause',
    {},
    h(
      'section.wall.form',
      {},
      h('header', {}, h('h1', {}, 'Paused')),
      h(
        'div.body',
        {},
        grammar(app),
        h(
          'p.lead',
          {},
          `${typing(app) ? 'Play your shot' : 'Swipe'} as the ring closes on the ball. Playing well fills the two yellow dots. One buys a dive for a lost ball. Both buy focus, which slows time.`,
        ),
      ),
      h(
        'footer.tin',
        {},
        go('Carry on', () => app.resume()),
        h(
          'button.go.second',
          {
            onclick: () => app.show('settings', { over: true, from: 'pause' }),
          },
          'Settings',
        ),
        h(
          'button.go.second',
          { onclick: () => app.leave() },
          app.session?.setup.kind ? 'Leave match' : 'Leave',
        ),
      ),
    ),
  );
  return { el, over: true, enter() {}, back: () => app.resume() };
}

// ---------------------------------------------------------------------------- results
export function result(app, { r, setup, gain, fresh, unlocked }) {
  const { save } = app;
  const won = r.won;
  const two = setup.kind === 'versus';
  const [a, b] = setup.names;
  const row = (label, x, y, better) =>
    h(
      'tr',
      {},
      h(`td${better === 0 ? '.top' : ''}`, {}, x),
      h('th', { scope: 'row' }, label),
      h(`td${better === 1 ? '.top' : ''}`, {}, y),
    );
  const cmp = (label, k, more = true, unit = '') => {
    const [x, y] = [r[k], r.them[k]];
    return row(
      label,
      `${x}${unit}`,
      `${y}${unit}`,
      x === y ? -1 : x > y === more ? 0 : 1,
    );
  };
  const ladder = setup.kind === 'ladder';
  const next = ladder && won ? save.next : null;
  const title = two
    ? `${r.games[0] > r.games[1] ? a : b} wins`
    : won
      ? 'You win'
      : `${b} wins`;
  const goalList = ladder
    ? h(
        'ul.goals',
        {},
        goalsFor(setup.rival).map((g, i) =>
          h(
            `li${save.record(setup.rival.id).stars[i] ? '.done' : ''}${fresh[i] ? '.new' : ''}`,
            { style: { '--i': i } },
            svg(ICONS.star, 26),
            g.text,
            !r.stars[i] && g.count
              ? h('small', {}, `You got ${g.count(r)}`)
              : null,
          ),
        ),
      )
    : null;
  const el = h(
    'main.set.result',
    {},
    h(
      'section.wall.form',
      {},
      h('header', {}, h('h1', {}, title)),
      h(
        'div.body',
        {},
        h(
          'p.scores',
          {},
          r.scores.map(([x, y]) => h('span', {}, `${x}–${y}`)),
        ),
        goalList,
        h(
          'table.compare',
          {},
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', { scope: 'col' }, a),
              h('td'),
              h('th', { scope: 'col' }, b),
            ),
          ),
          h(
            'tbody',
            {},
            cmp('Winners', 'winners'),
            cmp('Errors', 'errors', false),
            two ? null : row('Perfect shots', r.perfect, '', 0),
            cmp('On the T', 'tControl', true, '%'),
            row('Longest rally', r.longest, '', -1),
            cmp('Distance run', 'distance', false, ' m'),
          ),
        ),
        gain?.length
          ? h(
              'div.gain',
              {},
              h('b', {}, 'Dots earned'),
              h(
                'ul',
                {},
                gain.map(([label, n]) => h('li', {}, label, dots(n))),
              ),
              h('p.sum', {}, 'You have', dots(save.data.dots)),
            )
          : null,
        unlocked.map((u) => h('p.unlock', {}, `${u.name} is in your locker`)),
      ),
      h(
        'footer.tin',
        {},
        next && next.id !== setup.rival.id
          ? [
              go(`Next: ${next.name}`, () =>
                app.show('ladder', { rival: next.id }),
              ),
              h(
                'button.go.second',
                { onclick: () => app.again() },
                'Play again',
              ),
            ]
          : [
              go(won ? 'Play again' : 'Rematch', () => app.again()),
              h(
                'button.go.second',
                {
                  onclick: () =>
                    app.show(
                      ladder ? 'ladder' : 'home',
                      ladder ? { rival: setup.rival.id } : {},
                    ),
                },
                ladder ? 'Ladder' : 'Done',
              ),
            ],
        next
          ? h('button.go.second', { onclick: () => app.show('home') }, 'Done')
          : null,
      ),
    ),
  );
  return {
    el,
    over: true,
    enter() {
      fresh.forEach(
        (on, i) => on && setTimeout(() => app.sound.star(i), 350 + i * 320),
      );
      if (gain?.length) setTimeout(() => app.sound.coin(gain.length * 3), 1500);
      app.sound.play(won || two ? 'club' : 'calm');
    },
    back: () => app.show('home'),
  };
}
export function drillResult(app, { drill, out, best, gain, record }) {
  const next = drill.medals[out.medal];
  const [status, send] = sharing(() => wallText(out.score, playLink()));
  const el = h(
    'main.set.result',
    {},
    h(
      'section.wall.form',
      {},
      h(
        'header',
        {},
        h('h1', {}, out.medal ? `${MEDALS[out.medal - 1]} medal` : drill.name),
      ),
      h(
        'div.body',
        {},
        h(
          'p.huge',
          {},
          String(out.score),
          h(
            'small',
            {},
            drill.solo ? 'hits in a row' : `out of ${drill.balls * 3}`,
          ),
        ),
        h(
          'span.medals.big',
          {},
          [1, 2, 3].map((k) => h(`i.m${k}${out.medal >= k ? '.on' : ''}`)),
        ),
        h(
          'p.lead',
          {},
          record ? 'Your best yet.' : `Your best is ${best}.`,
          next
            ? ` ${MEDALS[out.medal]} is ${next - out.score} more.`
            : ' There is nothing above gold.',
        ),
        gain?.length
          ? h(
              'div.gain',
              {},
              h(
                'ul',
                {},
                gain.map(([label, n]) => h('li', {}, label, dots(n))),
              ),
            )
          : null,
        status,
      ),
      h(
        'footer.tin',
        {},
        go('Again', () => app.again()),
        drill.solo && out.score > 4
          ? h('button.go.second', { onclick: send }, 'Share')
          : null,
        h(
          'button.go.second',
          { onclick: () => app.show('training') },
          'Training',
        ),
      ),
    ),
  );
  return {
    el,
    over: true,
    enter: () => {
      for (let i = 0; i < out.medal; i++)
        setTimeout(() => app.sound.star(i), 250 + i * 240);
      app.sound.play('club');
    },
    back: () => app.show('training'),
  };
}
export function welcome(app) {
  const typed = typing(app);
  const el = h(
    'main.set.welcome',
    {},
    h(
      'section.wall.form',
      {},
      h('header', {}, h('h1', {}, 'Never held a racket?')),
      h(
        'div.body',
        {},
        h(
          'p.lead',
          {},
          `${typed ? 'Every shot is a key or two' : 'Every shot is one swipe'}. Learn all of them in two minutes, or walk straight on to court.`,
        ),
        grammar(app),
        typed
          ? h(
              'button.plain',
              { onclick: () => app.show('settings', { from: 'welcome' }) },
              'Choose your own keys',
            )
          : null,
      ),
      h(
        'footer.tin',
        {},
        go('Show me', () => app.startLesson(true)),
        h(
          'button.go.second',
          { onclick: () => app.skipIntro() },
          'I’ll work it out',
        ),
      ),
    ),
  );
  return {
    el,
    enter: () => (
      app.backdrop.dress('club'),
      app.backdrop.show('portrait', { cut: true })
    ),
    back: () => app.skipIntro(),
  };
}
