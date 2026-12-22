import type { Experimental_RealtimeModel, Experimental_RealtimeSessionConfig } from 'ai';
import * as z from 'zod';
import { type Change, changeInWords, changesBetween } from './compose/changes.ts';
import { compose } from './compose/compose.ts';
import { Draft, findBroken, SYSTEM, sceneFromDraft, withDoubleQuotes } from './llm.ts';
import { addressOf, type Credentials, quietFetch } from './models.ts';
import { type Scene, TEXTURES } from './scene.ts';
import { compactScene } from './share.ts';
import type { VoiceProvider, VoiceSettings } from './voice-models.ts';

export async function createVoiceModel(settings: VoiceSettings): Promise<Experimental_RealtimeModel> {
  const options = {
    baseURL: addressOf(settings as Credentials),
    apiKey: settings.apiKey,
    fetch: quietFetch,
  };
  switch (settings.provider) {
    case 'openai':
      return (await import('@ai-sdk/openai')).createOpenAI(options).experimental_realtime(settings.model);
    case 'xai':
      return (await import('@ai-sdk/xai')).createXai(options).experimental_realtime(settings.model);
    case 'google':
      return (await import('@ai-sdk/google'))
        .createGoogle({ ...options, fetch: keyInHeader })
        .experimental_realtime(settings.model);
  }
}

/** The SDK puts Google's key in the address when it asks for a voice token. Addresses get logged; headers do not. */
const keyInHeader: typeof fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const key = url.searchParams.get('key');
  if (!key) return quietFetch(input, init);
  url.searchParams.delete('key');
  const headers = new Headers(init?.headers);
  headers.set('x-goog-api-key', key);
  return quietFetch(url, { ...init, headers });
};

export const CONTROLS = ['play', 'pause', 'undo', 'redo', 'save', 'new take'] as const;
export type Control = (typeof CONTROLS)[number];

const Tools = {
  change: {
    description: `Changes what is playing, at once. Use this first. One short plain request about sounds, such as "bring the rain closer", "add owls", "drums at 40%", "only the piano", "warmer", "slower", "key of D minor", "stop after 30 minutes". It also takes music terms, such as "ii-V-I in Bb", "up a fifth", "switch to dorian", "low-pass the drums at 2k", "swung 16ths", "chords on rhodes", "rain -3 dB", "8 bar intro", and plain complaints, such as "too boomy", "it's boring", "I can't hear the rain". Naming new things without "add" starts a new scene, such as "lo-fi beats with rain". Known sounds: ${TEXTURES.join(', ')}, noise colours, drones, and drums, bass, chords, pad and melody in most genres.`,
    input: z.object({ request: z.string() }),
  },
  write_scene: {
    description:
      'Writes the whole scene, for what "change" cannot do, such as a particular melody, rhythm or chord change. Call "look" first to keep what is there. Broken patterns come back with the reason, so fix them and write again.',
    input: Draft,
  },
  look: { description: 'The scene as it is now. The person can also move sliders.', input: z.object({}) },
  control: {
    description: 'Works the player. "new take" is another performance of the same scene.',
    input: z.object({ action: z.enum(CONTROLS) }),
  },
};

/** What a voice conversation can act on. */
export interface VoiceHost {
  scene: () => Scene;
  /** Plays the changed scene. */
  show: (after: Scene, mode: 'new' | 'edit', changes: Change[], request: string) => void;
  control: (action: Control) => void;
}

/** Runs what the model asked for. The answer goes back to the model, so a mistake is explained, never thrown. */
export function runVoiceTool(name: string, input: string, host: VoiceHost): unknown {
  const read = <T>(schema: z.ZodType<T>): T | { error: string } => {
    try {
      const parsed = schema.safeParse(JSON.parse(input || '{}'));
      return parsed.success ? parsed.data : { error: z.prettifyError(parsed.error) };
    } catch {
      return { error: 'The input is not JSON.' };
    }
  };
  const before = host.scene();
  const show = (after: Scene, mode: 'new' | 'edit', request: string) => {
    const changes = changesBetween(before, after);
    if (changes.length > 0 || mode === 'new') host.show(after, mode, changes, request);
    return changes.map(changeInWords);
  };
  switch (name) {
    case 'change': {
      const wanted = read(Tools.change.input);
      if ('error' in wanted) return wanted;
      const { scene, mode, ignored, notes } = compose(wanted.request.slice(0, 600), before);
      const changes = show(scene, mode, wanted.request);
      return {
        ...(mode === 'new' ? { started_new_scene: scene.title } : {}),
        changes: changes.length > 0 ? changes : 'nothing changed: reword it, or use write_scene',
        ...(ignored.length > 0 && { not_understood: ignored }),
        ...(notes.length > 0 && { notes }),
      };
    }
    case 'write_scene': {
      const wanted = read(Tools.write_scene.input);
      if ('error' in wanted) return wanted;
      const draft = withDoubleQuotes(wanted);
      const broken = findBroken(draft);
      if (broken.length > 0) return { not_played: broken.map(({ name, message }) => `${name}: ${message}`) };
      const { scene } = sceneFromDraft(draft, draft.title, before, []);
      if (scene.layers.length === 0) return { not_played: 'There were no layers that can play.' };
      return { changes: show(scene, 'edit', draft.title) };
    }
    case 'look':
      return compactScene(before);
    case 'control': {
      const wanted = read(Tools.control.input);
      if ('error' in wanted) return wanted;
      host.control(wanted.action);
      return { done: wanted.action };
    }
    default:
      return { error: `There is no tool called ${name}.` };
  }
}

