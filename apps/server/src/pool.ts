import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { ModelError } from '@tonestrata/core/models';
import type { JobName, Jobs, Reply } from './render.worker.ts';

/** The caller asked for something that cannot be done. Its message is safe to show. */
export class RequestError extends Error {}
export class BusyError extends Error {}

/** What to tell a person when something fails, if the failure has words meant for them. */
export function problemFor(error: unknown): string | undefined {
  return error instanceof BusyError || error instanceof RequestError || error instanceof ModelError
    ? error.message
    : undefined;
}

interface Task {
  name: JobName;
  input: unknown;
  resolve: (output: never) => void;
  reject: (error: Error) => void;
}

const MAX_WAITING = 24;
const TIME_LIMIT_MS = 120_000;

/** From source, a worker thread needs tsx registered first; the built server has plain JavaScript beside it. */
function startWorker(): Worker {
  if (!import.meta.url.endsWith('.ts')) return new Worker(new URL('./render.worker.js', import.meta.url));
  const file = JSON.stringify(new URL('./render.worker.ts', import.meta.url).href);
  return new Worker(`import('tsx/esm/api').then(({ register }) => { register(); return import(${file}); })`, {
    eval: true,
  });
}

/**
 * Renders away from the web server's thread. A pattern from a stranger's link can be slow by design, so a job that
 * overruns is stopped by ending its thread.
 */
export class RenderPool {
  private readonly size: number;
  private readonly idle: Worker[] = [];
  private readonly waiting: Task[] = [];
  /** What each thread is doing, if anything. */
  private readonly workers = new Map<Worker, { task: Task; timer: NodeJS.Timeout } | undefined>();
  private closed = false;
  private readonly timeLimit: number;

  /** `timeLimit` is in milliseconds. People waiting for their own computer can allow far more than a server should. */
  constructor(options: { size?: number; timeLimit?: number } = {}) {
    this.size = options.size ?? Math.max(1, Math.min(4, availableParallelism() - 1));
    this.timeLimit = options.timeLimit ?? TIME_LIMIT_MS;
  }

  run<Name extends JobName>(name: Name, input: Jobs[Name]['input']): Promise<Jobs[Name]['output']> {
    if (this.closed) return Promise.reject(new BusyError('The server is stopping.'));
    if (this.waiting.length >= MAX_WAITING)
      return Promise.reject(new BusyError('Too much is being rendered right now. Try again in a minute.'));
    return new Promise((resolve, reject) => {
      this.waiting.push({ name, input, resolve: resolve as Task['resolve'], reject });
      this.next();
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    const stopping = new BusyError('The server is stopping.');
    for (const task of this.waiting.splice(0)) task.reject(stopping);
    await Promise.all([...this.workers.keys()].map((worker) => this.discard(worker, stopping)));
  }

  private next(): void {
    if (this.waiting.length === 0) return;
    const worker = this.idle.pop() ?? (this.workers.size < this.size ? this.add() : undefined);
    const task = worker && this.waiting.shift();
    if (worker && task) this.give(worker, task);
  }

  private add(): Worker {
    const worker = startWorker();
    this.workers.set(worker, undefined);
    worker.on('message', (reply: Reply) => this.finish(worker, reply));
    worker.on('error', (error: Error) => void this.discard(worker, error));
    worker.on('exit', () => void this.discard(worker, new Error('The render thread stopped.')));
    return worker;
  }

  private give(worker: Worker, task: Task): void {
    const tooLong = new RequestError(
      'This took too long to render. Try a shorter length or a simpler pattern.',
    );
    const timer = setTimeout(() => void this.discard(worker, tooLong), this.timeLimit);
    this.workers.set(worker, { task, timer });
    worker.ref();
    worker.postMessage({ name: task.name, input: task.input });
  }

  private finish(worker: Worker, reply: Reply): void {
    const job = this.workers.get(worker);
    if (!job) return;
    clearTimeout(job.timer);
    this.workers.set(worker, undefined);
    // Do not hold the process open for an idle thread: commands should exit when done.
    worker.unref();
    this.idle.push(worker);
    if (reply.ok) job.task.resolve(reply.output as never);
    else job.task.reject(reply.expected ? new RequestError(reply.message) : new Error(reply.message));
    this.next();
  }

  /** Ends a thread and whatever it was doing. Another starts when there is work. */
  private async discard(worker: Worker, reason: Error): Promise<void> {
    if (!this.workers.has(worker)) return;
    const job = this.workers.get(worker);
    this.workers.delete(worker);
    const position = this.idle.indexOf(worker);
    if (position >= 0) this.idle.splice(position, 1);
    clearTimeout(job?.timer);
    job?.task.reject(reason);
    this.next();
    await worker.terminate();
  }
}
