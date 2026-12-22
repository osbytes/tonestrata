import { Random } from './dsp/primitives.ts';
import type { Layer, Scene } from './scene.ts';

/**
 * A scene drawn as a cut through layered ground: one stratum per sound, as thick as the sound is loud, hatched
 * the way geologists mark rock types. The studio, the player and link previews all draw it from here.
 */
/** Each keeps the lighter or darker ink on it at 4.5:1 or more. */
const COLORS: Record<string, string> = {
  rain: '#577a90',
  ocean: '#1f6f78',
  wind: '#a9bdc0',
  leaves: '#6e8b4e',
  stream: '#3e94a0',
  underwater: '#1b4a63',
  thunder: '#3c4258',
  fire: '#c2522a',
  birds: '#d9a441',
  crickets: '#8a9a3b',
  cafe: '#9a6b4a',
  traffic: '#6c6f75',
  train: '#7a5c58',
  cabin: '#8c98a4',
  fan: '#a8b5b2',
  vinyl: '#2f2a2c',
  clock: '#b58b4c',
  heartbeat: '#a63d40',
  purr: '#c98b6b',
  bowls: '#b8863b',
  chimes: '#9cc4b2',
  owls: '#4a4138',
  frogs: '#5f7f35',
  gulls: '#c9d2d6',
  cicadas: '#b5a642',
  wolves: '#54606e',
  whales: '#2b5d7d',
  drips: '#86aeb8',
  'washing machine': '#8fa9c4',
  typing: '#565a5c',
  footsteps: '#a58a66',
  'church bells': '#a9762f',
  ship: '#6b4a2f',
  white: '#e4e1d8',
  pink: '#d7959b',
  brown: '#6b4b3a',
  blue: '#6d8fc7',
  violet: '#8a76b5',
  grey: '#9a9c98',
  green: '#7fa37a',
  warm: '#c77f4a',
  glass: '#a5c9cf',
  choir: '#b79ac0',
  organ: '#7d3f4c',
  strings: '#9e5a3c',
  sub: '#23303a',
  beat: '#4e5aa8',
};
const PATTERN_COLORS = ['#d06a4c', '#318f7e', '#e0b04a', '#5a6fb0', '#b15981'];
const KNOWN_PARTS: Record<string, string> = {
  Drums: '#d06a4c',
  Bass: '#5a6fb0',
  Chords: '#318f7e',
  Pad: '#b15981',
  Melody: '#e0b04a',
};

export function layerColor(layer: Layer): string {
  switch (layer.kind) {
    case 'noise':
      return COLORS[layer.color]!;
    case 'texture':
      return COLORS[layer.sound]!;
    case 'drone':
      return COLORS[layer.timbre]!;
    case 'beat':
      return COLORS.beat!;
    case 'pattern': {
      const known = KNOWN_PARTS[layer.name];
      if (known) return known;
      let hash = 0;
      for (const char of layer.name || layer.code) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
      return PATTERN_COLORS[hash % PATTERN_COLORS.length]!;
    }
  }
}

