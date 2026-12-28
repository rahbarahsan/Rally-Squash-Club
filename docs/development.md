# Development guide

## Shape of the code

```
src/core   the game itself: rules, ball, rivals, drills. No browser code.
src/view   three.js: courts, athletes, camera, effects.
src/app    screens, input, sound, saving, and the sessions that join core to view.
```

`src/core` never imports from the other two, and lint gives it no browser globals. Everything in it can run in Node, which is how the tests and the balance report work.

### The match (`core/engine.js`)

`SquashGame.update(dt, inputs)` advances the match and queues events (`hit`, `bounce`, `swing`, `dive`, `lost`, `decision`, `point`, `game`, `over` and so on). `drainEvents()` hands them over once. Views and sounds react to events and read state; they never change it.

Shots are planned, not simulated from racket contact. `core/flight.js` finds a launch that is legal and lands where the shot should, given where the ball is, then the ball flies under gravity and drag and bounces off whatever it meets. `SquashGame.grade` turns timing and stretch into quality, and quality into error.

A swipe is only a request. The swing fires at the best moment the ball offers, and how close the request came to it decides the quality. `core/swipe.js` turns a path, a stick flick or a chord of keys into the same `{ angle, power, scoop, length }`.

**Dives** cost one of the two focus dots (`DIVE_COST`). Focus comes from perfect shots in a row, from holding the T, and from winners. Rivals pay the same price.

**Lets** follow one rule: if a player was blocked and that cost them the ball, the point is replayed, or awarded if the block stopped a winning swing. Nothing is called when it made no difference. The `lets` option is `auto`, `ask` or `off`.

### Rivals (`core/ai.js`, `core/rivals.js`)

`attributes(skill)` maps one number to speed, reach, reaction, accuracy, timing and touch, and each rival bends those to suit their character. `recoverySpot` decides where they wait, and follows averages taken from real matches: deeper behind a player digging in the back corner, further up when the ball is short.

### Motion (`view/pose.js`)

There are no recorded animations. Hips, chest and head ride critically damped springs; feet are planted in the world and step when the hips leave them behind; the swing is one smooth curve through seven moments, with contact pinned to the strings. `npm run motion` measures it.

### Bodies

`public/models/athletes.bin` holds 29 people built from the MakeHuman base mesh, which is in the public domain. To rebuild them, clone https://github.com/makehumancommunity/makehuman, then:

```sh
export MAKEHUMAN=/path/to/makehuman
python3 scripts/athletes/folds.py /tmp/folds.npz
python3 scripts/athletes/build.py --folds /tmp/folds.npz
python3 scripts/athletes/crowd.py
```

Hair, brows and beards are grown at run time in `view/hair.js`. Courts, crowds, textures, music and every sound are generated in code.

## Tests

`npm test` covers scoring, serves, shot legality from every part of the court, timing, dives, lets, tiredness, whole matches against all twenty-one rivals, saving and repair, the daily balls, and the motion limits.

`npm run test:browser` builds a copy that exposes the running app and drives it in Chromium at desktop, phone and sideways-phone sizes: every screen fits, a real swipe serves and plays the shot it draws, pausing holds the ball, a match reaches its result and is remembered, two thumbs play two players, and a failed download explains itself.

Tests render in software. Their speed says nothing about a real graphics card.

## Still to check by hand

- A full match on a real iPhone and a real Android phone, both ways up, with sound.
- Two real gamepads, including rumble.
- Frame rate on an ordinary laptop with integrated graphics. The picture lowers its own resolution, then its quality, when frames run long.

## Release

Run `npm run validate` and read the diff. Commit only when the owner asks, under the configured human identity, show the summary, and wait for a decision before pushing or deploying. Never add ChatGPT as author, committer, contributor or co-author. Keep commercial research in the ignored `artifacts/` folder.

The invitation-only ChatGPT Site is separate: open its own source checkout, copy the verified build, and keep its project ID and audience. GitHub Pages is a manual opt-in.
