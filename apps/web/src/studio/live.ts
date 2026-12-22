import type { Control, VoiceSession } from '@tonestrata/core/voice';
import { useSyncExternalStore } from 'react';
import { VoiceAudio } from '../audio/voice-audio.ts';
import { voiceSettings } from './ai.ts';
import { record } from './conversation.ts';
import { studio } from './store.ts';

export interface LiveState {
  status: 'off' | 'connecting' | 'listening' | 'speaking';
  muted: boolean;
  /** The last thing each side said. */
  heard: string;
  said: string;
  problem: string | undefined;
}

/** Live models charge by the minute, so a forgotten conversation ends itself. */
const SILENT_MINUTES = 5;
const OFF: LiveState = { status: 'off', muted: false, heard: '', said: '', problem: undefined };

let state = OFF;
let audio: VoiceAudio | undefined;
let session: VoiceSession | undefined;
let silence: ReturnType<typeof setTimeout> | undefined;
let release: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(change: Partial<LiveState>): void {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
}
export function useLive(): LiveState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
export const microphoneLevel = () => (state.muted ? 0 : (audio?.level() ?? 0));

const CONTROLS: Record<Control, () => void> = {
  play: () => void studio.player.play(),
  pause: () => void studio.player.pause(),
  undo: () => studio.undo(),
  redo: () => studio.redo(),
  save: () => studio.saveScene(),
  'new take': () => studio.newTake(),
};

function stepBack(): void {
  studio.player.duck(true);
  clearTimeout(release);
  // In case nothing follows, such as a cough that was taken for speech.
  release = setTimeout(() => state.status !== 'speaking' && studio.player.duck(false), 6000);
}

function stillHere(): void {
  clearTimeout(silence);
  silence = setTimeout(
    () =>
      endLive(
        `The conversation ended after ${SILENT_MINUTES} quiet minutes, because live models charge by the minute.`,
      ),
    SILENT_MINUTES * 60_000,
  );
}

/** Call from a click: browsers only then allow the microphone and sound. */
export async function startLive(): Promise<void> {
  const settings = voiceSettings();
  if (!settings || state.status !== 'off') return;
  set({ ...OFF, status: 'connecting' });
  void studio.player.play();
  const mine = new VoiceAudio((speaking) => {
    if (state.status === 'off') return;
    set({ status: speaking ? 'speaking' : 'listening' });
    studio.player.duck(speaking);
  });
  audio = mine;
  try {
    const { createVoiceModel, VoiceSession, voiceSession } = await import('@tonestrata/core/voice');
    const config = voiceSession(studio.getState().scene, settings.provider);
    const talk = new VoiceSession(
      await createVoiceModel(settings),
      config,
      {
        scene: () => studio.getState().scene,
        show: (after, mode, changes, request) => {
          const { scene } = studio.getState();
          if (mode === 'new') studio.open(after);
          else studio.change(after);
          record(request, scene, after, mode, changes);
        },
        control: (action) => CONTROLS[action](),
      },
      (event) => {
        if (audio !== mine) return;
        if (event.type === 'ready' && state.status === 'connecting') set({ status: 'listening' });
        else if (event.type === 'audio')
          void mine.speak(event.data, config.outputAudioFormat?.rate ?? 24_000);
        else if (event.type === 'interrupted') {
          mine.hush();
          stepBack();
          stillHere();
        } else if (event.type === 'said') {
          set(event.by === 'person' ? { heard: event.text, said: '' } : { said: event.text });
          if (event.by === 'person') stillHere();
        } else if (event.type === 'answered' && state.status !== 'speaking') studio.player.duck(false);
        else if (event.type === 'ended') endLive(event.problem);
      },
    );
    session = talk;
    // The microphone first: without it there is no conversation to pay for.
    await mine.listen(config.inputAudioFormat?.rate ?? 24_000, (chunk) => {
      if (state.status !== 'connecting' && !state.muted) talk.hear(chunk);
    });
    if (audio !== mine) {
      mine.close();
      return;
    }
    await talk.connect();
    stillHere();
  } catch (error) {
    if (audio === mine) endLive(explain(error));
  }
}

function explain(error: unknown): string {
  if (error instanceof DOMException && error.name === 'NotAllowedError')
    return 'This page may not use the microphone. Allow it in the browser’s site settings, then try again.';
  if (error instanceof DOMException && error.name === 'NotFoundError') return 'No microphone was found.';
  const message = error instanceof Error ? error.message : String(error);
  if (/\b40[13]\b/.test(message)) return 'The provider did not accept this key for live voice.';
  if (/\b404\b/.test(message))
    return 'The provider does not have this voice model. Choose another in settings.';
  return `The conversation could not start. ${message.slice(0, 200)}`;
}

export function endLive(problem?: string): void {
  if (state.status === 'off') return;
  clearTimeout(silence);
  clearTimeout(release);
  const [oldSession, oldAudio] = [session, audio];
  session = undefined;
  audio = undefined;
  set({ ...OFF, problem });
  oldSession?.close();
  oldAudio?.close();
  studio.player.duck(false);
}

export function setLiveMuted(muted: boolean): void {
  audio?.setMuted(muted);
  set({ muted });
}
export const dismissLiveProblem = () => set({ problem: undefined });
