import type { MadePicture } from '@tonestrata/core/imagine';
import type { ModelComposition } from '@tonestrata/core/llm';
import type { Credentials, ModelInfo, ModelKind, ModelSettings, ProviderId } from '@tonestrata/core/models';
import { listModels, PROVIDER_IDS, PROVIDERS } from '@tonestrata/core/models';
import { PICTURE_PROVIDERS, usualPictureModel } from '@tonestrata/core/picture-models';
import type { PictureKind, Scene } from '@tonestrata/core/scene';
import { VOICE_MODELS, VOICE_PROVIDERS, type VoiceSettings } from '@tonestrata/core/voice-models';
import { useSyncExternalStore } from 'react';
import * as z from 'zod';
import { load, save } from './storage.ts';

const SETTINGS_KEY = 'tonestrata.ai';
const KEYS_KEY = 'tonestrata.keys';

/** Who writes the scene. `off` is the built-in composer: offline, instant, always the same answer. */
const Choice = z.object({
  mode: z.enum(['off', 'model', 'server']),
  provider: z.enum(PROVIDER_IDS),
  model: z.string(),
  /** Whether keys outlive this tab. */
  remember: z.boolean(),
  /** The model for talking live. */
  voice: z.object({ provider: z.enum(VOICE_PROVIDERS), model: z.string() }).nullish(),
  /** The models for making pictures. */
  image: z.object({ provider: z.enum(PROVIDER_IDS), model: z.string() }).nullish(),
  video: z.object({ provider: z.enum(PROVIDER_IDS), model: z.string() }).nullish(),
});
/** What the person entered for each provider. */
const Accounts = z.partialRecord(
  z.enum(PROVIDER_IDS),
  z.object({ apiKey: z.string().default(''), baseUrl: z.string().default('') }),
);
type Accounts = z.infer<typeof Accounts>;
export type AiSettings = z.infer<typeof Choice> & { accounts: Accounts };

const FRESH: AiSettings = { mode: 'off', provider: 'ollama', model: '', remember: true, accounts: {} };

/** Settings from when there were only two kinds of model. */
const Earlier = z.object({
  mode: z.enum(['off', 'compatible', 'anthropic', 'server']),
  baseUrl: z.string().default(''),
  localModel: z.string().default(''),
  localKey: z.string().default(''),
  claudeModel: z.string().default(''),
  claudeKey: z.string().default(''),
});

function read(): AiSettings {
  const choice = load(SETTINGS_KEY, Choice.nullable(), null);
  if (choice) {
    const kept = load(KEYS_KEY, Accounts, {}, choice.remember ? localStorage : sessionStorage);
    return { ...choice, accounts: kept };
  }
  const earlier = load(SETTINGS_KEY, Earlier.nullable(), null);
  if (!earlier) return FRESH;
  const local: ProviderId = /:11434\b/.test(earlier.baseUrl)
    ? 'ollama'
    : /:1234\b/.test(earlier.baseUrl)
      ? 'lmstudio'
      : 'compatible';
  const claude = earlier.mode === 'anthropic';
  return {
    mode: earlier.mode === 'off' || earlier.mode === 'server' ? earlier.mode : 'model',
    provider: claude ? 'anthropic' : local,
    model: claude ? earlier.claudeModel : earlier.localModel,
    remember: true,
    accounts: {
      [local]: { apiKey: earlier.localKey, baseUrl: earlier.baseUrl },
      ...(earlier.claudeKey && { anthropic: { apiKey: earlier.claudeKey, baseUrl: '' } }),
    },
  };
}

let settings = read();
const listeners = new Set<() => void>();

export const getAi = () => settings;
export function useAi(): AiSettings {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, getAi);
}

export function editAi(change: Partial<AiSettings>): void {
  settings = { ...settings, ...change };
  const { accounts, ...choice } = settings;
  save(SETTINGS_KEY, choice);
  const [keep, drop] = settings.remember ? [localStorage, sessionStorage] : [sessionStorage, localStorage];
  save(KEYS_KEY, accounts, keep);
  drop.removeItem(KEYS_KEY);
  for (const listener of listeners) listener();
}

export function credentialsOf(provider: ProviderId, { accounts }: AiSettings = settings): Credentials {
  return { provider, apiKey: '', baseUrl: '', ...accounts[provider] };
}

