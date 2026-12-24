import { existingChords as chordsOf, partFor } from '@tonestrata/core/compose/compose';
import { PARTS, strudelScale } from '@tonestrata/core/compose/genres';
import { layerColor, thickness } from '@tonestrata/core/cover';
import { CATEGORIES, PRESETS, type Preset } from '@tonestrata/core/presets';
import {
  capitalize,
  Layer,
  type LayerInput,
  layerLabel,
  NOISE_COLORS,
  type Scene,
  TEXTURE_GROUPS,
  TIMBRES,
} from '@tonestrata/core/scene';
import { aboutLayer, search, searchPresets } from '@tonestrata/core/search';
import { decodeScene } from '@tonestrata/core/share';
import { variantsOf } from '@tonestrata/core/variants';
import { cn } from 'cn';
import { CodeXml, Play, Plus, Square, Trash2 } from 'lucide-react';
import { memo, type ReactNode, useMemo, useState } from 'react';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Toggle } from '@/components/ui/toggle';
import { IconButton } from './fields.tsx';
import { preview, usePreview } from './preview.ts';
import { type Carried, dragSource } from './soundDrag.ts';
import { load, save } from './storage.ts';
import { freeName, sceneOfSound, studio, useStudio } from './store.ts';

const PANEL = 'flex min-h-0 flex-col gap-2';

type Tab = 'scenes' | 'sounds' | 'saved';

/** Kept out of the redraws that every step of a drag causes elsewhere. */
export const Library = memo(function Library({
  tab,
  onTab,
  onPick,
  canDrag,
}: {
  tab: Tab;
  onTab: (tab: Tab) => void;
  onPick: () => void;
  /** Whether the board is in view beside the library, to drag things onto. */
  canDrag: boolean;
}) {
  return (
    <Tabs value={tab} onValueChange={(next) => onTab(next as Tab)} className="min-h-0 flex-1 gap-3">
      <TabsList className="mr-4 w-auto" aria-label="Library">
        <TabsTrigger value="scenes">Scenes</TabsTrigger>
        <TabsTrigger value="sounds">Sounds</TabsTrigger>
        <TabsTrigger value="saved">Saved</TabsTrigger>
      </TabsList>
      <TabsContent value="scenes" className={PANEL}>
        <Scenes onPick={onPick} canDrag={canDrag} />
      </TabsContent>
      <TabsContent value="sounds" className={PANEL}>
        <Sounds onPick={onPick} canDrag={canDrag} />
      </TabsContent>
      <TabsContent value="saved" className={PANEL}>
        <Saved onPick={onPick} canDrag={canDrag} />
      </TabsContent>
    </Tabs>
  );
});

/** One library list. Its group headings stay in view while their items scroll. */
function List({ children }: { children: ReactNode }) {
  return (
    <ScrollArea className="flex-1">
      <div className="pr-4 pb-6">{children}</div>
    </ScrollArea>
  );
}

function GroupHeading({ children }: { children: ReactNode }) {
  return <h3 className="sticky top-0 z-10 -ml-2 bg-background pl-2 pt-3 pb-1 font-semibold">{children}</h3>;
}

/** A small core sample: the scene's strata as plain stripes. */
function Core({ scene }: { scene: Scene }) {
  const shares = thickness(scene.layers);
  return (
    <span className="flex h-14 w-11 flex-none flex-col overflow-hidden rounded-sm" aria-hidden="true">
      {scene.layers.map((layer, index) => (
        <span key={index} style={{ background: layerColor(layer), flexGrow: shares[index] }} />
      ))}
    </span>
  );
}

/**
 * An item that can be clicked or dragged onto the board. The item takes the pointer and lets it through its main
 * button, which is there for the keyboard and screen readers: Firefox does not drag anything by a button.
 */
function LibraryItem({
  sounds,
  canDrag,
  onPick,
  className,
  children,
}: {
  sounds: Carried;
  canDrag: boolean;
  onPick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: keys press the button inside, and its click arrives here
    <li
      className={cn('group relative cursor-pointer rounded-md select-none hover:bg-accent', className)}
      onClick={onPick}
      {...(canDrag && dragSource(sounds))}
    >
      {children}
    </li>
  );
}

