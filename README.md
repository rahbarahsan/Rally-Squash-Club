# Rally Squash Club

Squash you play with a swipe. Draw the shot and your player hits it: up for a drive, up and across to change sides, down for a drop, a scoop for a lob, sideways for a boast. Climb a ladder of twenty-one rivals through seven clubs, from a cellar with a rubber plant to the World Final.

## How to play

| Shot       | Touch or mouse                | Keyboard      | Gamepad (right stick) |
| ---------- | ----------------------------- | ------------- | --------------------- |
| Drive      | Swipe up                      | `↑`           | Flick up              |
| Crosscourt | Swipe up and across           | `↑` + `←`/`→` | Flick up and across   |
| Lob        | Scoop: down, then up          | `Shift` + `↑` | Down, then up         |
| Drop       | Swipe down                    | `↓`           | Flick down            |
| Kill       | Chop down hard                | `Shift` + `↓` | Snap down             |
| Boast      | Swipe into the near side wall | `←` or `→`    | Flick sideways        |

Swipe as the ring closes on the ball. The closer you are to the moment, the harder and straighter the shot. Your feet find the ball by themselves unless you ask to steer.

- **Two yellow dots.** Perfect shots in a row, and time spent on the T, fill them. One dot buys a dive at a ball that is otherwise lost. Both buy focus, which slows time.
- **Lets and strokes.** The referee steps in only when being blocked costs you the ball. You can ask for them yourself, or switch them off, in Settings.
- **Ladder, quick match, training, Daily Ten.** The Daily Ten gives everybody the same ten balls each day.
- **Two players** share one screen: a thumb each on a phone or tablet, or gamepads, mouse and keys on a computer.

Every control, camera and rule of comfort is in Settings: footwork, swipe length, left hand, larger text, ball colour, game speed, camera shake, replays, slow motion, dives and lets.

## Run it

Node.js 24 is needed.

```sh
npm ci
npm run build
npm run dev        # http://127.0.0.1:8000
```

The built game in `dist/` is static. It has no server, no accounts, no adverts and no network calls after loading; progress is kept in the browser. It needs WebGL 2.

| Command                | What it makes                                            |
| ---------------------- | -------------------------------------------------------- |
| `npm run build`        | The full game in `dist/`                                 |
| `npm run build:single` | The whole game as one HTML file in `dist-single/`        |
| `npm run validate`     | Lint, formatting, simulation tests, build, browser tests |

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [development guide](docs/development.md) for how it is put together, and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the work of others that it builds on.

## The hosted copy

The version hosted at [rally-squash-rahbar.rahbar916.chatgpt.site](https://rally-squash-rahbar.rahbar916.chatgpt.site) is invitation-only and is updated separately from this repository. To ask for access, email **rahbar916@gmail.com** with the address you use to sign in to ChatGPT.

The [GitHub Actions workflow](.github/workflows/pages.yml) checks every push to `main` and every pull request. It does not publish anything. Publishing a copy to GitHub Pages is a manual step: enable **Settings → Pages → Source → GitHub Actions**, then run the workflow from the **Actions** tab on `main` with **publish_pages** ticked. That copy is public.
