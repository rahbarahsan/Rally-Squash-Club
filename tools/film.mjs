// A film strip of one player, for judging how a body moves. Needs a test build first:
//   node scripts/build.mjs --test --out dist-test
//   node tools/film.mjs out.png --who 0 --from 300 --every 4 --count 24 --view behind
//
// --who     0 for you, 1 for the rival
// --from    first frame of the match to show (60 a second); --every and --count follow on
// --view    behind, side, front, left, above, or game for the camera players see
// --seed --rival --venue --cols --tile --quality   as you would expect
// --list    print when each shot in the first --count seconds is hit, and draw nothing
// Set CHROME_PATH to use a browser that is already installed.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : isNaN(args[i + 1]) ? args[i + 1] : +args[i + 1];
};
const out = args[0]?.startsWith('--') || !args[0] ? 'film.png' : args[0];
const o = {
  who: opt('who', 0),
  from: opt('from', 200),
  every: opt('every', 4),
  count: opt('count', 24),
  view: opt('view', 'behind'),
  seed: opt('seed', 7),
  rival: opt('rival', 'idris'),
  me: opt('me', 'you-4'),
  venue: opt('venue', 'club'),
  cols: opt('cols', 8),
  tile: opt('tile', 300),
  quality: opt('quality', 'low'),
  away: opt('away', 3.4),
  list: args.includes('--list'),
};
const PORT = 8000 + (process.pid % 900) + 50;
const root = fileURLToPath(new URL('..', import.meta.url));
const server = spawn(
  process.execPath,
  [`${root}scripts/serve.mjs`, `${root}dist-test`, String(PORT)],
  { stdio: 'ignore' },
);
await new Promise((r) => setTimeout(r, 500));
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
});
try {
  const wide = o.view === 'game';
  const page = await browser.newPage({
    bypassCSP: true,
    serviceWorkers: 'block',
    viewport: wide
      ? { width: 1280, height: 720 }
      : { width: o.tile, height: Math.round(o.tile * 1.15) },
  });
  page.on('pageerror', (e) => console.error(e.stack));
  await page.addInitScript(
    ([quality, person]) =>
      localStorage.setItem(
        'rally-squash-club-4',
        JSON.stringify({
          intro: true,
          settings: { quality },
          wardrobe: { person },
        }),
      ),
    [o.quality, o.me],
  );
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForSelector('#boot.ready', { timeout: 120000 });
  await page.locator('#boot').click();
  await page.waitForTimeout(800);
  const picture = await page.evaluate(async (c) => {
    const { app } = globalThis;
    app.halted = true;
    // The same match every time, whatever is being drawn.
    const dice = (seed) => {
      let s = seed * 7919 + 1;
      return () => (s = (s * 16807) % 2147483647) / 2147483647;
    };
    Math.random = dice(3);
    app.startQuick({
      rival: c.rival,
      venue: c.venue,
      format: 'short',
      level: 0,
    });
    await new Promise((r) => {
      const t = setInterval(
        () => app.session?.card && (clearInterval(t), r()),
        30,
      );
    });
    const play = app.session;
    play.hurry();
    play.hurry();
    const g = play.game;
    g.rng = dice(c.seed);
    g.server = c.who;
    g.prepareServe();
    // You play a sensible game: a mix of shots, each called at a good moment.
    const pick = dice(c.seed + 50);
    const shots = ['drive', 'drive', 'cross', 'drop', 'cross', 'lob', 'boast'];
    const play0 = () => {
      const f = g.forecast(0);
      const me = g.players[0];
      if (g.phase !== 'rally' || g.turn || !f || !g.ball.frontHit) return;
      if (f.t < 0.15 && !me.queue && !me.strike)
        g.intend(0, {
          type: shots[Math.floor(pick() * shots.length)],
          power: 0.6,
        });
    };
    const { stage } = app;
    const { rig } = stage;
    const THREE = rig.camera.position.constructor;
    const canvas = stage.renderer.domElement;
    const rows = Math.ceil(c.count / c.cols);
    const [w, h] = [c.tile, Math.round(c.tile * 1.15)];
    const sheet = document.createElement('canvas');
    sheet.width = w * c.cols;
    sheet.height = h * rows;
    const pen = sheet.getContext('2d');
    const angles = {
      behind: 0,
      side: Math.PI / 2,
      front: Math.PI,
      left: -Math.PI / 2,
    };
    const goal = rig.goal.bind(rig);
    const look = new THREE(0, 0, 0);
    if (c.view !== 'game')
      rig.goal = (scene) => {
        const p = scene.players[c.who];
        look.set(p.x, 0.85, p.z);
        const a = angles[c.view] ?? 0;
        const pos =
          c.view === 'above'
            ? new THREE(p.x, 5.4, p.z + 0.01)
            : new THREE(
                p.x + Math.sin(a) * c.away,
                1.35,
                p.z + Math.cos(a) * c.away,
              );
        return { pos, look: look.clone(), fov: 38, sx: 0, sy: 0, rate: 1e9 };
      };
    else rig.goal = goal;
    let clock = performance.now();
    if (c.list) {
      stage.render = () => {};
      const shots = [];
      let was = [0, 0];
      for (let f = 0; f < c.count * 60; f++) {
        clock += 1000 / 60;
        play0();
        play.tick(1 / 60, clock);
        if (g.phase === 'ready' && g.clock > 0.5 && !g.toss)
          g.intend(g.server, { type: 'serve', power: 0.5 });
        g.players.forEach((p, i) => {
          if (p.swing > was[i])
            shots.push(
              `${f} ${i ? 'rival' : 'you  '} ${p.side > 0 ? 'forehand' : 'backhand'} ${p.dive ? 'dive' : p.stroke || ''}`,
            );
          was[i] = p.swing;
        });
      }
      return shots.join('\n');
    }
    const draw = stage.render.bind(stage);
    const last = c.from + (c.count - 1) * c.every;
    for (let f = 0, n = 0; f <= last; f++) {
      clock += 1000 / 60;
      const show = f >= c.from && (f - c.from) % c.every === 0;
      stage.render = show
        ? draw
        : (v, dt, ui) => {
            stage.people.forEach((a, i) =>
              a.update(v.players[i], v.ball, dt * (ui.slow ?? 1)),
            );
            rig.update(v, dt);
          };
      play0();
      play.tick(1 / 60, clock);
      if (g.phase === 'ready' && g.clock > 0.5 && !g.toss)
        g.intend(g.server, { type: 'serve', power: 0.5 });
      if (!show) continue;
      const [x, y] = [(n % c.cols) * w, Math.floor(n / c.cols) * h];
      if (c.view === 'game') {
        const p = g.players[c.who];
        const at = new THREE(p.x, 0.9, p.z).project(rig.camera);
        const size = 330;
        const cx = ((at.x + 1) / 2) * canvas.width;
        const cy = ((1 - at.y) / 2) * canvas.height;
        pen.drawImage(
          canvas,
          cx - size / 2,
          cy - (size * 1.15) / 2,
          size,
          size * 1.15,
          x,
          y,
          w,
          h,
        );
      } else pen.drawImage(canvas, x, y, w, h);
      const p = g.players[c.who];
      pen.fillStyle = '#fff';
      pen.font = '13px sans-serif';
      pen.fillText(
        `${f}  ${p.stance}${p.dive ? ' dive' : ''}${p.swing > 0 ? ' swing' : ''}  v ${Math.hypot(p.vx, p.vz).toFixed(1)}  yaw ${((stage.people[c.who].pose.yaw * 180) / Math.PI).toFixed(0)}`,
        x + 6,
        y + 16,
      );
      n++;
    }
    return sheet.toDataURL('image/png');
  }, o);
  if (o.list) console.log(picture);
  else {
    await writeFile(out, Buffer.from(picture.split(',')[1], 'base64'));
    console.log(`wrote ${out}`);
  }
} finally {
  await browser.close();
  server.kill();
}
