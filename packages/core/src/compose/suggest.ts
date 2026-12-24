import { capitalize, type Layer, layerLabel, type Scene } from '../scene.ts';
import { variantsOf } from '../variants.ts';

const STARTERS = [
  'Rain on a tin roof with distant thunder',
  'Lo-fi beats in D minor at 74 bpm',
  '12 bar blues in E, no melody',
  'Spaceship hum to sleep, 45 minutes',
  'ii-V-I in Bb, swung, on rhodes',
  'Something for a rainy Sunday',
];

const nameOf = (layer: Layer) => layerLabel(layer).toLowerCase();

/**
 * Things to say next about this scene, each of which the built-in composer understands. `turn` moves through them, so
 * that the same ones are not offered again and again.
 */
export function suggestionsFor(scene: Scene, turn = 0, count = 5): string[] {
  const heard = scene.layers.filter((layer) => !layer.mute);
  if (heard.length === 0) return STARTERS;
  // A beat's name is a frequency, which nobody says.
  const byLevel = heard.filter((layer) => layer.kind !== 'beat').sort((a, b) => a.level - b.level);
  const softest = byLevel[0];
  const loudest = byLevel.at(-1);
  const music = scene.layers.filter((layer) => layer.kind === 'pattern');
  const drums = music.find((layer) => /drum/i.test(layer.name));
  const has = (sound: string) =>
    scene.layers.some((layer) => layer.kind === 'texture' && layer.sound === sound);
  const more = (['rain', 'birds', 'fire', 'wind', 'owls', 'ocean'] as const).filter((sound) => !has(sound));

  const plain = heard.find((layer) => layer.kind === 'texture' && !layer.variant);
  const kinds = plain?.kind === 'texture' ? variantsOf(plain.sound).slice(1) : [];
  const kind = kinds[turn % kinds.length];

  // Alternates between changing what is there and adding to it, so any few in a row are varied.
  const ideas = [
    byLevel.length > 1 && softest && softest.level < 0.85 && `Bring the ${nameOf(softest)} closer`,
    'Warmer',
    plain && kind && `Change the ${nameOf(plain)} to ${kind.short.toLowerCase()}`,
    music.length === 0 ? 'Add soft piano' : !drums && 'Give it a beat',
    drums && 'Drop the drums',
    byLevel.length > 1 && loudest && loudest.level > 0.2 && `Move the ${nameOf(loudest)} further away`,
    scene.evolve === 0 && 'Make it evolve',
    music.length > 0 && scene.bpm > 40 && 'Slower',
    more[0] && `Add ${more[0]}`,
    'Brighter',
    scene.session.minutes === 0 && 'Stop after 30 minutes',
    music.length > 0 && 'Up a fourth',
    'Make it sound like an old radio',
    byLevel.length > 2 && loudest && `Only the ${nameOf(loudest)}`,
    more[1] && `Add distant ${more[1]}`,
    'Too much bass',
    scene.master.space < 0.8 && 'More reverb',
  ].filter((idea): idea is string => Boolean(idea));
  const start = (turn * count) % ideas.length;
  return [...new Set([...ideas.slice(start), ...ideas.slice(0, start)])].slice(0, count).map(capitalize);
}
