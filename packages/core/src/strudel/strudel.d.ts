declare module '@strudel/core' {
  // Strudel ships no types. `interpret.ts` narrows everything it takes from here.
  export class Pattern {
    queryArc(
      begin: number,
      end: number,
      controls?: Record<string, unknown>,
    ): import('./interpret.ts').StrudelHap[];
  }
  export function reify(value: unknown): unknown;
  export function stack(...patterns: unknown[]): import('./interpret.ts').StrudelPattern;
  export function hash2code(hash: string): string;
  export function code2hash(code: string): string;
}
declare module '@strudel/mini' {
  export function mini(text: string): unknown;
}
declare module '@strudel/tonal';
