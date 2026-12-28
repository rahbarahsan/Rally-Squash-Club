// Small helpers for building screens without a framework.
export function h(tag, props = {}, ...kids) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') {
      for (const [n, x] of Object.entries(v))
        n.startsWith('--') ? el.style.setProperty(n, x) : (el.style[n] = x);
    } else if (k === 'class') el.className += ` ${v}`;
    else if (k in el && !['list', 'role', 'width', 'height'].includes(k))
      el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity))
    if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}
/** A sentence with [keys] in square brackets, drawn as keys. */
export const rich = (text) =>
  text
    .split(/\[(.+?)\](?!\])/)
    .map((part, i) => (i % 2 ? h('kbd', {}, part) : part));
/** Replace an element's contents, skipping anything left empty. */
export function fill(el, ...kids) {
  el.replaceChildren(
    ...kids
      .flat(Infinity)
      .filter((k) => k !== null && k !== undefined && k !== false),
  );
  return el;
}
export function svg(markup, size = 24, label) {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>${markup}</svg>`;
  return t.content.firstChild;
}
export const ICONS = {
  pause: '<path d="M8 5v14M16 5v14"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  star: '<path d="M12 3.4l2.7 5.5 6 .9-4.35 4.2 1.05 6L12 17.2 6.6 20l1.05-6L3.3 9.8l6-.9z" fill="currentColor" stroke="none"/>',
  lock: '<path d="M7 11V8a5 5 0 0110 0v3M5.5 11h13v9h-13z"/>',
  tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  left: '<path d="M14.5 6l-6 6 6 6"/>',
  right: '<path d="M9.5 6l6 6-6 6"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  turn: '<rect x="4" y="3" width="8" height="14" rx="1.6"/><path d="M16 7.5a5 5 0 014 5V20h-9"/><path d="M13.5 17.5L11 20l2.5 2.5"/>',
};
export const dots = (n) =>
  h(
    'span.dots',
    { 'aria-label': `${n} dots` },
    h('i.pair', { 'aria-hidden': 'true' }),
    String(n),
  );

/** Type that squashes under a press and springs back, like the ball. */
export function squash(el, from = 150) {
  if (!el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches)
    return;
  el.animate(
    [
      { fontStretch: `${from}%`, transform: 'scaleY(.62)' },
      { fontStretch: '78%', transform: 'scaleY(1.14)', offset: 0.45 },
      { fontStretch: '108%', transform: 'scaleY(.96)', offset: 0.72 },
      { fontStretch: '100%', transform: 'none' },
    ],
    { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' },
  );
}

/** Move focus with arrows or a stick by where things are on screen. */
export function moveFocus(root, dx, dy) {
  const all = [
    ...root.querySelectorAll('button,a[href],input,select,[tabindex="0"]'),
  ].filter(
    (e) =>
      !e.disabled &&
      e.offsetParent !== null &&
      !e.closest('[inert]') &&
      e.tabIndex >= 0,
  );
  if (!all.length) return null;
  const now = all.includes(document.activeElement)
    ? document.activeElement
    : null;
  // Rows with a value change it sideways instead of moving on.
  if (dx && now?.nudge) {
    now.nudge(dx);
    return now;
  }
  if (!now) {
    const first = root.querySelector('[data-first]') || all[0];
    first.focus();
    return first;
  }
  const a = now.getBoundingClientRect();
  const [ax, ay] = [a.left + a.width / 2, a.top + a.height / 2];
  let best = null;
  for (const e of all) {
    if (e === now) continue;
    const b = e.getBoundingClientRect();
    const [bx, by] = [b.left + b.width / 2 - ax, b.top + b.height / 2 - ay];
    const along = bx * dx + by * dy;
    // Clear of the current element in the direction asked for.
    const gap = dx
      ? dx > 0
        ? b.left - a.right
        : a.left - b.right
      : dy > 0
        ? b.top - a.bottom
        : a.top - b.bottom;
    if (
      along <= 4 ||
      gap < -Math.min(dx ? a.width : a.height, dx ? b.width : b.height) * 0.6
    )
      continue;
    const across = Math.abs(bx * dy) + Math.abs(by * dx);
    const score = along + across * 2.4;
    if (!best || score < best.score) best = { e, score };
  }
  if (!best) return null;
  best.e.focus();
  best.e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return best.e;
}

/** A setting with a few named values: tap the arrows, or use left and right. */
export function stepRow(label, options, value, set, { note } = {}) {
  let i = Math.max(
    0,
    options.findIndex(([v]) => v === value),
  );
  const shown = h('b.value', {}, options[i][1]);
  const small = note
    ? h('small', {}, typeof note === 'function' ? note(options[i][0]) : note)
    : null;
  const row = h(
    'div.step',
    {
      tabIndex: 0,
      role: 'spinbutton',
      'aria-label': label,
      'aria-valuetext': options[i][1],
    },
    h('span.what', {}, label, small),
    h(
      'button.nudge',
      {
        tabIndex: -1,
        'aria-label': `${label}: previous`,
        onclick: () => row.nudge(-1),
      },
      svg(ICONS.left, 22),
    ),
    shown,
    h(
      'button.nudge',
      {
        tabIndex: -1,
        'aria-label': `${label}: next`,
        onclick: () => row.nudge(1),
      },
      svg(ICONS.right, 22),
    ),
  );
  row.nudge = (d) => {
    i = (i + d + options.length) % options.length;
    shown.textContent = options[i][1];
    row.setAttribute('aria-valuetext', options[i][1]);
    if (typeof note === 'function') small.textContent = note(options[i][0]);
    squash(shown, d > 0 ? 130 : 70);
    set(options[i][0]);
  };
  row.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      row.nudge(1);
    }
  });
  return row;
}
/**
 * One choice out of many with all of them in view. `rows` is [{ name, options }], where
 * options are [value, text] pairs.
 */
export function chipGrid(label, rows, value, set) {
  const chips = new Map();
  const pick = (v) => {
    chips.forEach((b, k) => b.setAttribute('aria-checked', k === v));
  };
  const el = h(
    'div.chips',
    { role: 'radiogroup', 'aria-label': label },
    rows.map(({ name, options }) => [
      h('span', {}, name),
      options.map(([v, text]) => {
        const b = h(
          'button',
          {
            role: 'radio',
            onclick: () => {
              pick(v);
              squash(b, 125);
              set(v);
            },
          },
          text,
        );
        chips.set(v, b);
        return b;
      }),
    ]),
  );
  pick(value);
  return el;
}
/** A level from 0 to 1 in ten steps, drawn as ten balls. */
export function levelRow(label, value, set) {
  let v = Math.round(value * 10);
  const balls = Array.from({ length: 10 }, (_, k) =>
    h('i', { onclick: () => row.to(k + 1 === v ? k : k + 1) }),
  );
  const row = h(
    'div.step.level',
    {
      tabIndex: 0,
      role: 'slider',
      'aria-label': label,
      'aria-valuemin': 0,
      'aria-valuemax': 10,
    },
    h('span.what', {}, label),
    h('span.balls', {}, balls),
  );
  row.to = (n) => {
    v = Math.min(10, Math.max(0, n));
    balls.forEach((b, k) => b.classList.toggle('on', k < v));
    row.setAttribute('aria-valuenow', v);
    set(v / 10);
  };
  row.nudge = (d) => row.to(v + d);
  balls.forEach((b, k) => b.classList.toggle('on', k < v));
  row.setAttribute('aria-valuenow', v);
  return row;
}
/** The panels of a screen, which are always its direct children. */
export const panelsOf = (el) =>
  [...(el?.children || [])].filter((c) => c.matches('.wall, .side'));
/** The part of the window that no panel covers, in pixels: room for a person to stand. */
export function openSpace(el) {
  const [w, h] = [innerWidth, innerHeight];
  const free = { left: 0, top: 0, right: w, bottom: h };
  for (const p of panelsOf(el)) {
    const r = p.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.width > w * 0.8) {
      // A sheet: from the bottom, a header across the top, or the whole window.
      if (r.top > h * 0.12) free.bottom = Math.min(free.bottom, r.top);
      else if (r.bottom < h * 0.5) free.top = Math.max(free.top, r.bottom);
    } else if (r.left + r.right < w) free.left = Math.max(free.left, r.right);
    else free.right = Math.min(free.right, r.left);
  }
  return free;
}
