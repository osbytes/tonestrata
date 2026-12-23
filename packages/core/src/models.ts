import type { LanguageModel } from 'ai';
import * as z from 'zod';

/** Who can run a model, in the order menus list them: programs on your own computer first. */
export const PROVIDER_IDS = [
  'ollama',
  'lmstudio',
  'openai',
  'anthropic',
  'google',
  'openrouter',
  'gateway',
  'groq',
  'mistral',
  'xai',
  'deepseek',
  'cerebras',
  'together',
  'compatible',
] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export interface Provider {
  title: string;
  /** Where its API is. The person can change it for `local` ones. */
  baseUrl: string;
  /** Runs on the person's own computer or server, so it may need no key. */
  local?: boolean;
  /** What a key looks like. */
  keyHint?: string;
  /** Where to get a key, or the program. */
  site?: string;
  /** Names its own tools read a key from, which the server accepts too. */
  keyEnv?: string;
}

export const PROVIDERS: Record<ProviderId, Provider> = {
  ollama: {
    title: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    local: true,
    site: 'https://ollama.com/library',
  },
  lmstudio: {
    title: 'LM Studio',
    baseUrl: 'http://localhost:1234/v1',
    local: true,
    site: 'https://lmstudio.ai',
  },
  openai: {
    title: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    keyHint: 'sk-…',
    site: 'https://platform.openai.com/api-keys',
    keyEnv: 'OPENAI_API_KEY',
  },
  anthropic: {
    title: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyHint: 'sk-ant-…',
    site: 'https://platform.claude.com/settings/keys',
    keyEnv: 'ANTHROPIC_API_KEY',
  },
  google: {
    title: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    site: 'https://aistudio.google.com/app/apikey',
    keyEnv: 'GOOGLE_GENERATIVE_AI_API_KEY',
  },
  openrouter: {
    title: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyHint: 'sk-or-…',
    site: 'https://openrouter.ai/keys',
    keyEnv: 'OPENROUTER_API_KEY',
  },
  gateway: {
    title: 'Vercel AI Gateway',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    keyHint: 'vck_…',
    site: 'https://vercel.com/ai-gateway',
    keyEnv: 'AI_GATEWAY_API_KEY',
  },
  groq: {
    title: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyHint: 'gsk_…',
    site: 'https://console.groq.com/keys',
    keyEnv: 'GROQ_API_KEY',
  },
  mistral: {
    title: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    site: 'https://console.mistral.ai/api-keys',
    keyEnv: 'MISTRAL_API_KEY',
  },
  xai: {
    title: 'xAI',
    baseUrl: 'https://api.x.ai/v1',
    keyHint: 'xai-…',
    site: 'https://console.x.ai',
    keyEnv: 'XAI_API_KEY',
  },
  deepseek: {
    title: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    keyHint: 'sk-…',
    site: 'https://platform.deepseek.com/api_keys',
    keyEnv: 'DEEPSEEK_API_KEY',
  },
  cerebras: {
    title: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    keyHint: 'csk-…',
    site: 'https://cloud.cerebras.ai',
    keyEnv: 'CEREBRAS_API_KEY',
  },
  together: {
    title: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    site: 'https://api.together.ai/settings/api-keys',
    keyEnv: 'TOGETHER_API_KEY',
  },
  compatible: { title: 'Other server', baseUrl: '', local: true },
};

export const ModelSettings = z.object({
  provider: z.enum(PROVIDER_IDS),
  model: z.string().min(1).max(200),
  apiKey: z.string().max(500).default(''),
  /** Replaces the provider's own address. `compatible` has none, so it needs one. */
  baseUrl: z.union([z.literal(''), z.url()]).default(''),
});
export type ModelSettings = z.infer<typeof ModelSettings>;
export type Credentials = Pick<ModelSettings, 'provider' | 'apiKey' | 'baseUrl'>;

export class ModelError extends Error {}

/** What a failed call to a provider carries. The SDK may wrap it in an error about retrying. */
export function failureOf(error: unknown): { statusCode?: number; responseBody?: string; message: string } {
  const { lastError } = error as { lastError?: unknown };
  return (lastError ?? error) as { statusCode?: number; responseBody?: string; message: string };
}

/** A provider's failure in words that say what to do about it. */
export function explain(
  error: unknown,
  model: string,
  title: string,
  local: boolean | undefined,
): ModelError {
  const { statusCode, message } = failureOf(error);
  const options = { cause: error };
  if (statusCode === 401 || statusCode === 403)
    return new ModelError(`${title} did not accept this key.`, options);
  if (statusCode === 402) return new ModelError(`Your ${title} account is out of credit.`, options);
  if (statusCode === 404) return new ModelError(`${title} has no model called ${model}.`, options);
  if (statusCode === 429)
    return new ModelError(`${title} is limiting requests. Wait a moment and try again.`, options);
  if (statusCode === undefined)
    return new ModelError(
      local
        ? `Could not reach ${title}. Check that it is running and allows requests from this page.`
        : `Could not reach ${title}. Check your connection.`,
      options,
    );
  return new ModelError(`${title} returned an error: ${String(message).slice(0, 200)}`, options);
}

