/** How a slider's value is written, and how what someone types is read back. */
export interface Unit {
  format: (value: number) => string;
  /** `current` is the value before typing. Undefined when the text means nothing. */
  parse: (text: string, current: number) => number | undefined;
  /** Phones show this keyboard. The number pad often lacks a minus sign, a colon and letters. */
  keyboard: 'decimal' | 'text';
}

/** The first number in a text. Reads "7,5" as well as "7.5", and "1,000" as a thousand. */
function readNumber(text: string): number | undefined {
  const plain = text.replace(/[−–]/g, '-').replace(/([1-9]\d{0,2}),(\d{3})(?!\d)/, '$1$2');
  const found = /-?(?:\d+(?:[.,]\d*)?|[.,]\d+)/.exec(plain);
  return found ? Number(found[0].replace(',', '.')) : undefined;
}

/** `zero` is what nought is called, such as "Never". */
function plain(suffix: string, { zero, scale = 1, digits }: PlainOptions = {}): Unit {
  return {
    format: (value) => {
      if (value === 0 && zero) return zero;
      const shown = value * scale;
      return `${digits === undefined ? shown : shown.toFixed(digits)}${suffix}`;
    },
    parse: (text) => {
      if (zero && text.trim().toLowerCase() === zero.toLowerCase()) return 0;
      const number = readNumber(text);
      return number === undefined ? undefined : number / scale;
    },
    keyboard: 'decimal',
  };
}

interface PlainOptions {
  zero?: string;
  scale?: number;
  digits?: number;
}

export const PERCENT = plain('%', { scale: 100, digits: 0 });
export const percent = PERCENT.format;
export const TEMPO = plain(' BPM');
export const SPEED = plain('×', { digits: 2 });
/** For the narrow columns of the octave sliders, where the heading names the unit. */
export const BARE_PERCENT = plain('', { scale: 100, digits: 0 });
export const DECIBELS: Unit = { ...plain(''), keyboard: 'text' };

export const HERTZ: Unit = {
  ...plain(' Hz'),
  parse: (text) => {
    const number = readNumber(text);
    return number === undefined ? undefined : /\dk|k\s*hz/i.test(text) ? number * 1000 : number;
  },
};

export const PAN: Unit = {
  format: (value) =>
    Math.abs(value) < 0.01
      ? 'Centre'
      : `${Math.round(Math.abs(value) * 100)}% ${value < 0 ? 'left' : 'right'}`,
  parse: (text) => {
    if (/^\s*(c|cent(re|er)|middle)\s*$/i.test(text)) return 0;
    const number = readNumber(text);
    if (number === undefined) return undefined;
    if (/l(eft)?\s*$/i.test(text)) return -Math.abs(number) / 100;
    return number / 100;
  },
  keyboard: 'text',
};

export const EVOLVE: Unit = {
  ...plain('', { zero: 'Steady', scale: 100 }),
  format: (value) =>
    value === 0
      ? 'Steady'
      : `${value < 0.35 ? 'A little' : value < 0.7 ? 'Evolving' : 'Wandering'} ${percent(value)}`,
};

const SECONDS_IN = { h: 3600, m: 60, s: 1 };

/** Reads "90 s", "1.5 min", "1 h 30 min" and "1:30". A bare number is in `bare`, the unit on show. */
function readSeconds(text: string, bare: keyof typeof SECONDS_IN, colon: number): number | undefined {
  const clock = /^\s*(\d+):(\d{1,2})\s*$/.exec(text);
  if (clock) return (Number(clock[1]) * 60 + Number(clock[2])) * colon;
  const parts = [...text.matchAll(/(\d+(?:[.,]\d+)?|[.,]\d+)\s*(h|m|s)/gi)];
  if (parts.length > 0)
    return parts.reduce(
      (sum, [, number, unit]) =>
        sum + readNumber(number!)! * SECONDS_IN[unit!.toLowerCase() as keyof typeof SECONDS_IN],
      0,
    );
  const number = readNumber(text);
  return number === undefined ? undefined : number * SECONDS_IN[bare];
}

/** Held in seconds. */
export const DURATION: Unit = {
  format: (value) => (value >= 60 ? `${Math.round(value / 6) / 10} min` : `${value} s`),
  parse: (text, current) => readSeconds(text, current >= 60 ? 'm' : 's', 1),
  keyboard: 'text',
};

/** Held in minutes, where nought means it never happens. */
export const TIMER: Unit = {
  format: (value) => (value === 0 ? 'Never' : `${value} min`),
  parse: (text) => {
    if (/^\s*(never|off|none)\s*$/i.test(text)) return 0;
    const seconds = readSeconds(text, 'm', 60);
    return seconds === undefined ? undefined : seconds / 60;
  },
  keyboard: 'text',
};

/** What typing leaves behind: in range, and without the tail that dividing adds. */
export function readValue(
  unit: Unit,
  text: string,
  current: number,
  min: number,
  max: number,
): number | undefined {
  const value = unit.parse(text, current);
  if (value === undefined || !Number.isFinite(value)) return undefined;
  return tidy(value, min, max);
}

export function tidy(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
}
