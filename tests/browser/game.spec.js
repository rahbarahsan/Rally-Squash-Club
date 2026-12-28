import { expect, test } from '@playwright/test';
import { KEY, enter, listen, quickMatch, takeClock } from './helpers.js';

/** What shows when something that is not text is written on the screen. */
const GARBAGE = /\[object|undefined|NaN|null/;

test('opens at the clubhouse and every screen fits the window', async ({
  page,
}) => {
  const problems = listen(page);
  await enter(page, {
    ladder: { marjorie: { stars: [true, true, true], won: 1, lost: 0 } },
    dots: 400,
  });
  await expect(
    page.getByRole('navigation', { name: 'Main menu' }),
  ).toBeVisible();
  // Including the narrowest phones people still carry.
  const { width: usual, height } = page.viewportSize();
  const width = Math.min(usual, usual < height ? 360 : usual);
  if (width < usual) await page.setViewportSize({ width, height });
  for (const name of [
    'home',
    'ladder',
    'quick',
    'versus',
    'training',
    'daily',
    'locker',
    'records',
    'settings',
    'welcome',
  ]) {
    await page.evaluate((n) => globalThis.app.show(n), name);
    await expect(page.locator('.layer button').first()).toBeVisible();
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    expect(wide, `${name} scrolls sideways`).toBeLessThanOrEqual(width);
    // Everything that can be pressed is inside the window and has a name.
    const bad = await page.evaluate(() =>
      [...document.querySelectorAll('.layer button')]
        .filter((b) => b.offsetParent)
        .map((b) => ({
          r: b.getBoundingClientRect(),
          name: (b.textContent || b.getAttribute('aria-label') || '').trim(),
        }))
        .filter(
          ({ r, name: n }) => r.left < -1 || r.right > innerWidth + 1 || !n,
        )
        .map(
          ({ name: n, r }) =>
            `${n || '(no name)'} at ${Math.round(r.left)} to ${Math.round(r.right)}`,
        ),
    );
    expect(bad, name).toEqual([]);
    await expect(page.locator('.layer'), name).not.toContainText(GARBAGE);
  }
  expect(problems).toEqual([]);
});

test('a newcomer can play anybody, anywhere', async ({ page }) => {
  const problems = listen(page);
  await enter(page);
  await page.evaluate(() => globalThis.app.show('quick'));
  const rivals = page.getByRole('radio');
  await expect(rivals).toHaveCount(21);
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
  await page.getByRole('radio', { name: 'Zara' }).click();
  await takeClock(page);
  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForFunction(() => globalThis.app.session?.card);
  const [rival, again] = await page.evaluate(() => [
    globalThis.app.session.setup.rival.id,
    globalThis.app.save.data.quick.rival,
  ]);
  expect(rival).toBe('zara');
  expect(again, 'and is offered them again next time').toBe('zara');
  expect(problems).toEqual([]);
});

test('turning the phone in the middle of a rally shows the whole court at once', async ({
  page,
}) => {
  const problems = listen(page);
  await enter(page);
  await quickMatch(page);
  await page.evaluate(() => {
    globalThis.app.session.game.intend(0, { type: 'serve', power: 0.5 });
    globalThis.step(90, null, false);
  });
  const { width, height } = page.viewportSize();
  await page.setViewportSize({ width: height, height: width });
  await page.waitForFunction((w) => globalThis.app.stage.width === w, height);
  const seen = await page.evaluate(() => {
    // One frame, not a second of drifting.
    globalThis.step(1);
    const { rig } = globalThis.app.stage;
    const V = rig.camera.position.constructor;
    return [
      [-3.2, 0, 0],
      [3.2, 0, 0],
      [0, 4.3, 0],
      [0, 0, 8.9],
    ].map((p) => {
      const q = new V(...p).project(rig.camera);
      return Math.max(Math.abs(q.x), Math.abs(q.y));
    });
  });
  for (const edge of seen) expect(edge).toBeLessThan(1.02);
  expect(await page.evaluate(() => globalThis.app.session.game.phase)).toBe(
    'rally',
  );
  expect(problems).toEqual([]);
});

test('a swipe serves, and the next swipe plays the shot it draws', async ({
  page,
  isMobile,
}) => {
  const problems = listen(page);
  // On a computer, drawing shots with the mouse is something you choose.
  await enter(page, { version: 5, settings: { mouse: 'hold' } });
  await quickMatch(page);
  const { width, height } = page.viewportSize();
  const swipe = async (dx, dy) => {
    const [x, y] = [width * 0.6, height * 0.7];
    if (isMobile) {
      const cdp = await page.context().newCDPSession(page);
      const send = (type, px, py) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' ? [] : [{ x: px, y: py }],
        });
      await send('touchStart', x, y);
      for (let i = 1; i <= 5; i++)
        await send('touchMove', x + (dx * i) / 5, y + (dy * i) / 5);
      await send('touchEnd');
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 5 });
      await page.mouse.up();
    }
  };
  await swipe(0, -120);
  const served = await page.evaluate(() => {
    const { game } = globalThis.app.session;
    for (let i = 0; i < 180 && game.phase === 'ready'; i++)
      globalThis.step(1, null, false);
    return [game.phase, game.lastHit];
  });
  expect(served).toEqual(['rally', 0]);
  // Run until the ball is on its way back to us and within reach, then swipe down for a drop.
  await page.evaluate(() => {
    const { game: g } = globalThis.app.session;
    for (let i = 0; i < 600; i++) {
      globalThis.step(1, null, false);
      const f = g.forecast(0);
      if (g.phase === 'ready' && g.server === 0)
        g.intend(0, { type: 'serve', power: 0.5 });
      if (
        g.phase === 'rally' &&
        g.turn === 0 &&
        g.ball.frontHit &&
        f?.reachable &&
        f.t < 0.5
      )
        return;
    }
  });
  await swipe(0, 110);
  const shot = await page.evaluate(() => {
    const { players } = globalThis.app.session.game;
    return (
      players[0].queue?.type ||
      players[0].strike?.shot.type ||
      globalThis.app.session.lastSwipe
    );
  });
  expect(['drop', 'kill']).toContain(shot);
  expect(problems).toEqual([]);
});

