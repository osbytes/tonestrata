/** Bundles the server, command line and render thread. Only the native image renderer stays outside. */
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

// Chunk names change with every build, so old ones would pile up.
await rm(here('dist'), { recursive: true, force: true });

await build({
  entryPoints: ['main', 'cli', 'render.worker'].map((name) => here(`src/${name}.ts`)),
  outdir: here('dist'),
  bundle: true,
  splitting: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  external: ['@resvg/resvg-js'],
  // Some dependencies are CommonJS and call require. The name must be one that no dependency declares.
  banner: {
    js: "import { createRequire as createTonestrataRequire } from 'node:module'; const require = createTonestrataRequire(import.meta.url);",
  },
});
