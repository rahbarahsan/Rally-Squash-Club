// Play the game while you work on it: npm run dev [port]
// Saving a file in src/ rebuilds it and refreshes the page. In the browser's
// console, `app` is the running game.
import { resolve } from 'node:path';
import { context } from 'esbuild';
import { bundle, root } from './bundle.mjs';

const host = '127.0.0.1';
const port = Number(process.argv[2]) || 8000;
const folder = resolve(root, 'public');
const work = await context({
  ...bundle({
    outfile: resolve(folder, 'app.js'),
    test: true,
    offline: false,
  }),
  // Nothing is written: the page shell and models come from public/, the rest
  // from memory.
  write: false,
  sourcemap: true,
  logLevel: 'warning',
  banner: {
    js: "new EventSource('/esbuild').addEventListener('change',()=>location.reload());",
  },
});
await work.watch();
await work.serve({ servedir: folder, host, port });
console.log(`http://${host}:${port}  (Ctrl+C stops it)`);
