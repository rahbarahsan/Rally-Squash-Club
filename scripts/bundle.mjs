// How the source becomes one script and one stylesheet. Shared by build and dev.
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(
  await readFile(resolve(root, 'package.json'), 'utf8'),
);

/**
 * @param {string} outfile where the script goes; styles and fonts land beside it
 * @param {boolean} test exposes the running app as globalThis.app
 * @param {string} link the public address to put in shared results
 * @param {boolean} offline keeps a copy on the player's device
 */
export const bundle = ({
  outfile,
  test = false,
  link = '',
  offline = true,
}) => ({
  entryPoints: [resolve(root, 'src/app/main.js')],
  bundle: true,
  format: 'iife',
  target: ['chrome109', 'safari16.4', 'firefox115'],
  outfile,
  assetNames: 'fonts/[name]',
  loader: { '.woff2': 'file', '.md': 'text' },
  define: {
    __TEST__: String(test),
    __LINK__: JSON.stringify(link),
    __OFFLINE__: String(offline),
    __VERSION__: JSON.stringify(version),
  },
});
