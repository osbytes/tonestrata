import { describe, expect, it } from 'vitest';
import {
  DECIBELS,
  DURATION,
  EVOLVE,
  HERTZ,
  PAN,
  PERCENT,
  readValue,
  SPEED,
  TEMPO,
  TIMER,
  type Unit,
} from '../src/studio/units.ts';

const read = (unit: Unit, text: string, current = 0, min = -1e6, max = 1e6) =>
  readValue(unit, text, current, min, max);

describe('typing a slider value', () => {
  it.each<[string, Unit, string, number | undefined]>([
    ['a percentage', PERCENT, '42', 0.42],
    ['a percentage with its sign', PERCENT, ' 42 % ', 0.42],
    ['nonsense', PERCENT, 'loud', undefined],
    ['nothing', PERCENT, '', undefined],
    ['a decimal comma', HERTZ, '7,83', 7.83],
    ['a thousands comma', HERTZ, '1,000 Hz', 1000],
    ['kilohertz', HERTZ, '0.4 kHz', 400],
    ['a tempo', TEMPO, '92.5 bpm', 92.5],
    ['a speed', SPEED, '1.25x', 1.25],
    ['decibels', DECIBELS, '−6', -6],
    ['left', PAN, '30 left', -0.3],
    ['right, briefly', PAN, '30R', 0.3],
    ['a negative side', PAN, '-30', -0.3],
    ['the middle', PAN, 'center', 0],
    ['an evolving scene', EVOLVE, 'Evolving 70%', 0.7],
    ['a steady scene', EVOLVE, 'steady', 0],
    ['a timer in hours', TIMER, '1 h 30 min', 90],
    ['a timer like a clock', TIMER, '1:30', 90],
    ['no timer', TIMER, 'never', 0],
    ['seconds', DURATION, '45', 45],
    ['minutes', DURATION, '1.5 min', 90],
    ['minutes and seconds', DURATION, '1:30', 90],
  ])('reads %s', (_name, unit, text, value) => {
    expect(read(unit, text)).toBe(value);
  });

  it('takes a bare number in the unit on show', () => {
    expect(read(DURATION, '3', 90)).toBe(180);
    expect(read(DURATION, '3', 30)).toBe(3);
  });

  it('keeps to the range', () => {
    expect(read(PERCENT, '400', 0, 0, 1)).toBe(1);
    expect(read(TEMPO, '3', 80, 20, 240)).toBe(20);
  });

  it('reads back what it shows', () => {
    const shown: [Unit, number[]][] = [
      [PERCENT, [0, 0.07, 0.29, 1, 2]],
      [PAN, [-1, -0.29, 0, 0.57, 1]],
      [EVOLVE, [0, 0.2, 0.57, 1]],
      [SPEED, [0.5, 1, 1.37]],
      [HERTZ, [0.5, 7.83, 1000]],
      [DURATION, [0, 5, 59, 60, 90, 600]],
      [TIMER, [0, 5, 45.5, 1440]],
      [DECIBELS, [-18, 0, 3]],
    ];
    for (const [unit, values] of shown)
      for (const value of values) expect(read(unit, unit.format(value), value)).toBe(value);
  });
});