export function addressOf({ provider, baseUrl }: Pick<Credentials, 'provider' | 'baseUrl'>): string {
  return (baseUrl || PROVIDERS[provider].baseUrl).replace(/\/+$/, '');
}

/**
 * The SDK names itself in `user-agent`. Browsers may count that as a custom header, which providers that list the
 * headers they allow would then refuse.
 */
export const quietFetch: typeof fetch = (input, init) => {
  if (typeof document === 'undefined') return fetch(input, init);
  const headers = new Headers(init?.headers);
  headers.delete('user-agent');
  return fetch(input, { ...init, headers });
};

/** Each provider's code is loaded on first use, so people who never turn models on never download it. */
export async function createModel(settings: ModelSettings): Promise<LanguageModel> {
  const { provider, model } = settings;
  const baseURL = addressOf(settings);
  const options = { baseURL, apiKey: settings.apiKey, fetch: quietFetch };
  switch (provider) {
    case 'openai':
      return (await import('@ai-sdk/openai')).createOpenAI(options)(model);
    case 'anthropic':
      return (await import('@ai-sdk/anthropic')).createAnthropic({
        ...options,
        // In a browser this is the person's own key, sent only to Anthropic.
        headers: { 'anthropic-dangerous-direct-browser-access': 'true' },
      })(model);
    case 'google':
      return (await import('@ai-sdk/google')).createGoogle(options)(model);
    case 'openrouter':
      return (await import('@openrouter/ai-sdk-provider')).createOpenRouter(options)(model);
    case 'gateway':
      // Its SDK speaks another protocol at another path than the model list, so it keeps its own address.
      return (await import('ai')).createGateway({ apiKey: settings.apiKey, fetch: quietFetch })(model);
    case 'groq':
      return (await import('@ai-sdk/groq')).createGroq(options)(model);
    case 'mistral':
      return (await import('@ai-sdk/mistral')).createMistral(options)(model);
    case 'xai':
      return (await import('@ai-sdk/xai')).createXai(options)(model);
    case 'deepseek':
      return (await import('@ai-sdk/deepseek')).createDeepSeek(options)(model);
    default: {
      if (!baseURL) throw new ModelError('Set the address of your model server first.');
      const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
      return createOpenAICompatible({
        name: provider,
        baseURL,
        ...(settings.apiKey && { apiKey: settings.apiKey }),
        fetch: quietFetch,
        supportsStructuredOutputs: true,
      })(model);
    }
  }
}

export type ModelKind = 'text' | 'voice' | 'image' | 'video';

export interface ModelInfo {
  id: string;
  /** The provider's own name for it, when that says more than the id. */
  name?: string;
  /** Price and size, when the provider lists them. */
  note?: string;
}

const Listing = z.object({
  data: z.array(
    z.looseObject({
      id: z.string(),
      name: z.string().nullish(),
      display_name: z.string().nullish(),
      type: z.string().nullish(),
      created: z.number().nullish(),
      context_length: z.number().nullish(),
      context_window: z.number().nullish(),
      architecture: z.looseObject({ output_modalities: z.array(z.string()).nullish() }).nullish(),
      pricing: z.record(z.string(), z.unknown()).nullish(),
    }),
  ),
});
const GoogleListing = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      displayName: z.string().optional(),
      inputTokenLimit: z.number().optional(),
      supportedGenerationMethods: z.array(z.string()).default([]),
    }),
  ),
});

/** Models that cannot write text, going by the names providers give them. */
const NOT_WRITERS =
  /embed|whisper|tts|speech|audio|realtime|transcri|moderation|image|dall-e|sora|video|veo|imagen|rerank|guard|ocr|davinci|babbage|lyria|voxtral|computer-use|robotics|aqa/i;

/** What picture models are called, where a list does not say what each one makes. */
const PICTURE_NAMES = {
  image: /image|dall-e|flux|imagen|banana|stable-diffusion|sdxl/i,
  video: /video|veo|sora|kling|wan-|ray-/i,
} as const;

function makesPictures(
  model: { id: string; type?: string | null; output?: string[] | null },
  kind: 'image' | 'video',
): boolean {
  if (model.type && model.type !== 'model') return model.type === kind;
  if (model.output) return model.output.includes(kind);
  return PICTURE_NAMES[kind].test(model.id) && (kind === 'video' || !PICTURE_NAMES.video.test(model.id));
}

