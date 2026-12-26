import { Scene } from '@tonestrata/core/scene';
import { decodeScene, encodeScene } from '@tonestrata/core/share';
import { describe, expect, it } from 'vitest';
import { freeTitle, replaceSaved, SavedLinks, sameScene } from '../src/studio/savedLinks.ts';

const scene = (title: string) => Scene.parse({ title });

describe('which saved scene is open', () => {
  it('follows edits, and updates reach the steps before', () => {
    const links = new SavedLinks();
    const [opened, edited] = [scene('Attic'), scene('Attic, windy')];
    links.set(opened, 'a');
    links.carry(opened, edited);
    links.moved('a', 'b');
    expect([links.get(opened), links.get(edited)]).toEqual(['b', 'b']);
  });

  it('reaches the steps before a first save', () => {
    const links = new SavedLinks();
    const [opened, edited] = [scene('Cabin'), scene('My cabin')];
    links.set(opened, undefined);
    links.carry(opened, edited);
    links.assign(edited, 'a');
    expect(links.get(opened)).toBe('a');
  });

  it('does not reach a scene opened afterwards', () => {
    const links = new SavedLinks();
    const [saved, preset] = [scene('Attic'), scene('Cabin')];
    links.set(saved, 'a');
    links.set(preset, undefined);
    links.carry(saved, preset);
    links.moved('a', 'b');
    expect(links.get(preset)).toBeUndefined();
  });
});

describe('the list of saved scenes', () => {
  it('keeps the place of what is replaced, and nothing twice', () => {
    expect(replaceSaved(['a', 'b', 'c'], 'b', 'x')).toEqual(['a', 'x', 'c']);
    expect(replaceSaved(['a', 'b', 'c'], 'c', 'a')).toEqual(['b', 'a']);
  });

  it('numbers a title that is taken', () => {
    expect(freeTitle('Attic', new Set())).toBe('Attic');
    expect(freeTitle('Attic', new Set(['Attic', 'Attic 2']))).toBe('Attic 3');
    expect(freeTitle('Attic 2', new Set(['Attic', 'Attic 2']))).toBe('Attic 3');
    const long = 'x'.repeat(80);
    expect(freeTitle(long, new Set([long]))).toHaveLength(80);
  });

  it('sees no change in what saving rounds away', () => {
    const one = Scene.parse({ evolve: 0.12345 });
    expect(sameScene(one, decodeScene(encodeScene(one)))).toBe(true);
    expect(sameScene(one, { ...one, evolve: 0.2 })).toBe(false);
  });
});