test('pausing stops everything and carrying on resumes it', async ({
  page,
}) => {
  await enter(page);
  await quickMatch(page);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await expect(page.locator('.layer')).not.toContainText(GARBAGE);
  const [before, after] = await page.evaluate(() => {
    const g = globalThis.app.session.game;
    const a = g.elapsed;
    globalThis.step(30);
    return [a, g.elapsed];
  });
  expect(after).toBe(before);
  await page.getByRole('button', { name: 'Carry on' }).click();
  await page.waitForFunction(() => !globalThis.app.session.paused);
});

test('a whole match ends on the result, and the ladder remembers it', async ({
  page,
}) => {
  const problems = listen(page);
  await enter(page);
  await takeClock(page);
  await page.evaluate(() =>
    globalThis.app.startLadder(globalThis.app.save.next),
  );
  await page.waitForFunction(() => globalThis.app.session?.card);
  const outcome = await page.evaluate(() => {
    const { app } = globalThis;
    const s = app.session;
    s.hurry();
    s.hurry();
    for (let i = 0; i < 4000 && app.screenName !== 'result'; i++)
      globalThis.step(
        12,
        () => {
          const g = s.game;
          if (g.phase === 'rally') g.award(0, 'Double bounce');
          if (g.phase === 'ready')
            g.intend(g.server, { type: 'serve', power: 0.5 });
          if (s.replay) s.skip();
        },
        false,
      );
    return {
      screen: app.screenName,
      won: app.save.beaten('marjorie'),
      dots: app.save.data.dots,
    };
  });
  expect(outcome.screen).toBe('result');
  expect(outcome.won).toBe(true);
  expect(outcome.dots).toBeGreaterThan(0);
  await expect(page.getByRole('heading', { name: 'You win' })).toBeVisible();
  await page.evaluate(() => globalThis.app.save.flush());
  const saved = await page.evaluate(
    (k) => JSON.parse(localStorage.getItem(k)),
    KEY,
  );
  expect(saved.ladder.marjorie.won).toBe(1);
  expect(problems).toEqual([]);
});

test('two people share a screen, each half with its own thumb', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'needs a touchscreen');
  await enter(page);
  await takeClock(page);
  await page.evaluate(() =>
    globalThis.app.startVersus({
      venue: 'club',
      format: 'sprint',
      seats: ['touch', 'touch'],
      second: 'astrid',
    }),
  );
  await page.waitForFunction(() => globalThis.app.session?.card);
  await page.evaluate(() => {
    const s = globalThis.app.session;
    s.hurry();
    s.hurry();
    globalThis.asked = [];
    const { gesture } = s;
    s.gesture = (seat, g) => (
      globalThis.asked.push(seat),
      gesture.call(s, seat, g)
    );
    globalThis.step(5);
  });
  const { width, height } = page.viewportSize();
  const cdp = await page.context().newCDPSession(page);
  const thumbs = (k) => [
    { id: 1, x: width * 0.25, y: height * 0.75 - 110 * k },
    { id: 2, x: width * 0.75, y: height * 0.75 - 110 * k },
  ];
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: thumbs(0),
  });
  for (let i = 1; i <= 5; i++)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: thumbs(i / 5),
    });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  expect((await page.evaluate(() => globalThis.asked)).sort()).toEqual([0, 1]);
});

