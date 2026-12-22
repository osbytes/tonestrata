import type { CheckReply } from './check.worker.ts';

const GIVE_UP_AFTER_MS = 2500;

interface Check {
  code: string;
  finish: (problem?: CheckReply['problem']) => void;
}

let worker: Worker | undefined;
/** The worker says when it has loaded. Waiting for a slow connection is not the pattern's fault. */
let ready = false;
let current: Check | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Checks a pattern off the page, so code that never ends cannot freeze the editor. A newer check replaces one still
 * running, which then finds nothing.
 */
export function checkPattern(code: string): Promise<CheckReply['problem']> {
  if (current) {
    // The worker may be stuck on the old code.
    if (ready) stop();
    current?.finish();
  }
  return new Promise((resolve) => {
    current = { code, finish: resolve };
    if (!worker) load();
    else if (ready) send();
  });
}

function load(): void {
  worker = new Worker(new URL('./check.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<CheckReply>) => {
    if (data.type === 'ready') {
      ready = true;
      if (current) send();
    } else settle(data.problem);
  };
  worker.onerror = () => {
    stop();
    settle();
  };
}

function send(): void {
  timer = setTimeout(() => {
    stop();
    settle({ message: 'This pattern takes too long to work out.' });
  }, GIVE_UP_AFTER_MS);
  worker!.postMessage(current!.code);
}

function settle(problem?: CheckReply['problem']): void {
  clearTimeout(timer);
  const check = current;
  current = undefined;
  check?.finish(problem);
}

function stop(): void {
  clearTimeout(timer);
  worker?.terminate();
  worker = undefined;
  ready = false;
}
