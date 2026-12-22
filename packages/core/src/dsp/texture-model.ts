import { gentleSteps, midiToFrequency, rootToPitchClass } from '../music.ts';
import type { Scene, TextureLayer } from '../scene.ts';
import { BLOCK, Random } from './primitives.ts';

/**
 * Procedural sound textures. Nothing here is a recording: each one models how the real sound is made, which is
 * why a whole scene fits in a link. Every texture reads the same three controls:
 * density (how much happens), tone (dark to bright) and motion (how much it moves).
 */
export abstract class TextureModel {
  protected random: Random;
  protected seconds: number;
  constructor(
    protected sampleRate: number,
    seed: number,
    protected layer: TextureLayer,
    protected scene: Scene,
  ) {
    this.random = new Random(seed);
    this.seconds = BLOCK / sampleRate;
  }
  update(layer: TextureLayer, scene: Scene): void {
    this.layer = layer;
    this.scene = scene;
  }
  abstract render(left: Float32Array, right: Float32Array): void;

  /** How many events of a random process fall in this block. */
  protected arrivals(perSecond: number): number {
    const expected = perSecond * this.seconds;
    let count = Math.floor(expected);
    if (this.random.next() < expected - count) count++;
    return count;
  }
  protected jitter(): number {
    return this.random.next() * this.seconds;
  }
  /** A frequency from the scene's key, for tuned textures. */
  protected scaleNote(lowOctave: number, octaves: number): number {
    const steps = gentleSteps(this.scene.scale);
    const step = this.random.pick(steps);
    const octave = lowOctave + Math.floor(this.random.next() * octaves);
    return midiToFrequency(12 * (octave + 1) + rootToPitchClass(this.scene.root) + step);
  }
}
