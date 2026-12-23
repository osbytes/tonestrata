import { findPreset, type Preset } from '@tonestrata/core/presets';
import { searchPresets } from '@tonestrata/core/search';
import type { Hono } from 'hono';
import type { Background } from '../background.ts';
import type { Log } from '../observe/log.ts';
import type { Meters } from '../observe/meters.ts';
import type { Studio } from '../studio.ts';

/** A chat app that people can ask for sounds. To support another one, write one of these and add it in `services.ts`. */
export interface Bot {
  readonly name: string;
  /** Adds the addresses that the chat app calls. */
  routes(app: Hono): void;
  /** Fetches messages until `stopping`, for a chat app that does not call this server. */
  poll?(stopping: AbortSignal): Promise<void>;
  /** Tells the chat app about the commands and this server, once. Answers with what to tell the person. */
  register(): Promise<string>;
}

/** What every bot works with. */
export interface BotTools {
  studio: Studio;
  background: Background;
  log: Log;
  meters: Meters;
  /** The https address people use. Without one, buttons and previews are left out. */
  origin: string;
}

/** People rarely type a preset's exact name. */
export function presetNamed(words: string): Preset | undefined {
  return findPreset(words) ?? searchPresets(words)[0];
}

/** How long a chat app may take to answer. */
export const CHAT_TIMEOUT_MS = 30_000;
