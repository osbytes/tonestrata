import { ModelSettings, PROVIDER_IDS, PROVIDERS } from '@tonestrata/core/models';
import * as z from 'zod';
import { LOG_LEVELS, type LogLevel } from './observe/log.ts';

const text = z.string().trim().default('');
const flag = z.stringbool().default(false);

/** Every setting there is. `deploy/.env.example` explains them, and a test compares the two. */
export const Env = z.object({
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(0).max(65_535).default(8787),
  PUBLIC_ORIGIN: text,
  TRUST_PROXY: flag,
  CACHE_DIR: z.string().default('.cache/tonestrata'),
  CACHE_MB: z.coerce.number().positive().default(1024),
  REDIS_URL: z.url({ protocol: /^rediss?$/, error: 'Start it with redis:// or rediss://' }).optional(),
  SHUTDOWN_SECONDS: z.coerce.number().positive().default(25),
  LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
  FFMPEG: z.string().default('ffmpeg'),
  TONESTRATA_MODEL_PROVIDER: z.enum(['', ...PROVIDER_IDS]).default(''),
  TONESTRATA_MODEL: text,
  TONESTRATA_MODEL_URL: text,
  TONESTRATA_MODEL_KEY: text,
  DISCORD_APP_ID: text,
  DISCORD_PUBLIC_KEY: text,
  DISCORD_BOT_TOKEN: text,
  TELEGRAM_BOT_TOKEN: text,
  TELEGRAM_WEBHOOK_SECRET: text,
});

/** OpenTelemetry's own names. Its SDK reads these and the rest of the OTEL_ family by itself. */
const TELEMETRY_ADDRESSES = [
  'OTEL_EXPORTER_OTLP_ENDPOINT',
  'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT',
  'OTEL_EXPORTER_OTLP_METRICS_ENDPOINT',
];

export interface Config {
  readonly host: string;
  readonly port: number;
  /** Without a trailing slash. Empty means: use whatever address the visitor used. */
  readonly origin: string;
  readonly trustProxy: boolean;
  readonly cacheDir: string;
  readonly cacheBytes: number;
  /** Where several servers count requests together. */
  readonly redisUrl: string | undefined;
  /** How long requests and renders under way may take to finish when the server is told to stop. */
  readonly shutdownMs: number;
  readonly logLevel: LogLevel | undefined;
  readonly telemetry: boolean;
  readonly ffmpeg: string;
  readonly model: ModelSettings | undefined;
  /** Only registering commands needs `botToken`, and only answering them needs `publicKey`. */
  readonly discord: { appId: string; publicKey: string; botToken: string } | undefined;
  readonly telegram: { token: string; secret: string } | undefined;
}

export class ConfigError extends Error {}

export function readConfig(env: Record<string, string | undefined> = process.env): Config {
  // `PORT=` in a file of settings means that nobody set it, not that it is zero.
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value?.trim()));
  const parsed = Env.safeParse(present);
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
    redisUrl: values.REDIS_URL,
    shutdownMs: values.SHUTDOWN_SECONDS * 1000,
    logLevel: values.LOG_LEVEL,
    telemetry: TELEMETRY_ADDRESSES.some((name) => present[name]),
    ffmpeg: values.FFMPEG,
    model: readModel(values, env),
    discord:
      values.DISCORD_APP_ID && (values.DISCORD_PUBLIC_KEY || values.DISCORD_BOT_TOKEN)
        ? {
            appId: values.DISCORD_APP_ID,
            publicKey: values.DISCORD_PUBLIC_KEY,
            botToken: values.DISCORD_BOT_TOKEN,
          }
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
