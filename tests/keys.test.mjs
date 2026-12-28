import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HALVES,
  KEYS,
  KEY_GROUPS,
  capsFor,
  howTo,
  howToAim,
  keyName,
} from '../src/app/keys.js';

const SHOTS = ['drive', 'cross', 'drop', 'lob', 'kill', 'boast'];

test('no two jobs share a key, and Settings offers every one of them', () => {
  assert.equal(new Set(Object.values(KEYS)).size, Object.keys(KEYS).length);
  const offered = KEY_GROUPS.flatMap(([, names]) => Object.keys(names));
  assert.deepEqual([...offered].sort(), Object.keys(KEYS).sort());
});

test('two people at one keyboard never reach for the same key', () => {
  const both = [...Object.values(HALVES.left), ...Object.values(HALVES.right)];
  assert.equal(new Set(both).size, both.length);
});

test('every shot is explained in the words of the device in hand', () => {
  const keys = { ...KEYS, swipeUp: 'KeyT' };
  for (const shot of SHOTS) {
    const typed = howTo(shot, { device: 'keys', keys });
    assert.match(typed, /^(Press|Hold|Tap) \[/, 'names a key');
    assert.doesNotMatch(typed, /[Ss]wipe|mouse|stick/);
    assert.match(howTo(shot, { device: 'touch', keys }), /Swipe|Scoop|Chop/);
    assert.match(howTo(shot, { device: 'pad', keys }), /Flick|Snap/);
    assert.ok(capsFor(shot, keys).flat().every(Boolean));
  }
  assert.equal(howTo('drive', { device: 'keys', keys }), 'Press [T]');
  assert.equal(
    howTo('cross', { device: 'keys', keys: KEYS }),
    'Hold [←] or [→] and press [↑]',
  );
  assert.equal(
    howTo('cross', { device: 'keys', keys: KEYS }, -1),
    'Hold [→] and press [↑]',
    'a ball on the left crosses to the right',
  );
  assert.equal(
    howTo('boast', { device: 'keys', keys: KEYS }, -1),
    'Tap [←], towards the near side wall',
  );
  assert.match(howToAim({ ...KEYS, swipeLeft: 'KeyF' }), /\[F\] or \[→\]/);
  assert.equal(
    howTo('lob', { device: 'keys', keys: KEYS }),
    'Hold [Shift] and press [↑]',
  );
});

test('keys are named the way they are printed', () => {
  assert.equal(keyName('KeyQ'), 'Q');
  assert.equal(keyName('Digit4'), '4');
  assert.equal(keyName('Numpad8'), 'Num 8');
  assert.equal(keyName('BracketLeft'), '[');
});
