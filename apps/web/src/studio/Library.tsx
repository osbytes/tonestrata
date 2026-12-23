import { layerColor, thickness } from '@tonestrata/core/cover';
import { CATEGORIES, PRESETS, type Preset } from '@tonestrata/core/presets';
import {
  capitalize,
  Layer,
  type LayerInput,
  NOISE_COLORS,
  type Scene,
  TEXTURE_GROUPS,
  TIMBRES,
} from '@tonestrata/core/scene';
import { aboutLayer, search, searchPresets } from '@tonestrata/core/search';
import { decodeScene } from '@tonestrata/core/share';
import { cn } from 'cn';
import { CodeXml, Plus, Trash2 } from 'lucide-react';
import { memo, type ReactNode, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { IconButton } from './fields.tsx';
import { type Carried, dragSource } from './soundDrag.ts';
import { studio, useStudio } from './store.ts';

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

function SceneItem({
  scene,
  canDrag,
  onOpen,
  onRemove,
}: {
  scene: Scene;
  canDrag: boolean;
  onOpen: () => void;
  onRemove?: () => void;
}) {
  const sounds = { layers: scene.layers, from: scene.title };
  return (
    <LibraryItem sounds={sounds} canDrag={canDrag} onPick={onOpen} className="-ml-2 flex items-center">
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
          studio.addLayers(scene.layers, scene.title);
        }}
      />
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
  {
    title: 'Patterns',
    items: [
      ['Drums', { kind: 'pattern', name: 'Drums', send: 0.05, code: 's("bd ~ sd ~, hh*8")\n  .gain(.6)' }],
      [
        'Bass',
        {
          kind: 'pattern',
          name: 'Bass',
          send: 0.05,
          code: 'note("<d2 bb1 f2 c2>")\n  .struct("x ~ x ~").s("gm_acoustic_bass").gain(.7)',
        },
      ],
      [
        'Chords',
        {
          kind: 'pattern',
          name: 'Chords',
          code: 'chord("<Dm7 Bb^7 F^7 C7>").voicing()\n  .s("gm_epiano1").gain(.45).room(.3)',
        },
      ],
      [
        'Melody',
        {
          kind: 'pattern',
          name: 'Melody',
          code: 'n("<0 2 4 7>(3,8)").scale("D4:minor:pentatonic")\n  .s("gm_kalimba").gain(.35).delay(.3)',
        },
      ],
    ],
  },
];

export const SOUND_GROUPS = SOUND_INPUTS.map(({ title, items }) => ({
  title,
  items: items.map(([name, input]) => ({ name, layer: Layer.parse(input) })),
}));

/** Adds a short pattern to start from, and opens it in the editor. */
export const writePattern = () => studio.addLayers([Layer.parse({ kind: 'pattern' })]);

const SOUND_OPTIONS = SOUND_GROUPS.flatMap(({ title, items }) =>
  items.map(({ name, layer }) => ({ label: name, group: title, layer, about: aboutLayer(layer, name) })),
);

function Sounds({ onPick, canDrag }: { onPick: () => void; canDrag: boolean }) {
  const [query, setQuery] = useState('');
  const groups = useMemo(() => {
    const found = search(SOUND_OPTIONS, query);
    // The group with the best match comes first.
    return [...new Set(found.map(({ group }) => group))].map((title) => ({
      title,
      items: found.filter(({ group }) => group === title),
    }));
  }, [query]);
  return (
    <>
      <SearchBox label="Search sounds" value={query} onChange={setQuery} />
      <Button
        variant="outline"
        className="mr-4"
        onClick={() => {
          writePattern();
          onPick();
        }}
      >
        <CodeXml /> Write a Strudel pattern
      </Button>
      <List>
        {groups.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">No sound matches “{query}”.</p>
        )}
        {groups.map(({ title, items }) => (
          <section key={title}>
            <GroupHeading>{title}</GroupHeading>
            <ul className="grid grid-cols-2">
              {items.map(({ label: name, layer }) => (
                <LibraryItem
                  key={name}
                  sounds={{ layers: [layer] }}
                  canDrag={canDrag}
                  onPick={() => {
                    studio.addLayers([layer]);
                    onPick();
                  }}
                >
                  <Button
                    variant="ghost"
                    className="pointer-events-none h-full min-h-10 w-full justify-start px-2 py-1.5 text-left leading-tight font-normal whitespace-normal pointer-coarse:h-full pointer-coarse:min-h-11"
                    aria-label={`Add ${name}`}
                  >
                    <span
                      className="size-3.5 flex-none rounded-xs"
                      style={{ background: layerColor(layer) }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 wrap-anywhere">{name}</span>
                  </Button>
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
  const { saved } = useStudio();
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
        {scenes.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            Scenes you save stay in this browser. To keep one anywhere else, copy its link.
          </p>
        )}
        <ul>
          {scenes.map(({ payload, scene }) => (
            <SceneItem
              key={payload}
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
