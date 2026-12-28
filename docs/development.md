# Development guide

## Shape of the code

```
src/core   the game itself: rules, ball, rivals, drills. No browser code.
src/view   three.js: courts, athletes, camera, effects.
src/app    screens, input, sound, saving, and the sessions that join core to view.
```

`npm run dev` serves the game from memory and refreshes the page when a file in `src/` is saved. In the browser's console, `app` is the running game: `app.session.game` is the match, `app.save.data` is the save. Nothing is written to disk and nothing is kept offline, so what you see is always the latest.

`src/core` never imports from the other two, and lint gives it no browser globals. Everything in it can run in Node, which is how the tests and the balance report work.

### The match (`core/engine.js`)

`SquashGame.update(dt, inputs)` advances the match and queues events (`hit`, `bounce`, `swing`, `dive`, `lost`, `decision`, `point`, `game`, `over` and so on). `drainEvents()` hands them over once. Views and sounds react to events and read state; they never change it.

Shots are planned, not simulated from racket contact. `core/flight.js` finds a launch that is legal and lands where the shot should, given where the ball is, then the ball flies under gravity and drag and bounces off whatever it meets. `SquashGame.grade` turns timing and stretch into quality, and quality into error.

A swipe is only a request. The swing fires at the best moment the ball offers, and how close the request came to it decides the quality. `core/swipe.js` turns a path, a stick flick or a chord of keys into the same `{ angle, power, scoop, length }`.

**Dives** cost one of the two focus dots (`DIVE_COST`). Focus comes from perfect shots in a row, from holding the T, and from winners. Rivals pay the same price.

**Lets** follow one rule: if a player was blocked and that cost them the ball, the point is replayed, or awarded if the block stopped a winning swing. Nothing is called when it made no difference. The `lets` option is `auto`, `ask` or `off`.

### Rivals (`core/ai.js`, `core/rivals.js`)

`attributes(skill)` maps one number to speed, reach, reaction, accuracy, timing and touch, and each rival bends those to suit their character. `recoverySpot` decides where they wait, and follows averages taken from real matches: deeper behind a player digging in the back corner, further up when the ball is short.

### Motion (`view/footwork.js`, `view/pose.js`)

There are no recorded animations. Three things make a body move:

- **Footwork** plans steps. `core/glide.js` holds the rules for how players gather and lose speed; the match uses them to move, and the feet use the same rules to foresee where the body will be. A foot lands ahead of the hips by half of what the body will cover while it is down. Each planted foot is held by its ball, so it can pivot and lift its heel without sliding. The last stride before a stroke becomes a lunge that lands just before contact.
- **Orientation** (`AthletePose.orient`) turns the body: towards the ball while waiting, along the run while covering ground, side-on over the last half second. Hips lead, shoulders follow, and they can only part so far.
- **The stroke** is one smooth curve through seven moments (`BEATS`), with contact pinned to the strings. Hips, chest and head ride critically damped springs.

To see what a change does:

```sh
npm run build -- --test --out dist-test
node tools/film.mjs strip.png --list --count 20             # when is each shot hit?
node tools/film.mjs strip.png --from 440 --every 5 --view behind
node tools/film.mjs strip.png --from 440 --every 5 --view game --who 1
npm run motion                                               # what jerks, and when?
```

`film.mjs` plays the same match every time for a given `--seed`, so a strip from before a change and one from after can be laid side by side. Set `CHROME_PATH` to use a browser you already have.

### Controls (`app/input.js`, `app/keys.js`)

Touch, mouse, keys and sticks all end up as the same gesture. `keys.js` holds the default keys, the two halves of a shared keyboard, and `howTo(shot, hands)`, which describes a shot in the words of whatever is in the player's hands. Hints should always go through it. A direction key is held to aim: it hits nothing until a shot key joins it, and only counts as a shot (a boast) if it is let go at once. Because the game sometimes has to wait to be sure, a gesture carries `ago`, the seconds since the key really went down.

### Keeping up to speed (`view/governor.js`)

A slow phone must never mean a slow match. `Governor` holds a ladder of pictures, from the best quality to the lightest, and is told two things: how far apart frames arrive, and, when asked, what a frame really costs. It times a few frames during every walk-on, before anybody is playing, and again whenever frames arrive late. If a frame is cheap but still late, something else is to blame, such as a battery saver, and the picture is left alone. The step that suited a device is kept in the save.

It is plain arithmetic, so `tests/governor.test.mjs` runs it on pretend phones. On a real one, **Settings → Picture → Show frame rate** prints the frame rate, the quality and how sharp it is drawing.

The match itself runs at `rivalTempo` (`core/rivals.js`). Change it with care: rallies should have a shot every one to two seconds, and there is a test for that.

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

`npm test` covers scoring, serves, shot legality from every part of the court, timing, dives, lets, tiredness, whole matches against all twenty-one rivals, saving and repair, the daily balls, the keys, and how players move: no jolts, no sliding feet, a foot in front of every stride, and a step in to the ball.

`npm run test:browser` builds a copy that exposes the running app and drives it in Chromium at desktop, phone and sideways-phone sizes: every screen fits, a real swipe serves and plays the shot it draws, pausing holds the ball, a match reaches its result and is remembered, two thumbs or two halves of a keyboard play two players, a changed key plays its shot, and a failed download explains itself.

Tests render in software. Their speed says nothing about a real graphics card.

## Still to check by hand

- A full match on a real iPhone and a real Android phone, both ways up, with sound.
- Two real gamepads, including rumble.
- Frame rate on an ordinary laptop with integrated graphics. The picture lowers its own resolution, then its quality, when frames run long.

## Release

Run `npm run validate` and read the diff. Commit only when the owner asks, under the configured human identity and no other, show the summary, and wait for a decision before pushing or deploying. Keep commercial research in the ignored `artifacts/` folder.

A push to `main` goes live on GitHub Pages once the checks pass; see the README. An older version is still hosted elsewhere by invitation and is not updated from here.
