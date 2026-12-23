import { ModelError } from '@tonestrata/core/models';
import { PictureError } from '@tonestrata/core/picture';

/** The caller asked for something that cannot be done. Its message is safe to show. */
export class RequestError extends Error {}
export class BusyError extends Error {}

/** What to tell a person when something fails, if the failure has words meant for them. */
export function problemFor(error: unknown): string | undefined {
  return error instanceof BusyError ||
    error instanceof RequestError ||
    error instanceof ModelError ||
    error instanceof PictureError
    ? error.message
    : undefined;
}
