import path from 'node:path';
import { build } from 'esbuild';

const PREFIX = 'inline:';

/** Bundles a module to one string. Worklets and workers then need no separate file, so one script can be embedded anywhere. */
export async function bundleToString(file) {
  const result = await build({
    entryPoints: [file],
    bundle: true,
    write: false,
    minify: true,
    metafile: true,
    format: 'iife',
    target: 'es2022',
    legalComments: 'none',
    // Strudel announces itself on load; a library should not.
    drop: ['console'],
  });
  return { code: result.outputFiles[0].text, inputs: Object.keys(result.metafile.inputs) };
}

/** `import code from 'inline:./worker.ts'` for esbuild. */
export const inlineForEsbuild = {
  name: 'inline',
  setup(builder) {
    builder.onResolve({ filter: /^inline:/ }, (args) => ({
      path: path.resolve(args.resolveDir, args.path.slice(PREFIX.length)),
      namespace: 'inline',
    }));
    builder.onLoad({ filter: /.*/, namespace: 'inline' }, async (args) => ({
      contents: (await bundleToString(args.path)).code,
      loader: 'text',
    }));
  },
};

/** The same for Vite. */
export function inlineForVite() {
  return {
    name: 'inline',
    enforce: 'pre',
    resolveId(id, importer) {
      if (!id.startsWith(PREFIX) || !importer) return undefined;
      return `\0${PREFIX}${path.resolve(path.dirname(importer.split('?')[0]), id.slice(PREFIX.length))}`;
    },
    async load(id) {
      if (!id.startsWith(`\0${PREFIX}`)) return undefined;
      const { code, inputs } = await bundleToString(id.slice(PREFIX.length + 1));
      for (const input of inputs) if (!input.includes('node_modules')) this.addWatchFile(path.resolve(input));
      return `export default ${JSON.stringify(code)};`;
    },
  };
}
