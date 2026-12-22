import { describe, expect, it } from 'vitest';
import { interpret, PatternError } from '../src/strudel/interpret.ts';

const count = (code: string) => interpret(code).pattern.queryArc(0, 4).length;

describe('pattern interpreter', () => {
  it.each([
    ['s("bd*2, hh*4")', 24],
    ['note("<c e g>").fast(2)', 8],
    ['n("0 2 4").scale("C:minor").s("piano").every(2, x => x.rev())', 12],
    ['const a = "c3 e3"\nnote(a).slow(2)', 4],
    ['$: s("bd")\n_$: s("hh*8")\n$: s("sd")', 8],
  ])('plays %s', (code, events) => {
    expect(count(code)).toBe(events);
  });

  it('reads the tempo', () => {
    expect(interpret('setcpm(90/4)\ns("bd")').cyclesPerMinute).toBe(22.5);
    expect(interpret('setcps(0.5)\ns("bd")').cyclesPerMinute).toBe(30);
  });

  it.each([
    'fetch("https://example.com")',
    's("bd").constructor("return globalThis")()',
    's("bd")["constructor"]',
    's("bd").__proto__',
    '({ __proto__: s })',
    'import("node:fs")',
    'globalThis.process',
    'process.exit()',
    'new Function("return 1")()',
    'eval("1")',
    's("bd").withValue(x => x)',
    's("bd*9999999")',
    's("bd").fast(1e9)',
    'while (true) {}',
    '(() => { for (;;) {} })()',
    '`${s}`',
    's("bd").then',
    'window.location = "x"',
  ])('refuses %s', (code) => {
    expect(() => count(code)).toThrow(PatternError);
  });

  it('points at the mistake', () => {
    try {
      interpret('note("c3").sparkle()');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(PatternError);
      expect((error as PatternError).position).toBe(11);
      expect((error as PatternError).message).toMatch(/sparkle/);
    }
  });
});
