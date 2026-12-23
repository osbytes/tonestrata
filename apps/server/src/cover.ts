import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { strataSvg } from '@tonestrata/core/cover';
import { escapeHtml } from '@tonestrata/core/exporters/embeds';
import type { Scene } from '@tonestrata/core/scene';
import { cut } from './text.ts';

const COVER = { width: 1200, height: 630 };

const font = (weight: number) =>
  fileURLToPath(new URL(`../assets/SchibstedGrotesk-${weight}.ttf`, import.meta.url));

/** The picture that chat apps show for a scene, as PNG. */
export function drawCover(scene: Scene): Uint8Array {
  const image = new Resvg(coverSvg(scene), {
    font: {
      fontFiles: [font(500), font(700)],
      loadSystemFonts: true,
      defaultFontFamily: 'Schibsted Grotesk',
    },
  });
  return image.render().asPng();
}

export function coverSvg(scene: Scene): string {
  const { width, height } = COVER;
  const band = 190;
  const lines = wrapTitle(scene.title);
  const size = lines.length > 1 ? 60 : 84;
  const text = lines
    .map(
      (line, index) =>
        `<text x="56" y="${lines.length > 1 ? 82 + index * 68 : 122}" font-size="${size}" font-weight="700">${escapeHtml(line)}</text>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="Schibsted Grotesk" fill="#16211e"><rect width="${width}" height="${height}" fill="#e9ede8"/>${text}<g transform="translate(0 ${band})">${strataSvg(scene, width, height - band)}</g></svg>`;
}

const LINE_CHARS = 32;

function wrapTitle(title: string): string[] {
  if (title.length <= 24) return [title];
  const lines = [''];
  for (const word of title.split(/\s+/)) {
    const line = lines.at(-1)!;
    if (line && line.length + word.length + 1 > LINE_CHARS) lines.push(word);
    else lines[lines.length - 1] = line ? `${line} ${word}` : word;
  }
  if (lines.length <= 2) return lines.map((line) => cut(line, LINE_CHARS + 4));
  return [lines[0]!, cut(`${lines[1]} ${lines[2]}`, LINE_CHARS)];
}