/** Whether there is anything to ask this provider with. */
export function isConnected(provider: ProviderId, from: AiSettings = settings): boolean {
  const { local, baseUrl } = PROVIDERS[provider];
  const account = from.accounts[provider];
  return local ? Boolean(baseUrl || account?.baseUrl) : Boolean(account?.apiKey);
}

/** Why the chosen composer cannot be used yet. */
function unready(): string | undefined {
  if (settings.mode !== 'model') return undefined;
  if (!settings.model) return 'Choose a model first.';
  if (!isConnected(settings.provider)) return `Add your ${PROVIDERS[settings.provider].title} key first.`;
  return undefined;
}

/** Who to talk to live: the chosen model, or a good one from a provider that has a key already. */
export function voiceSettings(from: AiSettings = settings): VoiceSettings | undefined {
  const provider = [from.voice?.provider, ...VOICE_PROVIDERS].find((id) => id && isConnected(id, from));
  if (!provider) return undefined;
  const model = from.voice?.provider === provider ? from.voice.model : VOICE_MODELS[provider];
  return { ...credentialsOf(provider, from), provider, model };
}

/** Who makes pictures: the chosen model, or a usual one from a provider that is connected already. */
export function pictureSettings(kind: PictureKind, from: AiSettings = settings): ModelSettings | undefined {
  const chosen = from[kind];
  if (chosen && isConnected(chosen.provider, from))
    return { ...credentialsOf(chosen.provider, from), model: chosen.model };
  const provider = PICTURE_PROVIDERS[kind].find((id) => usualPictureModel(kind, id) && isConnected(id, from));
  return provider && { ...credentialsOf(provider, from), model: usualPictureModel(kind, provider) };
}

export async function imagineWithAi(
  kind: PictureKind,
  prompt: string,
  signal: AbortSignal,
): Promise<MadePicture> {
  const model = pictureSettings(kind);
  if (!model) throw new NotReadyError('Choose a model first.');
  const { imagine } = await import('@tonestrata/core/imagine');
  return imagine(kind, prompt, model, { signal });
}

export class NotReadyError extends Error {}

/** `earlier` is what was asked for before, so that "a bit more of that" makes sense. */
export async function composeWithAi(
  text: string,
  current: Scene,
  { earlier, signal }: { earlier: string[]; signal: AbortSignal },
): Promise<ModelComposition> {
  const problem = unready();
  if (problem) throw new NotReadyError(problem);
  if (settings.mode === 'server') {
    const response = await fetch('/api/compose', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, current, earlier, model: true }),
    });
    const body = await response.json().catch(() => undefined);
    if (!response.ok) throw new Error(body?.error ?? 'The server could not compose this.');
    return body;
  }
  // Loaded when first used: it brings in the model SDK.
  const { composeWithModel } = await import('@tonestrata/core/llm');
  const model: ModelSettings = { ...credentialsOf(settings.provider), model: settings.model };
  return composeWithModel(text, model, { current, earlier, signal });
}

const lists = new Map<string, Promise<ModelInfo[]>>();

/** A provider's models, asked for once per key and address. A failure is asked again. */
export function modelsOf(credentials: Credentials, kind: ModelKind = 'text'): Promise<ModelInfo[]> {
  const key = JSON.stringify([credentials, kind]);
  const known = lists.get(key);
  if (known) return known;
  const asked = listModels(credentials, { kind });
  lists.set(key, asked);
  asked.catch(() => lists.delete(key));
  return asked;
}

/** Local programs gain models while the page is open. */
export function forgetModels(credentials: Credentials, kind: ModelKind = 'text'): void {
  lists.delete(JSON.stringify([credentials, kind]));
}

export interface ServerInfo {
  /** Whether this page's server can render previews and audio. */
  online: boolean;
  origin: string;
  model: string | undefined;
  discordClientId: string | undefined;
}

const Config = z.object({
  origin: z.string(),
  model: z.string().nullish(),
  discordClientId: z.string().nullish(),
});

export async function readServer(): Promise<ServerInfo> {
  try {
    const response = await fetch('/api/config');
    const config = Config.parse(await response.json());
    return {
      online: true,
      origin: config.origin,
      model: config.model ?? undefined,
      discordClientId: config.discordClientId ?? undefined,
    };
  } catch {
    return { online: false, origin: location.origin, model: undefined, discordClientId: undefined };
  }
}
