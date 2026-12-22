import { createPublicKey, verify } from 'node:crypto';
import { linksFor } from '@tonestrata/core/exporters/embeds';
import { fileName } from '@tonestrata/core/exporters/names';
import { findPreset, PRESETS, searchPresets } from '@tonestrata/core/presets';
import type { Scene } from '@tonestrata/core/scene';
import * as z from 'zod';
import { describe, notUnderstood } from './page.ts';
import { problemFor } from './pool.ts';
import { cut, type Studio } from './studio.ts';

const API = 'https://discord.com/api/v10';
/** The fixed header that turns a raw 32-byte Ed25519 key into the DER form Node reads. */
const ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

const PING = 1;
const COMMAND = 2;
const AUTOCOMPLETE = 4;
const REPLY = 4;
const REPLY_LATER = 5;
const CHOICES = 8;
const LAUNCH_ACTIVITY = 12;
/** The kind of command that opens an Activity from the app launcher. */
const ENTRY_POINT = 4;
const EPHEMERAL = 64;

const Option = z.object({
  name: z.string(),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
});
const Interaction = z.object({
  type: z.number(),
  token: z.string(),
  data: z
    .object({
      name: z.string(),
      options: z.array(Option.extend({ options: z.array(Option).optional() })).default([]),
    })
    .optional(),
});
type Interaction = z.infer<typeof Interaction>;

export const DISCORD_COMMANDS = [
  {
    name: 'tonestrata',
    description: 'Play soundscapes and backing tracks',
    // Works in servers, direct messages and group chats, installed to a server or to one person.
    integration_types: [0, 1],
    contexts: [0, 1, 2],
    options: [
      {
        type: 1,
        name: 'compose',
        description: 'Make a sound from a description',
        options: [
          {
            type: 3,
            name: 'description',
            description: 'Rain on a tent with soft piano',
            required: true,
            max_length: 300,
          },
        ],
      },
      {
        type: 1,
        name: 'scene',
        description: 'Play a ready-made scene',
        options: [
          {
            type: 3,
            name: 'name',
            description: 'Start typing to search',
            required: true,
            autocomplete: true,
          },
        ],
      },
      { type: 1, name: 'open', description: 'Open the studio inside Discord' },
    ],
  },
];

export function isFromDiscord(
  publicKey: string,
  headers: { signature?: string; timestamp?: string },
  body: string,
): boolean {
  const { signature, timestamp } = headers;
  if (!signature || !timestamp || !/^[0-9a-f]{128}$/i.test(signature)) return false;
  try {
    const key = createPublicKey({
      key: Buffer.concat([ED25519_PREFIX, Buffer.from(publicKey, 'hex')]),
      format: 'der',
      type: 'spki',
    });
    return verify(null, Buffer.from(timestamp + body), key, Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}

/** Answers at once, as Discord allows three seconds, and sends the sound when it is ready. */
export function answerDiscord(
  studio: Studio,
  origin: string,
  body: string,
): { reply: object; later?: Promise<void> } {
  const interaction = Interaction.parse(JSON.parse(body));
  if (interaction.type === PING) return { reply: { type: PING } };
  const [command] = interaction.data?.options ?? [];
  const value = String(command?.options?.[0]?.value ?? '');

  if (interaction.type === AUTOCOMPLETE) {
    const found = value.trim() ? searchPresets(value) : PRESETS;
    return {
      reply: {
        type: CHOICES,
        data: {
          choices: found.slice(0, 25).map(({ id, scene }) => ({ name: cut(scene.title, 100), value: id })),
        },
      },
    };
  }
  if (interaction.type !== COMMAND)
    return { reply: say('This version of Tonestrata does not know that action.') };

  switch (command?.name) {
    case 'open':
      return { reply: { type: LAUNCH_ACTIVITY } };
    case 'scene': {
      const preset = findPreset(value) ?? searchPresets(value)[0];
      if (!preset)
        return { reply: say(`No scene matches “${cut(value, 80)}”. Try \`/tonestrata compose\` instead.`) };
      return {
        reply: { type: REPLY_LATER },
        later: sendLater(studio, origin, interaction, async () => ({ scene: preset.scene, notes: [] })),
      };
    }
    case 'compose':
      return {
        reply: { type: REPLY_LATER },
        later: sendLater(studio, origin, interaction, () => studio.compose(value, { model: true })),
      };
    default:
      return { reply: say('Try `/tonestrata compose`, `/tonestrata scene` or `/tonestrata open`.') };
  }
}

const say = (content: string) => ({
  type: REPLY,
  data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } },
});

async function sendLater(
  studio: Studio,
  origin: string,
  { token }: Interaction,
  make: () => Promise<{ scene: Scene; notes: string[]; ignored?: string[] }>,
): Promise<void> {
  const url = `${API}/webhooks/${studio.config.discord!.appId}/${encodeURIComponent(token)}/messages/@original`;
  const form = new FormData();
  try {
    const { scene, notes, ignored = [] } = await make();
    if (scene.layers.length === 0) throw new Error('empty scene');
    const mp3 = await studio.mp3(scene);
    const name = `${fileName(scene.title)}.mp3`;
    const { chat, chatTooLong } = linksFor(scene, origin);
    // Link buttons hold 512 characters. A longer link goes in the text, where 2000 fit.
    const button = chat.length <= 512;
    const lines = [
      `**${cut(scene.title, 80)}**`,
      cut(describe(scene), 200),
      ...notes,
      ...notUnderstood(ignored),
    ];
    if (!button && !chatTooLong && chat.length < 1500) lines.push(`[Open in Tonestrata](<${chat}>)`);
    form.set(
      'payload_json',
      JSON.stringify({
        content: lines.join('\n').slice(0, 2000),
        attachments: [{ id: 0, filename: name }],
        allowed_mentions: { parse: [] },
        components: button
          ? [{ type: 1, components: [{ type: 2, style: 5, label: 'Open in Tonestrata', url: chat }] }]
          : [],
      }),
    );
    form.set('files[0]', new Blob([Uint8Array.from(mp3)], { type: 'audio/mpeg' }), name);
  } catch (error) {
    console.error('discord reply failed:', error);
    form.set(
      'payload_json',
      JSON.stringify({
        content:
          problemFor(error) ??
          'That did not work. Try describing it another way, like “rain with soft piano”.',
        allowed_mentions: { parse: [] },
      }),
    );
  }
  const response = await fetch(url, { method: 'PATCH', body: form });
  if (!response.ok)
    console.error(`discord refused the reply: ${response.status} ${(await response.text()).slice(0, 300)}`);
}

export async function registerDiscordCommands(appId: string, botToken: string): Promise<void> {
  const send = async (init: RequestInit) => {
    const response = await fetch(`${API}/applications/${appId}/commands`, {
      ...init,
      headers: { authorization: `Bot ${botToken}`, 'content-type': 'application/json' },
    });
    if (!response.ok)
      throw new Error(
        `Discord refused the commands: ${response.status} ${(await response.text()).slice(0, 500)}`,
      );
    return response.json();
  };
  // Turning on Activities adds a launch command. Replacing the list without it would remove it.
  const present = z
    .array(z.looseObject({ type: z.number().optional() }))
    .parse(await send({ method: 'GET' }));
  const launch = present.filter(({ type }) => type === ENTRY_POINT);
  await send({ method: 'PUT', body: JSON.stringify([...DISCORD_COMMANDS, ...launch]) });
}
