import { expect } from '@playwright/test';

export const KEY = 'rally-squash-club-4';
/** Collects anything the page complains about, to be checked at the end of a test. */
export function listen(page) {
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e.stack || e)));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400 && !/\.png$/.test(r.url()))
      problems.push(`${r.status()} ${r.url()}`);
  });
  return problems;
}
/** Opens the game with a save that has already met the club, and steps through the door. */
export async function enter(page, save = {}) {
  await page.addInitScript(
    ([key, data]) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify(data));
    },
    [
      KEY,
      {
        intro: true,
        ...save,
        settings: { quality: 'low', music: 0, ...save.settings },
      },
    ],
  );
  await page.goto('/');
  await expect(page.locator('#boot.ready')).toBeVisible({ timeout: 120000 });
  await page.locator('#boot').click();
  await expect(page.locator('#boot')).toHaveCount(0);
}
/**
 * Software rendering is slow, so tests stop the real clock and step the game by hand,
 * drawing only the last frame of each batch.
 */
export async function takeClock(page) {
  await page.evaluate(() => {
    const { app } = globalThis;
    app.halted = true;
    let clock = performance.now();
    globalThis.step = (frames, each, show = true) => {
      const draw = app.stage.render;
      for (let i = 0; i < frames; i++) {
        clock += 1000 / 60;
        const s = app.session;
        if (!s) break;
        app.stage.render =
          show && i === frames - 1 ? draw.bind(app.stage) : () => {};
        each?.(s, i);
        s.tick(1 / 60, clock);
      }
      app.stage.render = draw;
      const g = app.session?.game;
      return (
        g && {
          phase: g.phase,
          turn: g.turn,
          score: [...g.score],
          rally: g.rally,
          server: g.server,
        }
      );
    };
  });
}
/** A quick match on court with the player serving. */
export async function quickMatch(page, options = {}) {
  await takeClock(page);
  await page.evaluate((o) => {
    const { app } = globalThis;
    app.startQuick({
      rival: 'marjorie',
      venue: 'club',
      format: 'sprint',
      level: 0,
      ...o,
    });
  }, options);
  await page.waitForFunction(() => globalThis.app.session?.card);
  await page.evaluate(() => {
    const s = globalThis.app.session;
    s.hurry();
    s.hurry();
    s.game.server = 0;
    s.game.prepareServe();
    globalThis.step(40);
  });
}
