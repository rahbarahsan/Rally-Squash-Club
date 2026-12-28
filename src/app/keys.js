// Which key does what, and how to describe a shot to whoever is holding the controls.

/** One player with the whole keyboard. Every one of these can be changed in Settings. */
export const KEYS = {
  swipeUp: 'ArrowUp',
  swipeDown: 'ArrowDown',
  swipeLeft: 'ArrowLeft',
  swipeRight: 'ArrowRight',
  hard: 'ShiftLeft',
  drive: 'KeyJ',
  drop: 'KeyK',
  lob: 'KeyL',
  boast: 'KeyI',
  kill: 'KeyU',
  focus: 'Space',
  let: 'KeyE',
  up: 'KeyW',
  left: 'KeyA',
  down: 'KeyS',
  right: 'KeyD',
  pause: 'KeyP',
};
/** Two people at one keyboard: half each. */
export const HALVES = {
  left: {
    swipeUp: 'KeyW',
    swipeDown: 'KeyS',
    swipeLeft: 'KeyA',
    swipeRight: 'KeyD',
    hard: 'ShiftLeft',
    focus: 'KeyQ',
    let: 'KeyE',
  },
  right: {
    swipeUp: 'ArrowUp',
    swipeDown: 'ArrowDown',
    swipeLeft: 'ArrowLeft',
    swipeRight: 'ArrowRight',
    hard: 'ShiftRight',
    focus: 'Enter',
    let: 'Slash',
  },
};
/** How the keys are laid out in Settings. */
export const KEY_GROUPS = [
  [
    'Shots',
    {
      swipeUp: 'Drive',
      swipeDown: 'Drop',
      swipeLeft: 'Aim left',
      swipeRight: 'Aim right',
      hard: 'Hold for lob or kill',
      focus: 'Focus',
      let: 'Ask for a let',
      pause: 'Pause',
    },
  ],
  [
    'Or one key for each shot',
    { drive: 'Drive', drop: 'Drop', lob: 'Lob', boast: 'Boast', kill: 'Kill' },
  ],
  [
    'Steering your own feet',
    { up: 'Forward', down: 'Back', left: 'Left', right: 'Right' },
  ],
];

const NAMES = {
  Space: 'Space',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  Escape: 'Esc',
  Enter: 'Enter',
  Slash: '/',
  Backslash: '\\',
  Comma: ',',
  Period: '.',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
};
/** A key as it is printed on the keyboard. */
export function keyName(code) {
  return (
    NAMES[code] ||
    code
      .replace(/^Key|^Digit/, '')
      .replace(/^Numpad/, 'Num ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
  );
}

const TOUCH = {
  drive: 'Swipe up',
  cross: 'Swipe up and across',
  drop: 'Swipe down',
  lob: 'Scoop down, then up',
  kill: 'Chop down hard',
  boast: 'Swipe into the near side wall',
};
const PAD = {
  drive: 'Flick the right stick up',
  cross: 'Flick up and across',
  drop: 'Flick down',
  lob: 'Flick down, then up',
  kill: 'Snap down hard',
  boast: 'Flick towards the near side wall',
};
const FLICK = {
  drive: 'Flick the mouse up',
  cross: 'Flick up and across',
  drop: 'Flick down',
  lob: 'Flick down, then up',
  kill: 'Chop down hard',
  boast: 'Flick towards the near side wall',
};
/** The keys for a shot, in the order they are pressed: [['←', '→'], ['↑']]. */
export function capsFor(shot, keys) {
  const n = (k) => keyName(keys[k]);
  const across = [n('swipeLeft'), n('swipeRight')];
  return {
    drive: [[n('swipeUp')]],
    cross: [across, [n('swipeUp')]],
    drop: [[n('swipeDown')]],
    lob: [[n('hard')], [n('swipeUp')]],
    kill: [[n('hard')], [n('swipeDown')]],
    boast: [across],
  }[shot];
}
/**
 * How to play a shot, in words for the device in hand. Keys come in [square brackets]
 * so they can be drawn as keys. `hands` is { device, keys, mouse }. `side` is the side
 * the ball is on, -1 or 1, when it is known: then only the right direction is named.
 */
export function howTo(shot, { device, keys, mouse }, side = 0) {
  if (device === 'touch') return TOUCH[shot];
  if (device === 'pad') return PAD[shot];
  if (mouse) return FLICK[shot];
  const way = { cross: -side, boast: side }[shot];
  const caps = capsFor(shot, keys).map((set) =>
    (way && set.length > 1 ? [set[way > 0 ? 1 : 0]] : set)
      .map((k) => `[${k}]`)
      .join(' or '),
  );
  if (shot === 'boast') return `Tap ${caps[0]}, towards the near side wall`;
  return caps[1] ? `Hold ${caps[0]} and press ${caps[1]}` : `Press ${caps[0]}`;
}
/** How somebody with keys sends any shot to either side. Swipes already point there. */
export function howToAim(keys) {
  const [l, r] = ['swipeLeft', 'swipeRight'].map((k) => keyName(keys[k]));
  return `Hold [${l}] or [${r}] with any shot to send it to that side.`;
}