const round = (value: number) => Number(value.toPrecision(3));
function noteOf(context: number | null | undefined, pricing?: Record<string, unknown> | null): string {
  const perMillion = (...names: string[]) => {
    const price = names.map((name) => pricing?.[name]).find((value) => value !== undefined);
    return price === undefined ? undefined : round(Number(price) * 1e6);
  };
  const [input, output] = [perMillion('prompt', 'input'), perMillion('completion', 'output')];
  const size = context
    ? `${context >= 1e6 ? `${round(context / 1e6)}M` : `${Math.round(context / 1000)}K`} context`
    : '';
  // Together lists prices per million already, and routers use a negative price for "it depends".
  const known = input !== undefined && output !== undefined && input >= 0 && output >= 0 && output < 10_000;
  const price = !known
    ? ''
    : input === 0 && output === 0
      ? 'Free'
      : `$${input} in, $${output} out per million`;
  return [price, size].filter(Boolean).join(' · ');
}

/** Asks a provider which models this key or server can use. Fails when the key is wrong. */
export async function listModels(
  credentials: Credentials,
  { kind = 'text', signal }: { kind?: ModelKind; signal?: AbortSignal } = {},
): Promise<ModelInfo[]> {
  const { provider, apiKey } = credentials;
  const { title, local } = PROVIDERS[provider];
  const voice = kind === 'voice';
  const picture = kind === 'image' || kind === 'video' ? kind : undefined;
  const base = addressOf(credentials);
  if (!base) throw new ModelError('Enter the address of the server.');
  const headers: Record<string, string> =
    provider === 'anthropic'
      ? {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        }
      : provider === 'google'
        ? { 'x-goog-api-key': apiKey }
        : apiKey
          ? { authorization: `Bearer ${apiKey}` }
          : {};
  const read = async (path: string): Promise<unknown> => {
    let response: Response;
    try {
      response = await fetch(base + path, { headers, signal: signal ?? AbortSignal.timeout(15_000) });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ModelError(local ? `No answer from ${base}.` : `Could not reach ${title}.`, { cause: error });
    }
    // Google answers a wrong key with 400.
    if ([401, 403].includes(response.status) || (provider === 'google' && response.status === 400))
      throw new ModelError(`${title} did not accept this key.`);
    if (!response.ok) throw new ModelError(`${title} answered ${response.status}.`);
    return response.json().catch(() => undefined);
  };
  // These two show their models to anyone, so the key needs a check of its own.
  if (provider === 'openrouter') await read('/key');
  if (provider === 'gateway') await read('/credits');

  if (provider === 'google') {
    const found = GoogleListing.safeParse(await read('/models?pageSize=1000'));
    if (!found.success) throw new ModelError(`${title} sent a list that could not be read.`);
    if (picture)
      return found.data.models
        .map((model) => describe(model.name.replace(/^models\//, ''), model.displayName, undefined))
        .filter(({ id }) => makesPictures({ id }, picture));
    return found.data.models
      .filter((model) =>
        model.supportedGenerationMethods.includes(voice ? 'bidiGenerateContent' : 'generateContent'),
      )
      .map((model) => describe(model.name.replace(/^models\//, ''), model.displayName, model.inputTokenLimit))
      .filter(({ id }) => voice || !NOT_WRITERS.test(id));
  }
  const path =
    provider === 'anthropic'
      ? '/models?limit=1000'
      : // OpenRouter leaves out models that write no text unless it is asked for them.
        provider === 'openrouter' && picture
        ? `/models?output_modalities=${picture}`
        : '/models';
  const reply = await read(path);
  // Together sends a bare list.
  const found = Listing.safeParse(Array.isArray(reply) ? { data: reply } : reply);
  if (!found.success) throw new ModelError(`${title} sent a list that could not be read.`);
  const writers = found.data.data.filter((model) => {
    if (picture)
      return (
        // A server of one's own may call its models anything.
        provider === 'compatible' ||
        makesPictures(
          { id: model.id, type: model.type, output: model.architecture?.output_modalities },
          picture,
        )
      );
    if (voice) return /realtime|voice/i.test(model.id) && !/whisper|transcri|translat|tts/i.test(model.id);
    if (['openai', 'groq', 'mistral', 'xai'].includes(provider)) return !NOT_WRITERS.test(model.id);
    if (provider === 'gateway') return !model.type || model.type === 'language';
    if (provider === 'together') return !model.type || ['chat', 'language', 'code'].includes(model.type);
    return model.architecture?.output_modalities?.includes('text') ?? !/embed/i.test(model.id);
  });
  // Mistral lists a model once for each of its names.
  const unique = [...new Map(writers.map((model) => [model.id, model])).values()];
  return unique
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
    .map((model) =>
      describe(
        model.id,
        model.display_name ?? model.name,
        model.context_length ?? model.context_window,
        // Pictures are not priced by the million.
        provider === 'together' || picture ? undefined : model.pricing,
      ),
    );
}

function describe(
  id: string,
  name: string | null | undefined,
  context: number | null | undefined,
  pricing?: Record<string, unknown> | null,
): ModelInfo {
  const note = noteOf(context, pricing);
  return { id, ...(name && name !== id && { name }), ...(note && { note }) };
}
