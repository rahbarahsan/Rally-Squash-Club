// The few things that differ from one browser and device to the next.
export const VERSION = typeof __VERSION__ !== 'undefined' ? __VERSION__ : 'dev';

export const touchFirst = () =>
  !!globalThis.matchMedia?.('(pointer: coarse)').matches;
export const phone = () =>
  touchFirst() && Math.min(screen.width, screen.height) < 620;

/**
 * Where a shared result should send people. A copy that is embedded in somebody
 * else's page does not know its public address, so the build can supply one.
 */
export function playLink() {
  if (typeof __LINK__ !== 'undefined' && __LINK__) return __LINK__;
  const alone = globalThis.top === globalThis.self;
  return alone && location.protocol === 'https:'
    ? location.origin + location.pathname
    : '';
}
export const fullscreen = {
  get on() {
    return !!document.fullscreenElement;
  },
  get can() {
    return !!(
      document.fullscreenEnabled && document.documentElement.requestFullscreen
    );
  },
  async toggle() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else
        await document.documentElement.requestFullscreen({
          navigationUI: 'hide',
        });
    } catch {}
  },
};
/**
 * Turning the picture without turning the phone. Android allows it in full screen.
 * An iPhone leaves it to whoever is holding it, so there is no button there.
 */
export const turning = {
  get can() {
    return touchFirst() && fullscreen.can && !!screen.orientation?.lock;
  },
  async toggle() {
    const way = innerWidth > innerHeight ? 'portrait' : 'landscape';
    try {
      if (!document.fullscreenElement)
        await document.documentElement.requestFullscreen({
          navigationUI: 'hide',
        });
      await screen.orientation.lock(way);
      return true;
    } catch {
      return false;
    }
  },
};
/**
 * Keeps a copy on the device, so the game opens without a connection. A newer
 * release is fetched quietly and takes over the next time the game is opened.
 */
export async function keepOffline() {
  if (typeof __OFFLINE__ === 'undefined' || !__OFFLINE__) return;
  try {
    const copy = await navigator.serviceWorker?.register('sw.js');
    if (copy?.active) await copy.update();
  } catch {}
}
export function buzz(ms) {
  try {
    navigator.vibrate?.(ms);
  } catch {}
}
export async function share(text) {
  try {
    if (touchFirst() && navigator.share) {
      await navigator.share({ text });
      return 'shared';
    }
  } catch (e) {
    if (e?.name === 'AbortError') return 'cancelled';
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {}
  // Older and embedded browsers: copy through a selection instead.
  const t = document.createElement('textarea');
  t.value = text;
  t.style.cssText = 'position:fixed;opacity:0';
  document.body.append(t);
  t.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {}
  t.remove();
  return ok ? 'copied' : 'failed';
}
