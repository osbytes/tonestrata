/** Measures every source at level 1 and writes the gain that brings each to the same loudness. */
import { writeFileSync } from 'node:fs';
import { loudness } from '../packages/core/src/analysis.ts';
import { MASTER_MAKEUP, trimKey } from '../packages/core/src/dsp/engine.ts';
import { TRIMS } from '../packages/core/src/dsp/trims.generated.ts';
import { renderScene } from '../packages/core/src/render.ts';
import { BEAT_MODES, Layer, NOISE_COLORS, Scene, TEXTURES, TIMBRES } from '../packages/core/src/scene.ts';
import { variantsOf } from '../packages/core/src/variants.ts';

const TARGET_LUFS = -22;
/** Sparse sounds would be boosted until each event is startling, so their gain stops here. */
const MAX_GAIN = 6;
const SPARSE: Record<string, number> = {
  thunder: 4,
  clock: 6,
  chimes: 4,
  birds: 3,
  crickets: 4,
  bowls: 2,
  heartbeat: 3,
  vinyl: 6,
  owls: 2.5,
  frogs: 4,
  // One thin note each, so it takes more to stand beside the rest.
  'frogs:peepers': 6,
  gulls: 2.5,
  wolves: 2.5,
  whales: 2.5,
  drips: 3,
  'drips:gutter': 7,
  typing: 4,
  footsteps: 3,
  'church bells': 2.5,
};

const layers = [
  ...NOISE_COLORS.map((color) => Layer.parse({ kind: 'noise', color, level: 1, send: 0 })),
  ...TEXTURES.flatMap((sound) =>
    variantsOf(sound).map(({ id }) =>
      Layer.parse({ kind: 'texture', sound, variant: id, level: 1, send: 0 }),
    ),
  ),
  ...TIMBRES.map((timbre) => Layer.parse({ kind: 'drone', timbre, level: 1, send: 0 })),
  ...BEAT_MODES.map((mode) => Layer.parse({ kind: 'beat', mode, level: 1, send: 0 })),
  Layer.parse({
    kind: 'pattern',
    level: 1,
    send: 0,
    code: 'chord("<Am7 Dm9 G13 C^7>").voicing().s("gm_epiano1").gain(.5)',
  }),
];

const trims: Record<string, number> = {};
for (const layer of layers) {
  const key = trimKey(layer);
  // Keep well under the limiter while measuring.
  const scene = Scene.parse({ layers: [layer], master: { level: 0.5 } });
  const { left, right, sampleRate } = await renderScene(scene, { seconds: 24, ignoreSession: true });
  const measured =
    loudness(left, right, sampleRate) -
    20 * Math.log10(0.25 * MASTER_MAKEUP) -
    20 * Math.log10(TRIMS[key] ?? 1);
  const cap =
    layer.kind === 'texture'
      ? (SPARSE[trimKey(layer).slice('texture:'.length)] ?? SPARSE[layer.sound] ?? MAX_GAIN)
      : MAX_GAIN;
  trims[key] = Math.round(Math.min(cap, 10 ** ((TARGET_LUFS - measured) / 20)) * 1000) / 1000;
  console.log(key.padEnd(34), measured.toFixed(1).padStart(7), 'LUFS → gain', trims[key]);
}
writeFileSync(
  new URL('../packages/core/src/dsp/trims.generated.ts', import.meta.url),
  `/** Written by \`pnpm calibrate\`. Gain that brings each source to the same loudness at level 1. */\nexport const TRIMS: Record<string, number> = ${JSON.stringify(trims, null, 2)};\n`,
);
