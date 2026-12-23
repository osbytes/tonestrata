import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ConfigError, Env, readConfig } from '../src/config.ts';

describe('settings', () => {
  it('are all explained in the example file, and nothing else is', () => {
    const example = readFileSync(new URL('../../../deploy/.env.example', import.meta.url), 'utf8');
    const explained = [...example.matchAll(/^(?:# )?([A-Z][A-Z_]+)=/gm)].map(([, name]) => name!);
    const ours = explained.filter((name) => !name.startsWith('OTEL_'));
    expect(ours.sort()).toEqual(Object.keys(Env.shape).sort());
  });

  it('count as not set when they are blank', () => {
    const blank = Object.fromEntries(Object.keys(Env.shape).map((name) => [name, ' ']));
    expect(readConfig(blank)).toEqual(readConfig({}));
    expect(readConfig(blank).port).toBe(8787);
  });

  it('are all named when several are wrong', () => {
    expect(() => readConfig({ PORT: 'x', LOG_LEVEL: 'loud', REDIS_URL: 'http://a' })).toThrow(
      /PORT[\s\S]*REDIS_URL[\s\S]*LOG_LEVEL|PORT[\s\S]*LOG_LEVEL[\s\S]*REDIS_URL|REDIS_URL[\s\S]*LOG_LEVEL/,
    );
  });

  it('refuse a public Telegram bot without a secret', () => {
    expect(() => readConfig({ TELEGRAM_BOT_TOKEN: 't', PUBLIC_ORIGIN: 'https://a.b' })).toThrow(ConfigError);
  });

  it('turn telemetry on only when it has somewhere to go', () => {
    expect(readConfig({}).telemetry).toBe(false);
    expect(readConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318' }).telemetry).toBe(true);
  });
});
