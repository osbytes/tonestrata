/** Other ways to say the same thing, turned into the plain words the composer reads. Order matters. */
const REWRITES: readonly (readonly [RegExp, string])[] = [
  // Time
  [/\bhalf an? hour\b|\bhalf[\s-]hour\b/gi, '30 minutes'],
  [/\b(?:an|one|1) hour and a half\b|\bone and a half hours\b/gi, '90 minutes'],
  [/\b(\d+) hours? and a half\b/gi, '$1.5 hours'],
  [/\b(\d+)\s*h\b(?!\s*\d)/gi, '$1 hours'],
  // Keys
  [/\b([a-g])[\s-]sharp\b/gi, '$1#'],
  [/\b([a-g])[\s-]flat\b/gi, '$1b'],
  // Faster and slower
  [/\bslow(?:\s+it|\s+this|\s+things)?\s+down\b/gi, 'slower'],
  [/\bspeed(?:\s+it|\s+this|\s+things)?\s+up\b/gi, 'faster'],
  // Leaving things out
  [/\bi\s+(?:don['’]?t|do\s+not)\s+(?:like|want|need)\s+([^,.;]+)[,.;]/gi, 'remove $1 then '],
  [/\b(?:don['’]?t|do\s+not)\s+(?:like|want|need)\b|\bi\s+hate\b/gi, 'remove'],
  [/\b(?:get\s+rid\s+of|take\s+(?:out|away)|cut\s+out|(?:turn|switch)\s+off)\b/gi, 'remove'],
  [/\b(?:turn|switch|take)\s+([\w ]{1,30}?)\s+(?:off|out)\b/gi, 'remove $1 then '],
  [/\bstop\b(?!\s+(?:after|in|at)\b)/gi, 'remove'],
  // Louder and quieter
  [/\b(?:turn|bring)\s+down\b/gi, 'less'],
  [/\b(?:turn|bring|crank)\s+up\b/gi, 'more'],
  [/\b(?:turn|bring)\s+([\w ]{1,30}?)\s+down\b/gi, 'less $1 then '],
  [/\b(?:turn|bring|crank)\s+([\w ]{1,30}?)\s+up\b/gi, 'more $1 then '],
  // New chords for the same part, not a part to take out
  [
    /\b(?:[Cc]hange|[Rr]eplace|[Ss]wap)\s+(?:the\s+)?(?:chords?|chord progression|harmony)\s+(?:to|with|for)\s+(?=[A-G][#b]?(?:m|M|dim|aug|sus|add|[\d^\s]))/g,
    '',
  ],
  // One thing for another
  [
    /^(?:use |put |play |try |have )?([\w -]{2,40}?) (?:instead of|rather than|in place of) (?:the |an? )?([\w -]{2,40})$/gi,
    'remove $2 then add $1',
  ],
  [/\b(?:replace|swap|exchange)\s+([\w ]{1,40}?)\s+(?:with|for|by)\s+/gi, 'remove $1 then add '],
  [
    /\bchange\s+(?!(?:the\s+)?(?:key|tempo|bpm|scale)\b)([\w ]{1,40}?)\s+(?:to|into)\s+/gi,
    'remove $1 then add ',
  ],
  // The person plays the lead themselves.
  [
    /\b((?:backing|jam)\s+tracks?)\s+(?:for|to)\s+(?:an?\s+|my\s+|some\s+)?(?:(?:guitar|sax|saxophone|piano|violin|flute|trumpet|harmonica|vocals?|singing)(?:\s+(?:solos?|soloing|practice|improv\w*))?|solos?|soloing|improv\w*|solo\s+over)\b/gi,
    '$1 without melody then ',
  ],
];

export function plainWords(text: string): string {
  return REWRITES.reduce((result, [pattern, plain]) => result.replace(pattern, plain), text).replace(
    /\b(\d+)\s*(?:h|hours?)\s*(?:and\s+)?(\d{1,2})\s*(?:m|mins?|minutes?)?\b/gi,
    (_all, hours, minutes) => `${Number(hours) * 60 + Number(minutes)} minutes`,
  );
}