function luminance(hex: string): number {
  const channel = (start: number) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export const DARK_INK = '#101715';
export const LIGHT_INK = '#ffffff';

/** Contrast between two colours as WCAG counts it, from 1 to 21. */
export function contrast(one: string, other: string): number {
  const [a, b] = [luminance(one) + 0.05, luminance(other) + 0.05];
  return Math.max(a, b) / Math.min(a, b);
}

/** Whichever ink reads better on a colour. */
export function inkOn(color: string): string {
  return contrast(color, DARK_INK) >= contrast(color, LIGHT_INK) ? DARK_INK : LIGHT_INK;
}

/** Height of the boundary above a stratum at a point across the drawing, in pixels either way of its line. */
export function boundary(seed: number, x: number, amplitude: number, phase = 0): number {
  const a = (seed % 97) / 97;
  const b = (seed % 61) / 61;
  return (
    amplitude *
    (0.55 * Math.sin(x * (0.0052 + a * 0.003) + a * 40 + phase) +
      0.3 * Math.sin(x * (0.0131 + b * 0.005) + b * 30 - phase * 1.3) +
      0.15 * Math.sin(x * 0.037 + a * 70 + phase * 0.7))
  );
}

/** Hatching for one stratum as an SVG path, in a box from (0, 0) to (width, height). */
export function hatch(
  layer: Layer,
  width: number,
  height: number,
  seed: number,
): { path: string; line: number } {
  const random = new Random(seed);
  const parts: string[] = [];
  const scatter = (spacing: number, draw: (x: number, y: number) => string) => {
    for (let y = spacing * 0.6; y < height + spacing; y += spacing) {
      for (let x = random.between(0, spacing); x < width; x += spacing * random.between(0.7, 1.6)) {
        parts.push(draw(x, y + random.between(-0.35, 0.35) * spacing));
      }
    }
  };
  const n = (value: number) => Math.round(value * 10) / 10;
  const line = 1.4;
  switch (layer.kind) {
    case 'noise':
      scatter(11, (x, y) => `M${n(x)} ${n(y)}h.1`);
      return { path: parts.join(''), line: 2.2 };
    case 'drone':
      scatter(17, (x, y) => `M${n(x)} ${n(y)}h${n(random.between(60, 200))}`);
      return { path: parts.join(''), line };
    case 'beat':
      for (let x = 4; x < width; x += 9) parts.push(`M${x} 0v${n(height + 20)}`);
      return { path: parts.join(''), line: 1 };
    case 'pattern':
      scatter(20, (x, y) =>
        random.next() < 0.5
          ? `M${n(x)} ${n(y)}h${n(random.between(8, 34))}v5h-${n(random.between(8, 34))}`
          : '',
      );
      return { path: parts.join(''), line };
    case 'texture':
      break;
  }
  switch (layer.sound) {
    case 'rain':
    case 'thunder':
      scatter(15, (x, y) => `M${n(x)} ${n(y)}l-3 9`);
      break;
    case 'ocean':
    case 'stream':
    case 'underwater':
    case 'whales':
    case 'washing machine':
    case 'ship':
      scatter(18, (x, y) => `M${n(x)} ${n(y)}q6-6 12 0t12 0`);
      break;
    case 'wind':
    case 'fan':
    case 'cabin':
      scatter(16, (x, y) => `M${n(x)} ${n(y)}q${n(random.between(14, 40))}-5 ${n(random.between(40, 90))} 0`);
      break;
    case 'leaves':
    case 'birds':
    case 'crickets':
    case 'cicadas':
    case 'gulls':
    case 'owls':
    case 'wolves':
      scatter(17, (x, y) => `M${n(x)} ${n(y)}l5-5l5 5`);
      break;
    case 'fire':
    case 'vinyl':
      scatter(14, (x, y) => `M${n(x)} ${n(y)}l3-5l3 5z`);
      break;
    case 'cafe':
    case 'traffic':
    case 'train':
    case 'typing':
      scatter(22, (x, y) => `M${n(x)} ${n(y)}h16M${n(x + 8)} ${n(y)}v9`);
      break;
    default:
      scatter(20, (x, y) => `M${n(x)} ${n(y)}a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0`);
  }
  return { path: parts.join(''), line };
}

/** Share of the height each layer takes. Even a silent layer keeps a sliver. */
export function thickness(layers: readonly Layer[]): number[] {
  const weights = layers.map((layer) => (layer.mute ? 0.12 : 0.16 + layer.level));
  const total = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  return weights.map((weight) => weight / total);
}

/** The tonestrata as SVG elements, without the outer svg tag. */
export function strataSvg(scene: Scene, width: number, height: number): string {
  const shares = thickness(scene.layers);
  let top = 0;
  return scene.layers
    .map((layer, index) => {
      const color = layerColor(layer);
      const start = top;
      top += shares[index]! * height;
      const seed = (scene.seed + index * 7919) >>> 0;
      const edge: string[] = [];
      for (let x = 0; x <= width; x += 12) {
        const y = index === 0 ? 0 : start + boundary(seed, x, Math.min(14, height * 0.03));
        edge.push(`${x} ${Math.round(y * 10) / 10}`);
      }
      const { path, line } = hatch(layer, width, shares[index]! * height + 20, seed);
      const outline = `M${edge.join('L')}L${width} ${height}L0 ${height}Z`;
      const opacity = layer.mute ? 0.35 : 1;
      return `<clipPath id="c${index}"><path d="${outline}"/></clipPath><g clip-path="url(#c${index})" opacity="${opacity}"><path d="${outline}" fill="${color}"/><path transform="translate(0 ${Math.round(start)})" d="${path}" fill="none" stroke="${inkOn(color)}" stroke-width="${line}" stroke-linecap="round" stroke-opacity=".22"/></g>`;
    })
    .join('');
}
