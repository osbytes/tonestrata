import { layerColor } from '@tonestrata/core/cover';
import { escapeHtml, linksFor, MAX_CHAT_LINK } from '@tonestrata/core/exporters/embeds';
import { findPreset } from '@tonestrata/core/presets';
import { layerLabel, type Scene } from '@tonestrata/core/scene';
import { hashFor } from '@tonestrata/core/share';
import { cut } from './studio.ts';

const MAX_COMPONENT_BYTES = 3000;

export function describe(scene: Scene): string {
  const sounds = scene.layers.map(layerLabel).join(', ');
  return scene.description || (sounds ? `Layers: ${sounds}` : 'An empty scene');
}

/** Bots and tools say which words did nothing, as the studio does. */
export function notUnderstood(words: readonly string[]): string[] {
  return words.length > 0 ? [`Not understood: ${cut(words.join(', '), 200)}`] : [];
}

/** Head tags for the studio itself, which is also where links with the scene after a # land. */
export function homeTags(origin: string): string {
  const description = 'Describe a sound, layer it, and share it as a link. Rain, noise, drones and music.';
  const cover = linksFor(findPreset('lofi-long-night')!.scene, origin).cover;
  return [
    ['og:site_name', 'Tonestrata'],
    ['og:type', 'website'],
    ['og:title', 'Tonestrata: soundscapes and backing tracks'],
    ['og:description', description],
    ['og:url', `${origin}/`],
    ['og:image', cover],
    ['og:image:width', '1200'],
    ['og:image:height', '630'],
    ['og:image:alt', 'Coloured tonestrata, one for each sound in a scene'],
    ['twitter:card', 'summary_large_image'],
  ]
    .map(
      ([name, content]) =>
        `<meta ${name!.startsWith('og:') ? 'property' : 'name'}="${name}" content="${escapeHtml(content!)}">`,
    )
    .join('\n    ');
}

/** Head tags that make a link playable or at least pictured in chat apps, social sites and blog editors. */
export function previewTags(scene: Scene, origin: string, options: { path: string; video: boolean }): string {
  const links = linksFor(scene, origin);
  const url = `${origin}${options.path}`;
  const title = cut(scene.title, 70);
  const description = cut(describe(scene), 300);
  // Chat apps only embed players and video over https.
  const secure = origin.startsWith('https://');
  const meta: [string, string][] = [
    ['og:site_name', 'Tonestrata'],
    ['og:type', options.video ? 'video.other' : 'website'],
    ['og:title', title],
    ['og:description', description],
    ['og:url', url],
    ['og:image', links.cover],
    ['og:image:type', 'image/png'],
    ['og:image:width', '1200'],
    ['og:image:height', '630'],
    ['og:image:alt', `Coloured tonestrata, one for each sound in ${title}`],
    ...(options.video
      ? ([
          ['og:video', links.video],
          ...(secure ? [['og:video:secure_url', links.video] as [string, string]] : []),
          ['og:video:type', 'video/mp4'],
          ['og:video:width', '1200'],
          ['og:video:height', '630'],
        ] as [string, string][])
      : []),
    ['og:audio', links.mp3],
    ['og:audio:type', 'audio/mpeg'],
    ['theme-color', scene.layers[0] ? layerColor(scene.layers[0]) : '#c8522d'],
    ['twitter:card', secure ? 'player' : 'summary_large_image'],
    ['twitter:title', title],
    ['twitter:description', description],
    ['twitter:image', links.cover],
    ...(secure
      ? ([
          ['twitter:player', links.player],
          ['twitter:player:width', '560'],
          ['twitter:player:height', '152'],
        ] as [string, string][])
      : []),
  ];
  const tags = meta.map(
    ([name, content]) =>
      `<meta ${name.startsWith('og:') ? 'property' : 'name'}="${name}" content="${escapeHtml(content)}">`,
  );
  tags.push(
    `<link rel="alternate" type="application/json+oembed" href="${origin}/oembed?format=json&amp;url=${encodeURIComponent(url)}" title="${escapeHtml(title)}">`,
  );
  const card = discordCard(scene, origin, { url, video: options.video });
  if (card) tags.push(`<script id="discord:component-embed" type="application/json">${card}</script>`);
  return tags.join('\n    ');
}

/** Discord's own card: the video with its controls and a button to the studio. Left out when it would be too big. */
function discordCard(
  scene: Scene,
  origin: string,
  { url, video }: { url: string; video: boolean },
): string | undefined {
  const links = linksFor(scene, origin);
  const media = video ? links.video : links.cover;
  if (media.length > MAX_CHAT_LINK || url.length > 512) return undefined;
  const plain = (text: string) => text.replace(/([\\*_~`|>#[\]()<-])/g, '\\$1');
  const card = JSON.stringify({
    component: {
      type: 17,
      accent_color: Number.parseInt((scene.layers[0] ? layerColor(scene.layers[0]) : '#c8522d').slice(1), 16),
      components: [
        { type: 10, content: `**${plain(cut(scene.title, 80))}**\n${plain(cut(describe(scene), 200))}` },
        { type: 12, items: [{ media: { url: media } }] },
        { type: 1, components: [{ type: 2, style: 5, url, label: 'Open in Tonestrata' }] },
      ],
    },
  }).replace(/</g, '\\u003c');
  return Buffer.byteLength(card) <= MAX_COMPONENT_BYTES ? card : undefined;
}

export function oembed(scene: Scene, origin: string, limits: { width?: number; height?: number }) {
  const width = Math.min(560, limits.width ?? 560);
  const height = Math.min(152, limits.height ?? 152);
  const links = linksFor(scene, origin);
  const fits = (limits.width ?? 1200) >= 1200 && (limits.height ?? 630) >= 630;
  return {
    version: '1.0',
    type: 'rich',
    provider_name: 'Tonestrata',
    provider_url: origin,
    title: scene.title,
    // The standard wants no picture rather than one over the limits.
    ...(fits && { thumbnail_url: links.cover, thumbnail_width: 1200, thumbnail_height: 630 }),
    width,
    height,
    html: `<iframe src="${origin}/embed/${hashFor(scene)}" title="${escapeHtml(scene.title)}" width="${width}" height="${height}" style="border:0;border-radius:12px" allow="autoplay"></iframe>`,
  };
}
