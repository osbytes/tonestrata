import { fileName } from '@tonestrata/core/exporters/names';
import { BusyError } from './errors.ts';
import type { JobName, Jobs, Renderer } from './renderer.ts';

/** Answers at once with a few bytes, and remembers what it was asked. */
export class FakeRenderer implements Renderer {
  readonly jobs: { name: JobName; input: unknown }[] = [];
  /** Set to make every job fail this way. */
  failure: Error | undefined;
  private closed = false;

  async run<Name extends JobName>(name: Name, input: Jobs[Name]['input']): Promise<Jobs[Name]['output']> {
    if (this.closed) throw new BusyError('The server is stopping.');
    this.jobs.push({ name, input });
    if (this.failure) throw this.failure;
    const answers: { [Job in JobName]: (input: Jobs[Job]['input']) => Jobs[Job]['output'] } = {
      export: ({ scene, format }) => ({
        name: `${fileName(scene.title)}.${format}`,
        mime: format === 'mp3' ? 'audio/mpeg' : 'application/octet-stream',
        bytes: new TextEncoder().encode(`${format} of ${scene.title}`),
      }),
      level: ({ scene }) => scene,
      importText: () => {
        throw new Error('The fake cannot import.');
      },
      importFile: () => {
        throw new Error('The fake cannot import.');
      },
    };
    return answers[name](input);
  }

  waiting(): number {
    return 0;
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}
