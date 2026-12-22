import type * as z from 'zod';

/** Reads a saved value, or the fallback when it is missing, damaged or storage is off. */
export function load<T>(key: string, schema: z.ZodType<T>, fallback: T, storage?: Storage): T {
  try {
    const from = storage ?? localStorage;
    // The app was first called Strata, and people's scenes are still under that name.
    const text = from.getItem(key) ?? from.getItem(key.replace(/^tone/, ''));
    const parsed = text === null ? undefined : schema.safeParse(JSON.parse(text));
    return parsed?.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

/** False when the browser refused, which happens in private windows and when space runs out. */
export function save(key: string, value: unknown, storage?: Storage): boolean {
  try {
    (storage ?? localStorage).setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
