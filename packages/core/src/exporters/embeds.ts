import type { Scene } from '../scene.ts';
import { encodeScene, hashFor } from '../share.ts';

/** Discord, Telegram and most mail clients cut links off around here. */
export const MAX_CHAT_LINK = 2048;

export interface Links {
  /** Opens the studio. The scene is in the hash, which browsers never send to a server. */
  studio: string;
  /** For chat apps: the scene is in the path, so the server can build the preview card. */
  chat: string;
  chatTooLong: boolean;
  player: string;
  mp3: string;
  video: string;
  cover: string;
}

export function linksFor(scene: Scene, origin: string): Links {
  const payload = encodeScene(scene);
  const chat = `${origin}/s/${payload}`;
  return {
    studio: `${origin}/${hashFor(scene)}`,
    chat,
    chatTooLong: chat.length > MAX_CHAT_LINK,
    player: `${origin}/embed/${hashFor(scene)}`,
    mp3: `${origin}/audio/${payload}.mp3`,
    video: `${origin}/video/${payload}.mp4`,
    cover: `${origin}/cover/${payload}.png`,
  };
}

export const SNIPPETS = ['iframe', 'component', 'markdown', 'bbcode', 'audio', 'm3u', 'obs'] as const;
export type SnippetName = (typeof SNIPPETS)[number];

export const SNIPPET_INFO: Record<SnippetName, { label: string; hint: string }> = {
  iframe: { label: 'iframe', hint: 'Any website, Notion, WordPress, Ghost, itch.io' },
  component: { label: 'Web component', hint: 'Your own site. Matches its colours and needs no iframe' },
  markdown: { label: 'Markdown', hint: 'GitHub, GitLab, forums: a cover image that links to the player' },
  bbcode: { label: 'BBCode', hint: 'Older forums' },
  audio: { label: 'Audio tag', hint: 'A plain two-minute MP3, no scripts' },
  m3u: { label: 'M3U playlist', hint: 'VLC, foobar2000, smart speakers' },
  obs: { label: 'OBS browser source', hint: 'Paste as the URL of a browser source. It starts on its own' },
};

export function snippetFor(name: SnippetName, scene: Scene, origin: string): string {
  const links = linksFor(scene, origin);
  const title = escapeHtml(scene.title);
  const label = scene.title.replace(/[[\]]/g, '');
  switch (name) {
    case 'iframe':
      return `<iframe src="${links.player}" title="${title}" width="100%" height="152" style="border:0;border-radius:12px" allow="autoplay" loading="lazy"></iframe>`;
    case 'component':
      return `<script type="module" src="${origin}/embed/tonestrata-player.js"></script>\n<tonestrata-player scene="${encodeScene(scene)}"></tonestrata-player>`;
    case 'markdown':
      return `[![${label}](${links.cover})](${links.chat})`;
    case 'bbcode':
      return `[url=${links.chat}][img]${links.cover}[/img][/url]`;
    case 'audio':
      return `<audio controls loop preload="none" src="${links.mp3}?loop=1" title="${title}"></audio>`;
    case 'm3u':
      return `#EXTM3U\n#EXTINF:120,${scene.title.replace(/\s+/g, ' ')}\n${links.mp3}\n`;
    case 'obs':
      return `${origin}/embed/?autoplay=1${hashFor(scene)}`;
  }
}

/**
 * One HTML file that plays the scene with no network. `player` is the built embed script. `home` makes the player
 * link to the same scene in the studio at `origin`. The plain link inside shows only where the script cannot run.
 */
export function standaloneHtml(scene: Scene, player: string, origin: string): string {
  // `</script>` inside the bundle would end the tag early.
  const script = player.replace(/<\/script/gi, '<\\/script');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(scene.title)}</title>
<style>html{color-scheme:light dark}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;box-sizing:border-box}tonestrata-player{width:min(100%,560px)}</style>
</head>
<body>
<tonestrata-player scene="${encodeScene(scene)}" home="${escapeHtml(origin)}/"><a href="${escapeHtml(linksFor(scene, origin).studio)}">Open in Tonestrata</a></tonestrata-player>
<script type="module">${script}</script>
</body>
</html>
`;
}

export function escapeHtml(text: string): string {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };
  return text.replace(/[&<>"']/g, (char) => entities[char]!);
}
