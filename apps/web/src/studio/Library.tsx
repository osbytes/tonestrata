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
import { Bookmark, CodeXml, FolderOpen, Pencil, Play, Plus, Square, Trash2 } from 'lucide-react';
import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Toggle } from '@/components/ui/toggle';
import { IconButton } from './fields.tsx';
import { preview, usePreview } from './preview.ts';
import { type Carried, dragSource } from './soundDrag.ts';
import { load, save } from './storage.ts';
import { freeName, readSaved, sceneOfSound, studio, useSaveState, useStudio } from './store.ts';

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
 * Everything else it can do is in a menu, on a right click, a long press or the menu key.
 */
function LibraryItem({
  sounds,
  canDrag,
  onPick,
  name,
  menu,
  onMenuClosed,
  className,
  children,
}: {
  sounds: Carried;
  canDrag: boolean;
  onPick: () => void;
  name: string;
  /** What its menu offers. */
  menu: ReactNode;
  /** Runs before the focus goes back to the item, and can keep it from going there. */
  onMenuClosed?: (event: Event) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: keys press the button inside, and its click arrives here */}
        <li
          className={cn(
            'relative flex cursor-pointer items-center rounded-md select-none hover:bg-accent data-[state=open]:bg-accent',
            className,
          )}
          onClick={onPick}
          {...(canDrag && dragSource(sounds))}
        >
          {children}
        </li>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-60" onCloseAutoFocus={onMenuClosed}>
        <ContextMenuLabel>{name}</ContextMenuLabel>
        {menu}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Plays an item where it is, so that nothing has to be opened to know what it sounds like. */
function ListenItem({ id, scene }: { id: string; scene: () => Scene }) {
  const playing = usePreview() === id;
  return (
    <ContextMenuItem onSelect={() => preview.toggle(id, scene())}>
      {playing ? <Square /> : <Play />} {playing ? 'Stop' : 'Listen'}
    </ContextMenuItem>
  );
}

/** On an item only while it is being listened to: says which one that is, and stops it. */
function StopListening({ id, name }: { id: string; name: string }) {
  if (usePreview() !== id) return null;
  return (
    <IconButton
      className="flex-none pointer-fine:w-8"
      icon={Square}
      label={`Stop ${name}`}
      onClick={(event) => {
        event.stopPropagation();
        preview.stop();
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
  note,
  extra,
  onMenuClosed,
}: {
  id: string;
  scene: Scene;
  canDrag: boolean;
  onOpen: () => void;
  /** How it stands, said under its title. */
  note?: string;
  /** More for its menu. */
  extra?: ReactNode;
  onMenuClosed?: (event: Event) => void;
}) {
  return (
    <LibraryItem
      sounds={{ layers: scene.layers, from: scene.title }}
      canDrag={canDrag}
      onPick={() => take(onOpen)}
      name={scene.title}
      onMenuClosed={onMenuClosed}
      className="-ml-2"
      menu={
        <>
          <ContextMenuItem onSelect={() => take(onOpen)}>
            <FolderOpen /> Open
          </ContextMenuItem>
          <ListenItem id={id} scene={() => scene} />
          <ContextMenuItem onSelect={() => take(() => studio.addLayers(scene.layers, scene.title))}>
            <Plus /> Add its sounds to this scene
          </ContextMenuItem>
          {extra}
        </>
      }
    >
      <button
        type="button"
        className="pointer-events-none flex min-h-17 min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <Core scene={scene} />
        <span className="min-w-0">
          <span className="block leading-tight font-medium wrap-anywhere">{scene.title}</span>
          {note && <span className="block text-sm leading-snug font-medium">{note}</span>}
          {scene.description && (
            <span className="block text-sm leading-snug text-pretty text-muted-foreground">
              {scene.description}
            </span>
          )}
        </span>
      </button>
      <StopListening id={id} name={scene.title} />
    </LibraryItem>
  );
}

/** A saved scene, which can also be updated, renamed and deleted. */
function SavedScene({
  payload,
  scene,
  canDrag,
  onPick,
}: {
  payload: string;
  scene: Scene;
  canDrag: boolean;
  onPick: () => void;
}) {
  const state = useSaveState();
  const isOpen = studio.openSaved() === payload;
  const [renaming, setRenaming] = useState(false);
  /** Closing the menu gives the focus back to the item, so the name has to wait for that. */
  const wantsName = useRef(false);
  if (renaming)
    return (
      <RenameScene
        scene={scene}
        onDone={(title) => {
          setRenaming(false);
          if (title !== undefined) studio.renameSaved(payload, title);
        }}
      />
    );
  return (
    <SceneItem
      id={payload}
      scene={scene}
      canDrag={canDrag}
      note={isOpen ? (state === 'changed' ? 'Open now, with changes to save' : 'Open now') : undefined}
      onOpen={() => {
        studio.open(scene, `Opened ${scene.title}`, payload);
        onPick();
      }}
      onMenuClosed={(event) => {
        if (!wantsName.current) return;
        wantsName.current = false;
        event.preventDefault();
        setRenaming(true);
      }}
      extra={
        <>
          <ContextMenuSeparator />
          {isOpen && state === 'changed' && (
            <ContextMenuItem onSelect={() => studio.saveScene()}>
              <Bookmark /> Update with your changes
            </ContextMenuItem>
          )}
          <ContextMenuItem
            onSelect={() => {
              wantsName.current = true;
            }}
          >
            <Pencil /> Rename
          </ContextMenuItem>
          <ContextMenuItem variant="destructive" onSelect={() => studio.removeSaved(payload)}>
            <Trash2 /> Delete
          </ContextMenuItem>
        </>
      }
    />
  );
}

/** Enter and leaving the field apply the name, Escape keeps the old one. */
function RenameScene({ scene, onDone }: { scene: Scene; onDone: (title?: string) => void }) {
  const done = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const finish = (title?: string) => {
    // Taking the field away blurs it, which would answer a second time.
    if (done.current) return;
    done.current = true;
    onDone(title);
  };
  return (
    <li className="-ml-2 flex min-h-17 items-center gap-3 py-1.5 pr-1 pl-2">
      <Core scene={scene} />
      <Input
        ref={field}
        data-unsaved=""
        aria-label={`New name for ${scene.title}`}
        defaultValue={scene.title}
        maxLength={80}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        onBlur={(event) => finish(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') finish(event.currentTarget.value);
          else if (event.key === 'Escape') finish();
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
      />
    </li>
  );
}

function SoundEntry({
  id,
  name,
  layer,
  scene,
  canDrag,
  className,
  onPick,
  onRemove,
}: {
  id: string;
  name: string;
  layer: Layer;
  /** What to play to hear it. */
  scene: () => Scene;
  canDrag: boolean;
  className?: string;
  onPick: () => void;
  onRemove?: () => void;
}) {
  return (
    <LibraryItem
      sounds={{ layers: [layer] }}
      canDrag={canDrag}
      className={className}
      onPick={onPick}
      name={name}
      menu={
        <>
          <ContextMenuItem onSelect={onPick}>
            <Plus /> Add to this scene
          </ContextMenuItem>
          <ListenItem id={id} scene={scene} />
          {onRemove && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem variant="destructive" onSelect={onRemove}>
                <Trash2 /> Delete
              </ContextMenuItem>
            </>
          )}
        </>
      }
    >
      <Button
        variant="ghost"
        className="pointer-events-none h-full min-h-10 min-w-0 flex-1 justify-start px-2 py-1.5 text-left leading-tight font-normal whitespace-normal pointer-coarse:h-full pointer-coarse:min-h-11"
        aria-label={`Add ${name}`}
      >
        <span
          className="size-3.5 flex-none rounded-xs"
          style={{ background: layerColor(layer) }}
          aria-hidden="true"
        />
        <span className="min-w-0 wrap-break-word">{name}</span>
      </Button>
      <StopListening id={id} name={name} />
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
                <SoundEntry
                  key={`${name}-${index}`}
                  id={`${title}-${name}-${index}`}
                  name={name}
                  layer={layer}
                  scene={() => sceneOfSound(layer, studio.getState().scene)}
                  canDrag={canDrag}
                  onPick={() => {
                    take(() => studio.addLayers([layer]));
                    // The next one is another idea.
                    if (title === PARTS_GROUP) setSeed(randomSeed());
                    onPick();
                  }}
                />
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
        const scene = readSaved(payload);
        return scene ? [{ payload, scene }] : [];
      }),
    [saved],
  );
  return (
    <List>
      {scenes.length + sounds.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          Press Save at the top to keep the open scene in this browser. Single sounds can be kept too:
          right-click or long-press one and choose “Save to my sounds”. To keep anything elsewhere, copy its
          link.
        </p>
      )}
      {sounds.length > 0 && (
        <section>
          <GroupHeading>{MINE}</GroupHeading>
          <ul>
            {sounds.map(({ payload, layer, scene }) => (
              <SoundEntry
                key={payload}
                id={payload}
                name={scene.title}
                layer={layer}
                scene={() => scene}
                canDrag={canDrag}
                className="-ml-2"
                onPick={() => {
                  take(() => studio.addLayers([layer]));
                  onPick();
                }}
                onRemove={() => studio.removeKeptSound(payload)}
              />
            ))}
          </ul>
        </section>
      )}
      {scenes.length > 0 && sounds.length > 0 && <GroupHeading>My scenes</GroupHeading>}
      <ul>
        {scenes.map(({ payload, scene }) => (
          <SavedScene key={payload} payload={payload} scene={scene} canDrag={canDrag} onPick={onPick} />
        ))}
      </ul>
    </List>
  );
}
