import type { Log } from './observe/log.ts';

/** Work that goes on after a request is answered. Failures reach the log, and a stopping server waits for it. */
export class Background {
  private readonly running = new Set<Promise<void>>();
  private readonly log: Log;

  constructor(log: Log) {
    this.log = log;
  }

  start(name: string, work: () => Promise<unknown>): void {
    const task: Promise<void> = work()
      .then(() => undefined)
      .catch((err) => this.log.error({ err, task: name }, 'background work failed'))
      .finally(() => this.running.delete(task));
    this.running.add(task);
  }

  async settled(): Promise<void> {
    while (this.running.size > 0) await Promise.all(this.running);
  }
}
