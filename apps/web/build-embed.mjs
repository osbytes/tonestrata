/** Builds the embeddable player: one script with the audio engine, worker and pattern language inside it. */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { inlineForEsbuild } from './inline-plugin.mjs';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

await mkdir(here('public/embed'), { recursive: true });
const result = await build({
  entryPoints: [here('src/embed/tonestrata-player.ts')],
  outfile: here('public/embed/tonestrata-player.js'),
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  legalComments: 'none',
  metafile: true,
  plugins: [inlineForEsbuild],
});
// A separate file, so the server's content policy can forbid inline scripts.
await writeFile(
  here('public/embed/page.js'),
  `import '/embed/tonestrata-player.js';
const show = () => {
  const hash = new URLSearchParams(location.hash.slice(1));
  const player = document.querySelector('tonestrata-player') ?? document.createElement('tonestrata-player');
  player.setAttribute('home', '/');
  for (const [name, key] of [['scene', 's'], ['preset', 'p']]) {
    if (hash.get(key)) player.setAttribute(name, hash.get(key));
    else player.removeAttribute(name);
  }
  if (new URLSearchParams(location.search).get('autoplay') === '1') player.setAttribute('autoplay', '');
  if (!player.isConnected) document.body.append(player);
};
addEventListener('hashchange', show);
show();
`,
);
await writeFile(
  here('public/embed/index.html'),
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Tonestrata player</title>
<style>html{color-scheme:light dark}body{margin:0;height:100dvh}tonestrata-player{height:100%}</style>
</head>
<body>
<script type="module" src="/embed/page.js"></script>
</body>
</html>
`,
);
const [output] = Object.values(result.metafile.outputs);
console.log(`tonestrata-player.js ${Math.round(output.bytes / 1024)} kB`);
