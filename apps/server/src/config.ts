import { ModelSettings, PROVIDER_IDS, PROVIDERS } from '@tonestrata/core/models';
import * as z from 'zod';

const text = z.string().trim().default('');
const flag = z.stringbool().default(false);

const Env = z.object({
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().default(8787),
  PUBLIC_ORIGIN: text,
  TRUST_PROXY: flag,
  CACHE_DIR: z.string().default('.cache/tonestrata'),
  CACHE_MB: z.coerce.number().positive().default(1024),
  FFMPEG: z.string().default('ffmpeg'),
  TONESTRATA_MODEL_PROVIDER: z.enum(['', ...PROVIDER_IDS]).default(''),
  TONESTRATA_MODEL: text,
  TONESTRATA_MODEL_URL: text,
  TONESTRATA_MODEL_KEY: text,
  DISCORD_APP_ID: text,
  DISCORD_PUBLIC_KEY: text,
  TELEGRAM_BOT_TOKEN: text,
  TELEGRAM_WEBHOOK_SECRET: text,
});

export interface Config {
  host: string;
  port: number;
  /** Without a trailing slash. Empty means: use whatever address the visitor used. */
  origin: string;
  trustProxy: boolean;
  cacheDir: string;
  cacheBytes: number;
  ffmpeg: string;
  model: ModelSettings | undefined;
  discord: { appId: string; publicKey: string } | undefined;
  telegram: { token: string; secret: string } | undefined;
}

export class ConfigError extends Error {}

export function readConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) throw new ConfigError(z.prettifyError(parsed.error));
  const values = parsed.data;
  if (values.TELEGRAM_BOT_TOKEN && values.PUBLIC_ORIGIN && !values.TELEGRAM_WEBHOOK_SECRET) {
    throw new ConfigError(
      'Set TELEGRAM_WEBHOOK_SECRET too. Without it anyone could send the bot fake messages.',
    );
  }
  return {
    host: values.HOST,
    port: values.PORT,
    origin: values.PUBLIC_ORIGIN.replace(/\/+$/, ''),
    trustProxy: values.TRUST_PROXY,
    cacheDir: values.CACHE_DIR,
    cacheBytes: values.CACHE_MB * 1024 * 1024,
    ffmpeg: values.FFMPEG,
    model: readModel(values, env),
    discord:
      values.DISCORD_APP_ID && values.DISCORD_PUBLIC_KEY
        ? { appId: values.DISCORD_APP_ID, publicKey: values.DISCORD_PUBLIC_KEY }
        : undefined,
    telegram: values.TELEGRAM_BOT_TOKEN
      ? { token: values.TELEGRAM_BOT_TOKEN, secret: values.TELEGRAM_WEBHOOK_SECRET }
      : undefined,
  };
}

function readModel(
  values: z.infer<typeof Env>,
  env: Record<string, string | undefined>,
): ModelSettings | undefined {
  const provider = values.TONESTRATA_MODEL_PROVIDER;
  if (!provider) return undefined;
  const { title, local, keyEnv } = PROVIDERS[provider];
  const model = values.TONESTRATA_MODEL || (provider === 'anthropic' ? 'claude-opus-5-6' : '');
  if (!model) throw new ConfigError(`Set TONESTRATA_MODEL to the name of a model from ${title}.`);
  const apiKey = values.TONESTRATA_MODEL_KEY || (keyEnv && env[keyEnv]?.trim()) || '';
  if (!apiKey && !local) throw new ConfigError(`Set TONESTRATA_MODEL_KEY or ${keyEnv} to use ${title}.`);
  // `compatible` meant Ollama before Ollama had a name of its own here.
  const baseUrl = values.TONESTRATA_MODEL_URL || (provider === 'compatible' ? PROVIDERS.ollama.baseUrl : '');
  const settings = ModelSettings.safeParse({ provider, model, apiKey, baseUrl });
  if (!settings.success) throw new ConfigError('TONESTRATA_MODEL_URL is not a web address.');
  return settings.data;
}