/** Plays an item where it is, so that nothing has to be opened to know what it sounds like. */
function Listen({ id, name, scene }: { id: string; name: string; scene: () => Scene }) {
  const playing = usePreview() === id;
  return (
    <IconButton
      className="flex-none text-muted-foreground aria-pressed:text-foreground pointer-fine:w-8"
      icon={playing ? Square : Play}
      label={playing ? `Stop ${name}` : `Listen to ${name}`}
      aria-pressed={playing}
      onClick={(event) => {
        event.stopPropagation();
        preview.toggle(id, scene());
      }}
    />
  );
}

/** Whoever takes what they are listening to wants to go on hearing it. */
const take = (use: () => void) => {
  const heard = preview.getState() !== undefined;
  use();
  if (heard) preview.stop(true);
};

function SceneItem({
  id,
  scene,
  canDrag,
  onOpen,
  onRemove,
}: {
  id: string;
  scene: Scene;
  canDrag: boolean;
  onOpen: () => void;
  onRemove?: () => void;
}) {
  const sounds = { layers: scene.layers, from: scene.title };
  return (
    <LibraryItem
      sounds={sounds}
      canDrag={canDrag}
      onPick={() => take(onOpen)}
      className="-ml-2 flex items-center"
    >
      <button
        type="button"
        className="pointer-events-none flex min-h-17 min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <Core scene={scene} />
        <span className="min-w-0">
          <span className="block leading-tight font-medium">{scene.title}</span>
          {scene.description && (
            <span className="block text-sm leading-snug text-pretty text-muted-foreground">
              {scene.description}
            </span>
          )}
        </span>
      </button>
      {/* Over the core sample, which is as big. The disc keeps the plus readable on any rock. */}
      <IconButton
        className="absolute top-1/2 left-2 h-14 w-11 -translate-y-1/2 rounded-sm opacity-0 group-hover:opacity-100 hover:bg-transparent focus-visible:opacity-100 dark:hover:bg-transparent pointer-coarse:h-14 pointer-coarse:w-11 pointer-coarse:opacity-100 [&_svg]:size-7 [&_svg]:rounded-full [&_svg]:bg-background/85 [&_svg]:p-1 [&_svg]:text-foreground hover:[&_svg]:bg-background"
        icon={Plus}
        label={`Add the sounds of ${scene.title} to this scene`}
        onClick={(event) => {
          event.stopPropagation();
          take(() => studio.addLayers(scene.layers, scene.title));
        }}
      />
      <Listen id={id} name={scene.title} scene={() => scene} />
      {onRemove && (
        <IconButton
          icon={Trash2}
          label={`Delete ${scene.title}`}
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
        />
      )}
    </LibraryItem>
  );
}