test('keys can be changed, and the new key plays the shot', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'needs a keyboard');
  await enter(page);
  await page.evaluate(() => globalThis.app.show('settings'));
  await page.locator('[data-k=swipeUp]').click();
  await page.keyboard.press('KeyT');
  await expect(page.locator('[data-k=swipeUp] kbd')).toHaveText('T');
  await quickMatch(page);
  await expect(page.locator('.hint')).toContainText('Press T');
  await page.keyboard.press('KeyT');
  await page.waitForTimeout(120);
  const served = await page.evaluate(() => {
    globalThis.step(60);
    return globalThis.app.session.game.phase;
  });
  expect(served).toBe('rally');
});

test('a held direction aims any shot, and a tap on its own is a boast', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'needs a keyboard');
  await enter(page);
  await quickMatch(page);
  await page.evaluate(() => {
    const s = globalThis.app.session;
    globalThis.asked = [];
    s.gesture = (seat, g) =>
      globalThis.asked.push(
        [
          g.scoop
            ? 'lob'
            : g.power === 1
              ? 'kill'
              : g.power < 0.5
                ? 'drop'
                : '',
          Math.abs(g.angle) === 90 ? 'boast' : '',
          g.angle === 0 || g.angle === 180
            ? 'straight'
            : g.angle < 0
              ? 'left'
              : 'right',
        ]
          .filter(Boolean)
          .join(' '),
      );
    s.shot = (seat, { type, x }) => globalThis.asked.push(`${type} ${x}`);
  });
  const said = async () => {
    await page.waitForTimeout(110);
    return page.evaluate(() => globalThis.asked.splice(0));
  };
  const { keyboard } = page;

  // Held for as long as you like, whichever way you play the shot.
  await keyboard.down('ArrowLeft');
  await page.waitForTimeout(400);
  expect(await said(), 'aiming alone hits nothing').toEqual([]);
  expect(
    await page.evaluate(() => globalThis.app.session.asked[0].angle),
  ).toBeLessThan(0);
  await keyboard.press('ArrowUp');
  await keyboard.press('ArrowDown');
  await keyboard.press('KeyL');
  await keyboard.down('ShiftLeft');
  await keyboard.press('ArrowUp');
  await keyboard.press('ArrowDown');
  await keyboard.up('ShiftLeft');
  await keyboard.up('ArrowLeft');
  expect(await said()).toEqual([
    'left',
    'drop left',
    'lob -1',
    'lob left',
    'kill left',
  ]);
  expect(await page.evaluate(() => globalThis.app.session.asked[0])).toBe(null);

  // The two keys may also land in the other order, almost together.
  await keyboard.down('ArrowUp');
  await keyboard.down('ArrowRight');
  await keyboard.up('ArrowUp');
  await keyboard.up('ArrowRight');
  expect(await said()).toEqual(['right']);

  await keyboard.press('ArrowUp');
  expect(await said()).toEqual(['straight']);
  await keyboard.press('ArrowRight', { delay: 60 });
  expect(await said()).toEqual(['boast right']);
});

test('two people can share one keyboard', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a keyboard');
  await enter(page);
  await takeClock(page);
  await page.evaluate(() => globalThis.app.show('versus'));
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => globalThis.app.session?.card);
  await page.evaluate(() => {
    const s = globalThis.app.session;
    s.hurry();
    s.hurry();
    globalThis.asked = [];
    const { gesture } = s;
    s.gesture = (seat, g) => (
      globalThis.asked.push([seat, g.scoop, Math.round(g.angle)]),
      gesture.call(s, seat, g)
    );
    globalThis.step(5);
  });
  await page.keyboard.press('KeyW');
  await page.waitForTimeout(120);
  await page.keyboard.down('ShiftRight');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.up('ShiftRight');
  await page.waitForTimeout(120);
  expect(await page.evaluate(() => globalThis.asked)).toEqual([
    [0, false, 0],
    [1, true, 0],
  ]);
});

test('a download that fails says what to do', async ({ page }) => {
  await page.route('**/models/athletes.bin', (r) => r.abort());
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('did not load', {
    timeout: 60000,
  });
});
