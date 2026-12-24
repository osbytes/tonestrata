import type { Scene, Texture, TextureLayer } from '../../scene.ts';
import { Frogs, Gulls, Owls } from '../animals.ts';
import type { TextureModel } from '../texture-model.ts';
import { Canines, EveningCicadas, OneBird, PurrOf, SeaCalls, SteadyCicadas, Trills } from './animals.ts';
import { Belfry, Chiming, Clocks, Drums, Hearts, Machines, OldSound, Struck } from './home.ts';
import { Boats, Cabins, Keyboards, Roads, Trains, Voices, Walking } from './travel.ts';
import {
  Below,
  DripsInto,
  Flow,
  Hearths,
  RainOn,
  Rustle,
  Shore,
  Thunderstorm,
  WindThrough,
} from './weather.ts';

export type Model = new (sampleRate: number, seed: number, layer: TextureLayer, scene: Scene) => TextureModel;

/** What makes each sound when a kind of it is asked for. The usual kinds are in textures.ts. */
const KIND_MODELS: Record<Texture, Model> = {
  rain: RainOn,
  ocean: Shore,
  wind: WindThrough,
  leaves: Rustle,
  stream: Flow,
  underwater: Below,
  thunder: Thunderstorm,
  fire: Hearths,
  birds: OneBird,
  crickets: Trills,
  cafe: Voices,
  traffic: Roads,
  train: Trains,
  cabin: Cabins,
  fan: Machines,
  vinyl: OldSound,
  clock: Clocks,
  heartbeat: Hearts,
  purr: PurrOf,
  bowls: Struck,
  chimes: Chiming,
  owls: Owls,
  frogs: Frogs,
  gulls: Gulls,
  cicadas: SteadyCicadas,
  wolves: Canines,
  whales: SeaCalls,
  drips: DripsInto,
  'washing machine': Drums,
  typing: Keyboards,
  footsteps: Walking,
  'church bells': Belfry,
  ship: Boats,
};

export function kindModel({ sound, variant }: TextureLayer): Model {
  return sound === 'cicadas' && variant === 'evening' ? EveningCicadas : KIND_MODELS[sound];
}
