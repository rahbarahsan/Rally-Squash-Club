// Builds the game. node scripts/build.mjs [--single] [--link url] [--test] [--out dir]
//   --single  one self-contained HTML file, for sharing or embedding
//   --link    the public address to put in shared results, for copies that are embedded
//   --test    exposes the running app to browser tests
import {
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { bundle, root } from './bundle.mjs';

const flag = (name) => process.argv.includes(`--${name}`);
const value = (name) => process.argv[process.argv.indexOf(`--${name}`) + 1];
const output = resolve(root, flag('out') ? value('out') : 'dist');
const single = flag('single');

if (relative(root, output).startsWith('..') || output === root)
  throw new Error('Build output must stay inside the project');
const info = await lstat(output).catch((e) => {
  if (e.code !== 'ENOENT') throw e;
});
if (info?.isSymbolicLink())
  throw new Error('Refusing to replace a linked build directory');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

/** One file cannot afford every alphabet: keep Latin and extended Latin. */
const latinOnly = {
  name: 'latin-only',
  setup(b) {
    b.onLoad({ filter: /@fontsource-variable.*\.css$/ }, async ({ path }) => {
      const css = await readFile(path, 'utf8');
      const kept = css
        .split('@font-face')
        .filter((block) => /-latin-standard-normal/.test(block));
      return {
        contents: kept.map((b2) => `@font-face${b2}`).join('\n'),
        loader: 'css',
      };
    });
  },
};
const options = bundle({
  outfile: resolve(output, 'app.js'),
  test: flag('test'),
  link: flag('link') ? value('link') : '',
  offline: !single,
});
if (single) {
  options.loader['.woff2'] = 'dataurl';
  options.plugins = [latinOnly];
}
const result = await build({
  ...options,
  minify: true,
  legalComments: 'eof',
  write: !single,
  metafile: true,
});

if (single) {
  const text = (ext) =>
    result.outputFiles.find((f) => f.path.endsWith(ext)).text;
  const models = {};
  for (const name of ['athletes.bin', 'folds.webp', 'crowd.bin'])
    models[`models/${name}`] = (
      await readFile(resolve(root, 'public/models', name))
    ).toString('base64');
  const page = await readFile(resolve(root, 'public/index.html'), 'utf8');
  const boot = page.slice(
    page.indexOf('<div id="app">'),
    page.indexOf('<script'),
  );
  const icon = (
    await readFile(resolve(root, 'public/icons/icon.svg'), 'utf8')
  ).trim();
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no" />
<meta name="theme-color" content="#0b1f1d" />
<title>Rally Squash Club</title>
<link rel="icon" href="data:image/svg+xml;base64,${Buffer.from(icon).toString('base64')}" />
<style>${text('.css')}</style>
</head>
<body>
${boot}
<script>globalThis.RALLY_ASSETS=${JSON.stringify(models)};</script>
<script>${text('.js').replaceAll('</script', '<\\/script')}</script>
</body>
</html>`;
  await writeFile(resolve(output, 'rally.html'), html);
  console.log(`rally.html ${(html.length / 1e6).toFixed(1)} MB`);
} else {
  await cp(resolve(root, 'public'), output, { recursive: true });
  await cp(
    resolve(root, 'THIRD_PARTY_NOTICES.md'),
    resolve(output, 'THIRD_PARTY_NOTICES.md'),
  );
  // A small service worker keeps a copy on the device, so the game opens without
  // a connection. A new release waits until the old one is closed, so that no
  // page ever loads half of each.
  const files = [];
  const walk = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const path = resolve(dir, e.name);
      if (e.isDirectory()) await walk(path);
      else files.push(relative(output, path).replaceAll('\\', '/'));
    }
  };
  await walk(output);
  const hash = createHash('sha256');
  for (const f of files.sort())
    hash.update(f).update(await readFile(resolve(output, f)));
  const id = hash.digest('hex').slice(0, 12);
  await writeFile(
    resolve(output, 'sw.js'),
    `const CACHE = 'rally-${id}';
const FILES = ${JSON.stringify(['./', ...files.filter((f) => !/\.md$|^share\.jpg$/.test(f))])};
addEventListener('install', (e) =>
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' }))),
    ),
  ),
);
addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((all) => all.filter((n) => n.startsWith('rally-') && n !== CACHE))
      .then((old) => Promise.all(old.map((n) => caches.delete(n))))
      .then(() => clients.claim()),
  ),
);
addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches
      .open(CACHE)
      .then((c) => c.match(e.request, { ignoreSearch: true }))
      .then((kept) => kept || fetch(e.request)),
  );
});
`,
  );
  const size = Object.values(result.metafile.outputs).reduce(
    (n, o) => n + o.bytes,
    0,
  );
  console.log(
    `dist ready: code, styles and fonts ${(size / 1e6).toFixed(2)} MB, build ${id}`,
  );
}
