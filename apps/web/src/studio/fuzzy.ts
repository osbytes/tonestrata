import Fuse from 'fuse.js';

export interface Option<T extends string = string> {
  value: T;
  label: string;
  /** Shown beside the label, and searched too. */
  hint?: string;
  group?: string;
}

/**
 * Options that match every word, best first, forgiving typos. Each word is looked up on its own, so "rain tin" finds
 * "Tin roof rain".
 */
export function fuzzySearch<T extends string>(options: readonly Option<T>[], query: string): Option<T>[] {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...options];
  const fuse = new Fuse(options, {
    keys: [
      { name: 'label', weight: 3 },
      { name: 'hint', weight: 1 },
      { name: 'group', weight: 1 },
    ],
    threshold: 0.35,
    ignoreLocation: true,
    ignoreDiacritics: true,
    includeScore: true,
  });
  const totals = new Map<number, { score: number; words: number }>();
  for (const word of words)
    for (const { refIndex, score = 0 } of fuse.search(word)) {
      const total = totals.get(refIndex) ?? { score: 0, words: 0 };
      totals.set(refIndex, { score: total.score + score, words: total.words + 1 });
    }
  const startsAt = (index: number) =>
    options[index]!.label.toLowerCase().startsWith(words[0]!.toLowerCase()) ? 0 : 1;
  return [...totals]
    .filter(([, total]) => total.words === words.length)
    .sort(([a, one], [b, two]) => startsAt(a) - startsAt(b) || one.score - two.score || a - b)
    .map(([index]) => options[index]!);
}
