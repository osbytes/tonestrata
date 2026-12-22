import { plainWishes } from './plain.ts';

const SURPRISES = [
  'Rain on a tent with distant thunder and owls',
  'Lo-fi beats in F minor at 76 bpm with rain',
  'Whales in the deep sea with a glass drone',
  'Slow piano waltz with a crackling fire',
  'Bossa nova in a cafe',
  'Singing bowls and wind chimes in a temple',
  'Synthwave in A minor with city traffic',
  'Night train with soft rain and vibraphone',
  'Harbor at dawn with church bells',
  'Ambient music in D lydian with a stream',
  'Jazz trio in Bb with vinyl crackle',
  'Frogs and crickets by a pond with a kalimba',
] as const;

const NO_IDEA =
  /^(?:(?:just|please|ok|okay|well|umm?|uh|hmm)[, ]+)*(?:(?:play|make|give|show|find|do)(?: me| us)? )?(?:surprise me|surprise|(?:something |anything |a )?random(?: scene| sound| one)?|anything(?: (?:nice|good|cool|you (?:like|want)))?|something(?: (?:nice|good|cool|new|different|else|fun))?|whatever(?: you (?:like|want))?|(?:i )?(?:don't|do not) (?:know|care|mind)(?: what i want)?|idk|dunno|not sure|you (?:choose|pick|decide)|i'm feeling lucky|inspire me)(?:[, ]+(?:surprise me|you (?:choose|pick|decide)|anything|whatever|please))*[.!? ]*$/i;

export const wantsSurprise = (text: string): boolean => NO_IDEA.test(plainWishes(text));

/** A description to compose for somebody with nothing in mind. `seed` chooses it. */
export function surpriseFor(text: string, seed: number): string | undefined {
  return wantsSurprise(text) ? SURPRISES[seed % SURPRISES.length] : undefined;
}
