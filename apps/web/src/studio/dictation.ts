import { useEffect, useRef, useState } from 'react';
import { getAi } from './ai.ts';
import { studio } from './store.ts';

/** The parts of the browser's speech recognition used here. TypeScript does not describe it yet. */
interface Recognition extends EventTarget {
  lang: string;
  interimResults: boolean;
  processLocally?: boolean;
  onresult:
    | ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
interface RecognitionClass {
  new (): Recognition;
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>;
}
const Recognizer = ((window as { SpeechRecognition?: unknown }).SpeechRecognition ??
  (window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition) as RecognitionClass | undefined;

const language = () => (getAi().mode === 'off' ? 'en-US' : navigator.language);

export const canDictate = Recognizer !== undefined;

/** Whether this browser can turn speech into text on the device, without sending it anywhere. */
export async function staysOnDevice(): Promise<boolean> {
  try {
    const answer = await Recognizer?.available?.({ langs: [language()], processLocally: true });
    return answer === 'available';
  } catch {
    return false;
  }
}

const PROBLEMS: Record<string, string> = {
  'not-allowed': 'This page may not use the microphone. Allow it in the browser’s site settings.',
  'service-not-allowed': 'This browser does not allow speech recognition here.',
  'audio-capture': 'No microphone was found.',
  network: 'Speech recognition could not be reached. Check your connection.',
};

/** Turns one spoken request into text. The scene steps back while it listens. */
export function useDictation(onText: (text: string, finished: boolean) => void) {
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<string>();
  const active = useRef<Recognition>(undefined);
  const latest = useRef(onText);
  latest.current = onText;

  const stop = () => active.current?.stop();
  const start = async () => {
    if (!Recognizer) return;
    setProblem(undefined);
    const recognition = new Recognizer();
    active.current = recognition;
    // The built-in composer reads English. Models read anything.
    recognition.lang = language();
    recognition.interimResults = true;
    if (await staysOnDevice()) recognition.processLocally = true;
    let heard = '';
    recognition.onresult = ({ results }) => {
      heard = Array.from(results, (result) => result[0]?.transcript ?? '')
        .join(' ')
        .trim();
      latest.current(heard, false);
    };
    recognition.onerror = ({ error }) => setProblem(PROBLEMS[error]);
    recognition.onend = () => {
      active.current = undefined;
      setListening(false);
      studio.player.duck(false);
      if (heard) latest.current(heard, true);
    };
    try {
      recognition.start();
      setListening(true);
      studio.player.duck(true);
    } catch {
      setProblem('Speech recognition could not start.');
    }
  };
  useEffect(
    () => () => {
      active.current?.abort();
      studio.player.duck(false);
    },
    [],
  );
  return { listening, problem, start, stop };
}
