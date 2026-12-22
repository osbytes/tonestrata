import type { ModelSettings, ProviderId } from './models.ts';

/** Companies whose live voice models a page can talk to with the person's own key, and a model to start with. */
export const VOICE_MODELS = {
  openai: 'gpt-realtime-2.1',
  google: 'gemini-3.1-flash-live-preview',
  xai: 'grok-voice-latest',
} as const satisfies Partial<Record<ProviderId, string>>;
export type VoiceProvider = keyof typeof VOICE_MODELS;
export const VOICE_PROVIDERS = Object.keys(VOICE_MODELS) as VoiceProvider[];

export type VoiceSettings = Omit<ModelSettings, 'provider'> & { provider: VoiceProvider };