function Scenes({ onPick, canDrag }: { onPick: () => void; canDrag: boolean }) {
  const [query, setQuery] = useState('');
  const found = useMemo(() => (query.trim() ? searchPresets(query) : PRESETS), [query]);
  // While searching, the category with the best match comes first.
  const categories = query.trim() ? [...new Set(found.map(({ category }) => category))] : CATEGORIES;
  const open = (preset: Preset) => {
    studio.open(preset.scene, `Opened ${preset.scene.title}`);
    onPick();
  };
  return (
    <>
      <SearchBox label="Search scenes" value={query} onChange={setQuery} />
      <List>
        {found.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            No scene matches “{query}”. Try describing it to the composer instead.
          </p>
        )}
        {categories.map((category) => {
          const items = found.filter((preset) => preset.category === category);
          return (
            <section key={category}>
              <GroupHeading>{category}</GroupHeading>
              <ul>
                {items.map((preset) => (
                  <SceneItem
                    key={preset.id}
                    id={preset.id}
                    scene={preset.scene}
                    canDrag={canDrag}
                    onOpen={() => open(preset)}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </List>
    </>
  );
}

const SOUND_INPUTS: readonly { title: string; items: readonly (readonly [string, LayerInput])[] }[] = [
  ...Object.entries(TEXTURE_GROUPS).map(([title, sounds]) => ({
    title,
    items: sounds.map((sound) => [capitalize(sound), { kind: 'texture', sound }] as const),
  })),
  {
    title: 'Noise',
    items: NOISE_COLORS.map((color) => [capitalize(color), { kind: 'noise', color }] as const),
  },
  {
    title: 'Drones',
    items: TIMBRES.map(
      (timbre) => [capitalize(timbre), { kind: 'drone', timbre, level: 0.5, send: 0.4 }] as const,
    ),
  },
  {
    title: 'Beats',
    items: (
      [
        ['Deep sleep', 2.5],
        ['Meditation', 6],
        ['Calm', 10],
        ['Focus', 16],
        ['Gamma', 40],
      ] as const
    ).map(
      ([name, rate]) =>
        [`${name}, ${rate}\u00a0Hz`, { kind: 'beat', rate, level: 0.4, send: 0, drift: 0 }] as const,
    ),
  },
];

interface SoundItem {
  name: string;
  layer: Layer;
  /** One of the other kinds of a sound, which the list leaves out until it is asked for. */
  isKind?: boolean;
}

export const SOUND_GROUPS: readonly { title: string; items: readonly SoundItem[] }[] = SOUND_INPUTS.map(
  ({ title, items }) => ({
    title,
    items: items.flatMap(([name, input]): SoundItem[] => {
      const layer = Layer.parse(input);
      if (layer.kind !== 'texture') return [{ name, layer }];
      return variantsOf(layer.sound).map(({ id, label }) =>
        id ? { name: label, layer: { ...layer, variant: id }, isKind: true } : { name, layer },
      );
    }),
  }),
);

export const PARTS_GROUP = 'Music';
const randomSeed = () => Math.floor(Math.random() * 0xffffffff);
/** New parts for the open scene, in its key and over its chords. */
export const partsForScene = (scene: Scene, seed = randomSeed()) =>
  PARTS.map((part) => ({ name: capitalize(part), layer: partFor(scene, part, seed) }));

/** Adds a short pattern in the key of the scene, with its name ready to type over. */
export function writePattern(): void {
  const { layers, root, scale } = studio.getState().scene;
  studio.addLayers([
    Layer.parse({
      kind: 'pattern',
      name: freeName('My pattern', layers),
      code: `n("0 2 4 7")\n  .scale("${strudelScale(root, scale)}")\n  .s("piano").gain(.6)`,
    }),
  ]);
  const { selected } = studio.getState();
  if (selected !== undefined) studio.renameLayer(selected);
}

const optionFor = (group: string, { name, layer, isKind }: SoundItem) => ({
  label: name,
  group,
  layer,
  isKind,
  about: aboutLayer(layer, name),
});
const SOUND_OPTIONS = SOUND_GROUPS.flatMap(({ title, items }) => items.map((item) => optionFor(title, item)));

/** Sounds people kept. One saved by a newer version cannot be read, and is left alone. */
export function readKept(payloads: readonly string[]): { payload: string; layer: Layer; scene: Scene }[] {
  return payloads.flatMap((payload) => {
    try {
      const scene = decodeScene(payload);
      return scene.layers[0] ? [{ payload, layer: scene.layers[0], scene }] : [];
    } catch {
      return [];
    }
  });
}

const KINDS_KEY = 'tonestrata.everyKind';
const MINE = 'My sounds';

function Sounds({ onPick, canDrag }: { onPick: () => void; canDrag: boolean }) {
  const { scene, savedSounds } = useStudio();
  const [query, setQuery] = useState('');
  const [everyKind, setEveryKind] = useState(() => load(KINDS_KEY, z.boolean(), false));
  const [seed, setSeed] = useState(randomSeed);
  const { root, scale } = scene;
  // Written again only when the music they have to fit is another.
  const music = JSON.stringify([root, scale, scene.bpm < 66 ? 0 : scene.bpm < 100 ? 1 : 2, chordsOf(scene)]);
  // `music` stands for the parts of the scene that count
  const parts = useMemo(() => partsForScene(scene, seed), [music, seed]);
  const groups = useMemo(() => {
    const options = [
      ...readKept(savedSounds).map(({ layer }) => optionFor(MINE, { name: layerLabel(layer), layer })),
      ...SOUND_OPTIONS.filter(({ isKind }) => everyKind || query.trim() || !isKind),
      ...parts.map((part) => optionFor(PARTS_GROUP, part)),
    ];
    const found = search(options, query);
    // The group with the best match comes first.
    return [...new Set(found.map(({ group }) => group))].map((title) => ({
      title,
      items: found.filter(({ group }) => group === title),
    }));
  }, [query, everyKind, parts, savedSounds]);
  return (
    <>
      <SearchBox label="Search sounds" value={query} onChange={setQuery} />
      <div className="mr-4 flex flex-wrap gap-2">
        <Button
          variant="outline"
          className="flex-1"
          onClick={() => {
            writePattern();
            onPick();
          }}
        >
          <CodeXml /> Write a pattern
        </Button>
        <Toggle
          variant="outline"
          className="h-10 flex-none px-3 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground pointer-coarse:h-11"
          pressed={everyKind}
          onPressedChange={(next) => {
            setEveryKind(next);
            save(KINDS_KEY, next);
          }}
        >
          Every kind
        </Toggle>
      </div>
      <List>
        {groups.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">No sound matches “{query}”.</p>
        )}
        {groups.map(({ title, items }) => (
          <section key={title}>
            <GroupHeading>
              {title}{' '}
              {title === PARTS_GROUP && (
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  in {root} {scale}
                </span>
              )}
            </GroupHeading>
            <ul className="grid grid-cols-2">
              {items.map(({ label: name, layer }, index) => (
                <LibraryItem
                  key={`${name}-${index}`}
                  sounds={{ layers: [layer] }}
                  canDrag={canDrag}
                  className="flex items-center"
                  onPick={() => {
                    take(() => studio.addLayers([layer]));
                    // The next one is another idea.
                    if (title === PARTS_GROUP) setSeed(randomSeed());
                    onPick();
                  }}
                >
                  <Button
                    variant="ghost"
                    className="pointer-events-none h-full min-h-10 min-w-0 flex-1 justify-start pr-0 pl-2 py-1.5 text-left leading-tight font-normal whitespace-normal pointer-coarse:h-full pointer-coarse:min-h-11"
                    aria-label={`Add ${name}`}
                  >
                    <span
                      className="size-3.5 flex-none rounded-xs"
                      style={{ background: layerColor(layer) }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 wrap-break-word">{name}</span>
                  </Button>
                  <Listen
                    id={`${title}-${name}-${index}`}
                    name={name}
                    scene={() => sceneOfSound(layer, studio.getState().scene)}
                  />
                </LibraryItem>
              ))}
            </ul>
          </section>
        ))}
      </List>
    </>
  );
}

function SearchBox({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="pr-4 pt-1 pl-1 -ml-1">
      <Input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function Saved({ onPick, canDrag }: { onPick: () => void; canDrag: boolean }) {
  const { saved, savedSounds } = useStudio();
  const sounds = useMemo(() => readKept(savedSounds), [savedSounds]);
  const scenes = useMemo(
    () =>
      saved.flatMap((payload) => {
        try {
          return [{ payload, scene: decodeScene(payload) }];
        } catch {
          return [];
        }
      }),
    [saved],
  );
  return (
    <>
      <Button variant="outline" className="self-start" onClick={() => studio.saveScene()}>
        Save this scene
      </Button>
      <List>
        {scenes.length + sounds.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            Scenes you save stay in this browser, and so do single sounds: open one and choose “Save to my
            sounds”. To keep anything elsewhere, copy its link.
          </p>
        )}
        {sounds.length > 0 && (
          <section>
            <GroupHeading>{MINE}</GroupHeading>
            <ul>
              {sounds.map(({ payload, layer, scene }) => (
                <LibraryItem
                  key={payload}
                  sounds={{ layers: [layer] }}
                  canDrag={canDrag}
                  className="-ml-2 flex items-center"
                  onPick={() => {
                    take(() => studio.addLayers([layer]));
                    onPick();
                  }}
                >
                  <Button
                    variant="ghost"
                    className="pointer-events-none min-w-0 flex-1 justify-start px-2 text-left font-normal whitespace-normal"
                    aria-label={`Add ${scene.title}`}
                  >
                    <span
                      className="size-3.5 flex-none rounded-xs"
                      style={{ background: layerColor(layer) }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 wrap-anywhere">{scene.title}</span>
                  </Button>
                  <Listen id={payload} name={scene.title} scene={() => scene} />
                  <IconButton
                    icon={Trash2}
                    label={`Delete ${scene.title}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      studio.removeKeptSound(payload);
                    }}
                  />
                </LibraryItem>
              ))}
            </ul>
          </section>
        )}
        {scenes.length > 0 && sounds.length > 0 && <GroupHeading>My scenes</GroupHeading>}
        <ul>
          {scenes.map(({ payload, scene }) => (
            <SceneItem
              key={payload}
              id={payload}
              scene={scene}
              canDrag={canDrag}
              onOpen={() => {
                studio.open(scene, `Opened ${scene.title}`);
                onPick();
              }}
              onRemove={() => studio.removeSaved(payload)}
            />
          ))}
        </ul>
      </List>
    </>
  );
}