export function voiceSession(scene: Scene, provider: VoiceProvider): Experimental_RealtimeSessionConfig {
  // The engine's rules follow, so that write_scene gets patterns that run.
  const rules = SYSTEM.slice(SYSTEM.indexOf('A scene is'));
  return {
    instructions: `You are the musician inside Tonestrata. A person is listening to a soundscape or backing track and talks to you while it plays. You change it as they speak.

- Act first, with a tool, then say a few words at most, such as "Rain's closer now." The music matters more than you do.
- Never describe a change you have not made. If a tool says nothing changed, try once more another way, then say so.
- When they are vague ("something's missing"), make one tasteful change instead of asking.
- Stay quiet when they are only listening, humming or talking to someone else.
- Speak softly and in their language. Tool requests are always in English.

Playing now:
${JSON.stringify(compactScene(scene))}

What write_scene needs to know:
${rules}`,
    outputModalities: ['audio'],
    inputAudioFormat: { type: 'audio/pcm', rate: provider === 'google' ? 16_000 : 24_000 },
    outputAudioFormat: { type: 'audio/pcm', rate: 24_000 },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    turnDetection: { type: 'server-vad' },
    tools: Object.entries(Tools).map(([name, { description, input }]) => {
      const { $schema: _, ...parameters } = z.toJSONSchema(input, { target: 'draft-7' });
      return { type: 'function' as const, name, description, parameters: parameters as object };
    }),
  };
}

export type VoiceEvent =
  | { type: 'ready' }
  /** Words of what someone is saying. A repeated `id` replaces the text before. */
  | { type: 'said'; by: 'person' | 'model'; id: string; text: string }
  | { type: 'audio'; data: string }
  /** The person began to speak, so whatever the model was saying should stop. */
  | { type: 'interrupted' }
  | { type: 'answered' }
  | { type: 'ended'; problem?: string };

/** One live conversation. Sound goes in and comes out as base64 PCM; the page does the microphone and speaker. */
export class VoiceSession {
  private socket: WebSocket | undefined;
  private spoken = new Map<string, string>();
  private waiting = 0;
  private over = false;
  /** Keeps messages in the order they were made, as packing them may take a moment. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private model: Experimental_RealtimeModel,
    private config: Experimental_RealtimeSessionConfig,
    private host: VoiceHost,
    private onEvent: (event: VoiceEvent) => void,
  ) {}

  /** Swaps the key for one that only opens this conversation, then connects. */
  async connect(): Promise<void> {
    const { model, config } = this;
    if (!model.doCreateClientSecret || !model.getWebSocketConfig)
      throw new Error('This model cannot be used from a browser.');
    const secret = await model.doCreateClientSecret({ sessionConfig: config });
    if (this.over) return;
    const { url, protocols } = model.getWebSocketConfig(secret);
    const parse = model.createServerEventParser?.() ?? ((raw: unknown) => model.parseServerEvent(raw));
    const socket = new WebSocket(url, protocols);
    this.socket = socket;
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => this.send({ type: model.capabilities?.startup ?? 'session-update', config });
    socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
      let raw: unknown;
      try {
        raw = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data));
      } catch {
        return;
      }
      const reply = model.getHealthCheckResponse?.(raw);
      if (reply != null) socket.send(JSON.stringify(reply));
      for (const event of [parse(raw)].flat()) this.onServerEvent(event);
    };
    socket.onclose = ({ reason, wasClean }) =>
      this.end(wasClean && !reason ? undefined : reason || 'The connection was lost.');
  }

  hear(audio: string): void {
    this.send({ type: 'input-audio-append', audio });
  }

  close(): void {
    this.end();
  }

  private end(problem?: string): void {
    if (this.over) return;
    this.over = true;
    this.socket?.close();
    this.onEvent({ type: 'ended', ...(problem && { problem }) });
  }

  private send(event: Parameters<Experimental_RealtimeModel['serializeClientEvent']>[0]): void {
    const packed = this.model.serializeClientEvent(event);
    this.queue = this.queue
      .then(() => packed)
      .then((message) => {
        // Some providers have no message for an event, such as asking Google to answer.
        if (message != null && this.socket?.readyState === 1) this.socket.send(JSON.stringify(message));
      });
  }

  private onServerEvent(event: ReturnType<Experimental_RealtimeModel['parseServerEvent']>): void {
    if (Array.isArray(event) || this.over) return;
    switch (event.type) {
      case 'session-created':
      case 'session-updated':
      case 'session-started':
        this.onEvent({ type: 'ready' });
        break;
      case 'audio-delta':
        this.onEvent({ type: 'audio', data: event.delta });
        break;
      case 'speech-started':
        this.onEvent({ type: 'interrupted' });
        break;
      case 'input-transcription-completed':
        this.onEvent({ type: 'said', by: 'person', id: event.itemId, text: event.transcript.trim() });
        break;
      case 'audio-transcript-delta':
      case 'text-delta': {
        const text = (this.spoken.get(event.itemId) ?? '') + event.delta;
        this.spoken.set(event.itemId, text);
        this.onEvent({ type: 'said', by: 'model', id: event.itemId, text: text.trim() });
        break;
      }
      case 'function-call-arguments-done': {
        const result = runVoiceTool(event.name, event.arguments, this.host);
        this.waiting++;
        this.send({
          type: 'conversation-item-create',
          item: {
            type: 'function-call-output',
            callId: event.callId,
            name: event.name,
            output: JSON.stringify(result),
          },
        });
        break;
      }
      case 'response-done':
        // The model waits to hear how its tools went before it speaks.
        if (this.waiting > 0) {
          this.waiting = 0;
          this.send({ type: 'response-create' });
        } else this.onEvent({ type: 'answered' });
        break;
      case 'error':
        this.end(event.message);
        break;
    }
  }
}
