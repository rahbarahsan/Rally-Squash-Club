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
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const flag = (name) => process.argv.includes(`--${name}`);
const value = (name) => process.argv[process.argv.indexOf(`--${name}`) + 1];
const output = resolve(root, flag('out') ? value('out') : 'dist');
const { version } = JSON.parse(
  await readFile(resolve(root, 'package.json'), 'utf8'),
);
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
const result = await build({
  entryPoints: [resolve(root, 'src/app/main.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['chrome109', 'safari16.4', 'firefox115'],
  outfile: resolve(output, 'app.js'),
  assetNames: 'fonts/[name]',
  loader: { '.woff2': single ? 'dataurl' : 'file', '.md': 'text' },
  plugins: single ? [latinOnly] : [],
  define: {
    __TEST__: String(flag('test')),
    __LINK__: JSON.stringify(flag('link') ? value('link') : ''),
    __VERSION__: JSON.stringify(version),
  },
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
  // A small service worker lets the web version install and play offline.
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
    `const CACHE='rally-${id}';const FILES=${JSON.stringify(['./', ...files.filter((f) => !/vietnamese|extra|\.md$/.test(f))])};
self.addEventListener('install',(e)=>e.waitUntil(caches.open(CACHE).then((c)=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',(e)=>e.waitUntil(caches.keys().then((k)=>Promise.all(k.filter((n)=>n.startsWith('rally-')&&n!==CACHE).map((n)=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',(e)=>{if(e.request.method==='GET'&&new URL(e.request.url).origin===location.origin)e.respondWith(caches.match(e.request,{ignoreSearch:true}).then((r)=>r||fetch(e.request)));});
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
