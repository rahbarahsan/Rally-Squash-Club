# Rally Squash Club

[![Two players on a blue glass court, one lunging to reach the ball](public/share.jpg)](https://rahbarahsan.github.io/Rally-Squash-Club/)

**[Play it in your browser](https://rahbarahsan.github.io/Rally-Squash-Club/)**, on a phone or a computer. It is free, with nothing to install.

Squash with real footwork. Draw the shot with your thumb, or play it with a key or two, and your player runs, steps in and hits it. Climb a ladder of twenty-one rivals through seven clubs, from a cellar with a rubber plant to the World Final.

## How to play

| Shot       | Touch                         | Keyboard             | Gamepad (right stick) |
| ---------- | ----------------------------- | -------------------- | --------------------- |
| Drive      | Swipe up                      | `↑`                  | Flick up              |
| Crosscourt | Swipe up and across           | Hold `←` or `→`, `↑` | Flick up and across   |
| Lob        | Scoop: down, then up          | `Shift` + `↑`        | Down, then up         |
| Drop       | Swipe down                    | `↓`                  | Flick down            |
| Kill       | Chop down hard                | `Shift` + `↓`        | Snap down             |
| Boast      | Swipe into the near side wall | Tap `←` or `→`       | Flick sideways        |

Play your shot as the ring closes on the ball. The closer you are to the moment, the harder and straighter it goes. Your feet find the ball by themselves unless you ask to steer.

On a keyboard, hold `←` or `→` with any shot to send it to that side: a dotted line shows where it will go. Without a direction the ball goes down the wall it is already near.

Every key can be changed in Settings. There is also one key for each shot (`J` `K` `L` `I` `U`), and the mouse can draw shots if you switch it on.

- **Two yellow dots.** Perfect shots in a row, and time spent on the T, fill them. One dot buys a dive at a ball that is otherwise lost. Both buy focus, which slows time.
- **Lets and strokes.** The referee steps in only when being blocked costs you the ball. You can ask for them yourself, or switch them off, in Settings.
- **Ladder, quick match, training, Daily Ten.** The Daily Ten gives everybody the same ten balls each day.
- **Two players** share one screen: a thumb each on a phone or tablet, half a keyboard each on a computer, or gamepads.

Every control, camera and rule of comfort is in Settings: footwork, swipe length, left hand, larger text, ball colour, game speed, camera shake, replays, slow motion, dives and lets.

## Run it

Node.js 24 is needed.

```sh
npm ci
npm run dev        # http://127.0.0.1:8000
```

That is the game while you work on it: saving a file refreshes the page.

| Command                | What it does                                               |
| ---------------------- | ---------------------------------------------------------- |
| `npm run build`        | Makes the finished game in `dist/`                         |
| `npm run preview`      | Shows the finished game at http://127.0.0.1:8080           |
| `npm run build:single` | Makes the whole game as one HTML file in `dist-single/`    |
| `npm run validate`     | Lint, formatting, simulation tests, a build, browser tests |

The finished game is static files. It has no server, no accounts, no adverts and no network calls after loading; progress is kept in the browser, and once opened it also plays without a connection. It needs WebGL 2.

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [development guide](docs/development.md) for how it is put together, and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the work of others that it builds on.

## Publishing

Every push to `main` goes live on GitHub Pages once the [checks](.github/workflows/pages.yml) pass, usually within ten minutes. If a check fails, nothing changes for players. Keep unfinished work on a branch and merge it when it is ready.

People who have played before keep a copy on their device. After you publish a new version, their game fetches it quietly and shows it the next time they open it.

For a site that hosts games, zip the contents of `dist/`: `index.html` is at the top level, as they ask for.
