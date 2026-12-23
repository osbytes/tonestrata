import { readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { changeInWords, changesBetween } from '@tonestrata/core/compose/changes';
import { linksFor, SNIPPETS, snippetFor } from '@tonestrata/core/exporters/index';
import { CATEGORIES, PRESETS } from '@tonestrata/core/presets';
import { layerLabel, Scene } from '@tonestrata/core/scene';
import { searchPresets } from '@tonestrata/core/search';
import { compactScene, encodeScene, MAX_PAYLOAD_CHARS } from '@tonestrata/core/share';
import * as z from 'zod';
import about from '../package.json' with { type: 'json' };
import { describe, notUnderstood } from './page.ts';
import {
  EXPORTS,
  LONGEST_EXPORT,
  LONGEST_LOCAL_EXPORT,
  readScene,
  requireUnderstood,
  type Studio,
} from './studio.ts';

const SceneReference = z
  .string()
  // Room for the address around the payload.
  .max(MAX_PAYLOAD_CHARS + 500)
  .describe('A Tonestrata link, a preset id such as "rain-on-tent", or the text after #s=');

/** The same actions as the studio and the command line, for AI agents. */
export function createMcpServer(studio: Studio, origin: string, options: { local: boolean }): McpServer {
  const server = new McpServer(
    { name: 'tonestrata', version: about.version },
    {
      instructions:
        'Makes soundscapes, noise and backing tracks as links that play in a browser. Start with compose_scene, or list_presets. Every result has a link to give to the user.',
    },
  );

  const show = (scene: Scene, notes: string[] = []) => {
    const links = linksFor(scene, origin);
    const lines = [
      `${scene.title}: ${describe(scene)}`,
      `Layers: ${scene.layers.map((layer) => `${layerLabel(layer)} ${Math.round(layer.level * 100)}%`).join(', ')}`,
      `Open: ${links.studio}`,
      links.chatTooLong
        ? 'Too big for a Discord or Telegram link: send the MP3 there instead'
        : `For Discord and Telegram: ${links.chat}`,
      ...(options.local ? [] : [`MP3: ${links.mp3}`]),
      ...notes,
    ];
    return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
  };

  server.registerTool(
    'compose_scene',
    {
      title: 'Compose a scene',
      description:
        'Makes a scene from a description, or changes an existing one. Understands sounds, moods, genres, keys, tempos, chord progressions and lengths.',
      inputSchema: {
        description: z
          .string()
          .min(1)
          .max(600)
          .describe('For example "rain on a tent with soft piano" or "add wind, less rain"'),
        scene: SceneReference.optional().describe('The scene to change. Leave out for a new one'),
        ...(studio.model && {
          model: z
            .boolean()
            .default(false)
            .describe(
              'Use the language model set up on this server, for descriptions the built-in rules miss',
            ),
        }),
      },
      annotations: { readOnlyHint: true, openWorldHint: studio.model !== undefined },
    },
    async ({ description, scene, model }) => {
      const current = scene ? readScene(scene) : undefined;
      const result = await studio.compose(description, {
        current,
        model: model === true,
      });
      requireUnderstood(result);
      const changes = current && result.mode === 'edit' ? changesBetween(current, result.scene) : [];
      return show(result.scene, [
        ...(changes.length > 0 ? [`Changed: ${changes.map(changeInWords).join('; ')}`] : []),
        ...result.notes,
        ...notUnderstood(result.ignored),
      ]);
    },
  );

  server.registerTool(
    'list_presets',
    {
      title: 'List presets',
      description:
        'Lists ready-made scenes with their ids. A search goes by meaning, forgives typos and puts the best first.',
      inputSchema: { search: z.string().max(100).optional(), category: z.enum(CATEGORIES).optional() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ search, category }) => {
      const found = (search ? searchPresets(search) : PRESETS).filter(
        (preset) => !category || preset.category === category,
      );
      const text = found
        .map(({ id, category: group, scene }) => `${id} (${group}): ${scene.title}. ${scene.description}`)
        .join('\n');
      return { content: [{ type: 'text', text: text || 'No preset matches.' }] };
    },
  );

  server.registerTool(
    'read_scene',
    {
      title: 'Read a scene',
      description:
        'Shows every setting of a scene as JSON, in the form write_scene takes. Settings at their default are left out.',
      inputSchema: { scene: SceneReference },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ scene }) => ({
      content: [{ type: 'text', text: JSON.stringify(compactScene(readScene(scene)), null, 2) }],
    }),
  );

  server.registerTool(
    'write_scene',
    {
      title: 'Write a scene',
      description:
        'Turns full scene settings into a link, for precise control. Pattern layers hold Strudel code; one cycle is one bar.',
      inputSchema: { scene: Scene },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ scene }) => show(readScene(encodeScene(scene))),
  );

  server.registerTool(
    'import_scene',
    {
      title: 'Import',
      description:
        'Makes a scene from a Tonestrata, strudel.cc or myNoise link, Strudel code, or scene JSON.',
      inputSchema: { text: z.string().min(1).max(100_000) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ text }) => {
      const { scene, notes } = await studio.importText(text);
      return show(scene, notes);
    },
  );

  server.registerTool(
    'embed_scene',
    {
      title: 'Embed a scene',
      description:
        'Gives the code that puts a playable scene on a page, in a forum post, a playlist or a stream.',
      inputSchema: { scene: SceneReference, type: z.enum(SNIPPETS).default('iframe') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ scene, type }) => ({
      content: [{ type: 'text', text: snippetFor(type, readScene(scene), origin) }],
    }),
  );

  const Export = {
    scene: SceneReference,
    format: z.enum(EXPORTS),
    seconds: z
      .number()
      .int()
      .min(1)
      .max(options.local ? LONGEST_LOCAL_EXPORT : LONGEST_EXPORT)
      .optional()
      .describe('Left out: once through the sections, or two minutes for a scene without any'),
    loop: z
      .boolean()
      .default(true)
      .describe('Repeat without a seam: the length moves to where the music comes round again'),
  };
  if (options.local) {
    server.registerTool(
      'import_file',
      {
        title: 'Import a file',
        description:
          'Makes a scene from a file on this computer: MIDI, JSON, Strudel code, or audio. Files exported by Tonestrata open as the exact scene; other recordings become noise with the same tone.',
        inputSchema: { path: z.string().min(1) },
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async ({ path }) => {
        const { scene, notes } = await studio.importFile(basename(path), await readFile(resolve(path)));
        return show(scene, notes);
      },
    );
    server.registerTool(
      'export_scene',
      {
        title: 'Export to a file',
        description:
          'Renders a scene to a file on this computer: MP3, WAV, stems, MIDI, DAWproject, Strudel code, JSON or a web page that plays offline (html). Never replaces an existing file.',
        inputSchema: {
          ...Export,
          path: z.string().optional().describe('Where to save. Defaults to the title, in the current folder'),
        },
        annotations: { destructiveHint: false, openWorldHint: false },
      },
      async ({ scene, format, seconds, loop, path }) => {
        const file = await studio.export(readScene(scene), format, { seconds, loop, origin });
        const target = resolve(path ?? file.name);
        await writeFile(target, file.bytes, { flag: 'wx' });
        return {
          content: [{ type: 'text', text: `Saved ${target} (${Math.round(file.bytes.length / 1024)} kB)` }],
        };
      },
    );
  } else {
    server.registerTool(
      'export_scene',
      {
        title: 'Export',
        description:
          'Gives a download address for a scene as MP3, WAV, stems, MIDI, DAWproject, Strudel code, JSON or a web page that plays offline (html).',
        inputSchema: Export,
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async ({ scene, format, seconds, loop }) => ({
        content: [
          {
            type: 'text',
            text: `${origin}/export/${format}/${encodeScene(readScene(scene))}${query(seconds, loop)}`,
          },
        ],
      }),
    );
  }
  return server;
}

function query(seconds: number | undefined, loop: boolean): string {
  const values = new URLSearchParams();
  if (seconds !== undefined) values.set('seconds', String(seconds));
  if (!loop) values.set('loop', 'false');
  return values.size > 0 ? `?${values}` : '';
}
