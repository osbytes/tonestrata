import { type DriftMode, Scene } from '../scene.ts';
import type { Imported } from './types.ts';

/** Two digits per slider, so 50 is the middle. Separators vary between pages, so only digits count. */
function unpack(text: string | null): number[] | undefined {
  const digits = (text ?? '').replace(/\D/g, '');
  if (digits.length !== 20) return undefined;
  return Array.from({ length: 10 }, (_, band) => Number(digits.slice(band * 2, band * 2 + 2)) / 100);
}

const COLORS: readonly (readonly [RegExp, 'white' | 'brown' | 'pink'])[] = [
  [/white/i, 'white'],
  [/brown|red/i, 'brown'],
];

/**
 * A myNoise link holds slider positions, not sound, so the settings carry over onto our own noise: sliders,
 * animation, stereo width, timer and bell.
 */
export function importMyNoise(url: URL): Imported {
  const query = url.searchParams;
  const page =
    url.pathname
      .split('/')
      .pop()
      ?.replace(/\.php$/, '') ?? '';
  const color = COLORS.find(([name]) => name.test(page))?.[1] ?? 'pink';
  const bands = unpack(query.get('l'));
  const mode = driftMode(query.get('am'));
  const animated = query.get('astart') === '1' || mode !== undefined;
  const low = average(unpack(query.get('apl')));
  const high = average(unpack(query.get('aph')));
  const width = Number(query.get('w') ?? Number.NaN);
  const minutes = Number(query.get('tm') ?? 0);
  const bell = bellPattern(query.get('bl'));
  const title =
    query.get('title')?.slice(0, 80) ||
    page.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/NoiseGenerator$/i, '') ||
    'myNoise';
  return {
    scene: Scene.parse({
      title: `${title} sliders`.slice(0, 80),
      layers: [{ kind: 'noise', color, level: 0.7, ...(bands && { bands }) }],
      ...(animated && {
        drift: {
          mode: mode ?? 'soft',
          ...(low !== undefined && { low }),
          ...(high !== undefined && { high: Math.max(0.5, high * 2) }),
        },
      }),
      ...(Number.isFinite(width) && {
        master: { width: Math.min(2, Math.max(0, width > 2 ? width / 100 : width)) },
      }),
      session: { minutes: Number.isFinite(minutes) ? Math.min(1440, Math.max(0, minutes)) : 0, bell },
    }),
    notes: [
      'myNoise links hold slider positions but no audio, so the settings were applied to generated noise. It will not sound like the original recording.',
    ],
  };
}

function driftMode(value: string | null): DriftMode | undefined {
  const modes: Record<string, DriftMode> = {
    soft: 'soft',
    hard: 'hard',
    solo: 'solo',
    duo: 'duo',
    trio: 'trio',
    '1': 'soft',
    '2': 'hard',
    '3': 'solo',
    '4': 'duo',
    '5': 'trio',
  };
  return value ? modes[value.toLowerCase()] : undefined;
}

function bellPattern(value: string | null): string {
  const pattern = (value ?? '').trim().replace(/[?]/, '~').replace(/\s/, '+');
  return /^\d{1,3}(\.\d+)?([~+]\d{1,3}(\.\d+)?)?$/.test(pattern) ? pattern : '';
}

function average(values: number[] | undefined): number | undefined {
  return values && values.reduce((sum, value) => sum + value, 0) / values.length;
}
