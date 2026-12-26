import { layerColor } from '@tonestrata/core/cover';
import { linksFor } from '@tonestrata/core/exporters/embeds';
import { PRESETS } from '@tonestrata/core/presets';
import { type Layer, layerLabel, type Scene } from '@tonestrata/core/scene';
import { aboutLayer, type Searchable, search, searchableScene } from '@tonestrata/core/search';
import { decodeScene } from '@tonestrata/core/share';
import { findVariant, variantsOf } from '@tonestrata/core/variants';
import {
  AudioLines,
  Bookmark,
  BookmarkPlus,
  ClipboardCopy,
  CodeXml,
  Cog,
  CopyPlus,
  Dices,
  Download,
  Headphones,
  Image,
  ImagePlus,
  Keyboard,
  Layers,
  Link,
  type LucideIcon,
  MessageCircle,
  MoonStar,
  Pause,
  Pencil,
  Play,
  Plus,
  Redo2,
  Repeat,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Trash2,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { type KeyboardEvent, type ReactNode, useMemo, useState } from 'react';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command';
import { DialogTitle } from '@/components/ui/dialog';
import { type ServerInfo, useAi, voiceSettings } from './ai.ts';
import { say } from './conversation.ts';
import { PARTS_GROUP, partsForScene, readKept, SOUND_GROUPS, writePattern } from './Library.tsx';
import { startLive } from './live.ts';
import { removeSound } from './removeSound.ts';
import type { Panel } from './Studio.tsx';
import { copySound } from './soundClipboard.ts';
import { studio, usePlayer, useSaveState, useStudio } from './store.ts';
import { shuffleScene, TIMERS } from './Transport.tsx';

interface Action extends Searchable {
  value: string;
  group: string;
  icon: ReactNode;
  keys?: string;
  /** Opens a second list instead of doing something. */
  page?: Page;
  run?: () => void;
}
/** A sound's own list is known by its position. */
type Page = 'scenes' | 'sounds' | 'timer' | number;

const RESULTS = 40;
const icon = (Icon: LucideIcon) => <Icon />;
const swatch = (layer: Layer) => (
  <span
    className="size-4 flex-none rounded-xs"
    style={{ background: layerColor(layer) }}
    aria-hidden="true"
  />
);

/** Everything the studio can do, in one searchable list. */
export function CommandMenu({
  server,
  onOpen,
  onClose,
}: {
  server: ServerInfo;
  onOpen: (panel: Panel) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState<Page>();
  const { scene, past, future, saved, savedSounds, solo, volume, view } = useStudio();
  const { status } = usePlayer();
  const isSaved = useSaveState() !== 'new';
  const ai = useAi();
  const canTalk = voiceSettings(ai) !== undefined;

  const main = useMemo((): Action[] => {
    const playing = status === 'playing';
    const drifting = scene.drift.mode !== 'off';
    return [
      {
        value: 'play',
        label: playing ? 'Pause' : 'Play',
        also: playing ? 'stop silence' : 'start listen resume',
        group: 'Playing',
        icon: icon(playing ? Pause : Play),
        keys: 'Space',
        run: () => void studio.player.toggle(),
      },
      {
        value: 'timer',
        label: 'Sleep timer',
        also: 'stop after countdown alarm minutes bedtime',
        group: 'Playing',
        icon: icon(Timer),
        hint: scene.session.minutes ? `Now ${scene.session.minutes} min` : 'Off',
        page: 'timer',
      },
      {
        value: 'louder',
        label: 'Volume up',
        also: 'louder increase',
        group: 'Playing',
        icon: icon(Volume2),
        keys: 'K',
        run: () => studio.setVolume(volume + 0.1),
      },
      {
        value: 'quieter',
        label: 'Volume down',
        also: 'quieter softer decrease',
        group: 'Playing',
        icon: icon(Volume2),
        keys: 'J',
        run: () => studio.setVolume(volume - 0.1),
      },
      ...(solo.length > 0
        ? [
            {
              value: 'unsolo',
              label: 'Stop solo',
              group: 'Playing',
              icon: icon(Headphones),
              run: () => studio.setSolo([]),
            },
          ]
        : []),

      {
        value: 'compose',
        label: 'Talk to the composer',
        also: 'chat prompt describe ask write',
        group: 'Create',
        icon: icon(MessageCircle),
        keys: '/',
        run: () => requestAnimationFrame(() => document.getElementById('prompt')?.focus()),
      },
      {
        value: 'live',
        label: 'Talk live',
        hint: canTalk ? 'Voice' : 'Voice, needs a key',
        group: 'Create',
        icon: icon(AudioLines),
        run: () => (canTalk ? void startLive() : onOpen('settings')),
      },
      {
        value: 'scenes',
        label: 'Open a scene…',
        hint: 'Presets and saved',
        group: 'Create',
        icon: icon(Layers),
        page: 'scenes',
      },
      { value: 'sounds', label: 'Add a sound…', group: 'Create', icon: icon(Plus), page: 'sounds' },
      WRITE_PATTERN,
      {
        value: 'random',
        label: 'Open a random scene',
        also: 'shuffle surprise dice',
        group: 'Create',
        icon: icon(Dices),
        keys: 'R',
        run: shuffleScene,
      },
      {
        value: 'take',
        label: 'New take',
        hint: 'Play the same scene another way',
        group: 'Create',
        icon: icon(Repeat),
        run: () => studio.newTake(),
      },

      ...(past.length > 0
        ? [
            {
              value: 'undo',
              label: 'Undo',
              also: 'back revert',
              group: 'Scene',
              icon: icon(Undo2),
              keys: 'Ctrl Z',
              run: () => studio.undo(),
            },
          ]
        : []),
      ...(future.length > 0
        ? [
            {
              value: 'redo',
              label: 'Redo',
              group: 'Scene',
              icon: icon(Redo2),
              keys: 'Ctrl Y',
              run: () => studio.redo(),
            },
          ]
        : []),
      {
        value: 'save',
        keys: 'Ctrl S',
        label: isSaved ? 'Update the saved scene' : 'Save in this browser',
        also: 'bookmark favourite favorite keep store save',
        group: 'Scene',
        icon: icon(Bookmark),
        run: () => studio.saveScene(),
      },
      ...(isSaved
        ? [
            {
              value: 'save-copy',
              label: 'Save as a new scene',
              also: 'copy duplicate',
              group: 'Scene',
              icon: icon(CopyPlus),
              run: () => studio.saveCopy(),
            },
          ]
        : []),
      {
        value: 'evolve',
        label: scene.evolve > 0 ? 'Stop evolving' : 'Evolve as it plays',
        group: 'Scene',
        icon: icon(Sparkles),
        run: () => studio.editScene({ evolve: scene.evolve > 0 ? 0 : 0.6 }),
      },
      {
        value: 'drift',
        label: drifting ? 'Turn drift off' : 'Turn drift on',
        hint: 'Slow level changes',
        group: 'Scene',
        icon: icon(Waves),
        keys: 'D',
        run: () => studio.editScene({ drift: { ...scene.drift, mode: drifting ? 'off' : 'soft' } }),
      },
      {
        value: 'view',
        label: view === 'picture' ? 'Show the layers' : 'Show the picture',
        group: 'Scene',
        icon: icon(view === 'picture' ? Layers : Image),
        keys: 'V',
        run: () => studio.setView(view === 'picture' ? 'layers' : 'picture'),
      },
      {
        value: 'picture',
        label: scene.picture.source ? 'Change the picture' : 'Add a picture',
        hint: 'Image or video, yours or made by a model',
        group: 'Scene',
        icon: icon(ImagePlus),
        run: () => onOpen('picture'),
      },
      {
        value: 'details',
        label: 'Scene details',
        hint: 'Key, tempo, room, tone',
        also: 'edit title name bpm scale reverb eq equaliser equalizer',
        group: 'Scene',
        icon: icon(SlidersHorizontal),
        run: () => onOpen('scene'),
      },

      {
        value: 'copy',
        label: 'Copy link',
        also: 'share url address',
        group: 'Share',
        icon: icon(Link),
        run: () => void copyLink(scene, server),
      },
      {
        value: 'share',
        label: 'Share or embed',
        hint: 'Discord, Telegram, web page',
        also: 'send post friends website iframe',
        group: 'Share',
        icon: icon(Share2),
        run: () => onOpen('share'),
      },
      {
        value: 'export',
        label: 'Export',
        hint: 'WAV, MP3, MIDI, Strudel',
        also: 'download audio file record render stems video',
        group: 'Share',
        icon: icon(Download),
        run: () => onOpen('export'),
      },
      {
        value: 'import',
        label: 'Import',
        hint: 'Audio, MIDI, Strudel, scene',
        also: 'upload load file',
        group: 'Share',
        icon: icon(Upload),
        run: () => onOpen('import'),
      },

      ...scene.layers.map((layer, index) => ({
        value: `layer-${index}`,
        label: layerLabel(layer),
        hint: layer.mute ? 'Muted' : `${Math.round(layer.level * 100)}%`,
        group: 'In this scene',
        about: aboutLayer(layer),
        icon: swatch(layer),
        page: index,
      })),

      {
        value: 'settings',
        label: 'Settings',
        hint: 'Model, keys, live voice, hearing',
        also: 'preferences options configure api',
        group: 'App',
        icon: icon(Cog),
        run: () => onOpen('settings'),
      },
      {
        value: 'shortcuts',
        label: 'Keyboard shortcuts',
        also: 'hotkeys help keys',
        group: 'App',
        icon: icon(Keyboard),
        keys: '?',
        run: () => onOpen('shortcuts'),
      },
    ];
  }, [scene, status, volume, solo, past, future, canTalk, server, onOpen, isSaved]);

  const scenes = useMemo((): Action[] => {
    const own = saved.flatMap((payload): Action[] => {
      try {
        const saved = decodeScene(payload);
        return [
          {
            value: `saved-${payload}`,
            label: saved.title,
            hint: saved.description,
            group: 'Saved',
            ...searchableScene(saved),
            icon: icon(Bookmark),
            run: () => studio.open(saved, `Opened ${saved.title}`, payload),
          },
        ];
      } catch {
        return [];
      }
    });
    return [
      ...own,
      ...PRESETS.map((preset) => ({
        value: `preset-${preset.id}`,
        label: preset.scene.title,
        hint: preset.scene.description,
        group: preset.category,
        ...searchableScene(preset.scene, preset.category),
        icon: preset.scene.layers[0] ? swatch(preset.scene.layers[0]) : icon(Layers),
        run: () => studio.open(preset.scene, `Opened ${preset.scene.title}`),
      })),
    ];
  }, [saved]);

  const sounds = useMemo(
    (): Action[] => [
      ...readKept(savedSounds).map(({ payload, layer }) => ({
        value: `kept-${payload}`,
        label: layerLabel(layer),
        hint: 'Add',
        group: 'My sounds',
        about: aboutLayer(layer),
        icon: swatch(layer),
        run: () => studio.addLayers([layer]),
      })),
      ...SOUNDS,
      ...partsForScene(scene).map(({ name, layer }) => ({
        value: `part-${name}`,
        label: name,
        hint: `Add, in ${scene.root} ${scene.scale}`,
        group: PARTS_GROUP,
        about: aboutLayer(layer),
        icon: swatch(layer),
        run: () => studio.addLayers([layer]),
      })),
    ],
    [savedSounds, scene],
  );

  const actions = useMemo((): Action[] => {
    if (page === undefined) return main;
    if (page === 'scenes') return scenes;
    if (page === 'sounds') return [WRITE_PATTERN, ...sounds];
    if (page === 'timer')
      return TIMERS.map((minutes) => ({
        value: `timer-${minutes}`,
        label:
          minutes === 0
            ? 'Never stop'
            : minutes < 60
              ? `${minutes} minutes`
              : `${minutes / 60} hour${minutes === 60 ? '' : 's'}`,
        group: 'Stop after',
        icon: icon(minutes === 0 ? Repeat : MoonStar),
        run: () => studio.setTimer(minutes),
      }));
    const layer = scene.layers[page];
    return layer ? layerActions(layer, page, solo.includes(page)) : [];
  }, [page, main, scenes, sounds, scene.layers, solo]);

  const typed = query.trim();
  // From the first page, a search reaches into the scenes and sounds as well.
  const found = useMemo(() => {
    if (!typed) return actions;
    const everything = page === undefined ? [...actions, ...sounds, ...scenes] : actions;
    return search(everything, typed).slice(0, RESULTS);
  }, [typed, actions, page, scenes, sounds]);
  const groups = typed ? [undefined] : [...new Set(found.map((action) => action.group))];

  const choose = (action: Action) => {
    if (action.page !== undefined) {
      setPage(action.page);
      setQuery('');
      return;
    }
    // Closed first, so that a dialog the action opens is not closed with it.
    onClose();
    action.run?.();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (page === undefined || (event.key !== 'Escape' && !(event.key === 'Backspace' && query === '')))
      return;
    event.preventDefault();
    event.stopPropagation();
    setPage(undefined);
    setQuery('');
  };
  const title =
    typeof page === 'number'
      ? layerLabel(scene.layers[page] ?? scene.layers[0]!)
      : page && { scenes: 'Open a scene', sounds: 'Add a sound', timer: 'Sleep timer' }[page];

  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <DialogPrimitive.Content
        aria-describedby={undefined}
        onEscapeKeyDown={(event) => page !== undefined && event.preventDefault()}
        className="fixed top-[max(0.5rem,12dvh)] left-1/2 z-50 w-[min(36rem,calc(100vw-1rem))] -translate-x-1/2 overflow-hidden rounded-xl border bg-popover shadow-lg outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
      >
        <DialogTitle className="sr-only">Commands</DialogTitle>
        {/* A new list starts from its own top. */}
        <Command key={String(page)} shouldFilter={false} loop label="Commands" onKeyDown={onKeyDown}>
          {title && (
            <button
              type="button"
              className="mx-3 mt-3 min-h-7 self-start rounded-md bg-secondary px-2 text-sm font-medium pointer-coarse:min-h-11"
              aria-label={`${title}. Back to all commands`}
              onClick={() => setPage(undefined)}
            >
              ← {title}
            </button>
          )}
          <CommandInput
            autoFocus
            value={query}
            onValueChange={setQuery}
            placeholder={title ? `Search ${title.toLowerCase()}` : 'Search, or describe a sound'}
          />
          <CommandList className="max-h-[min(26rem,60dvh)]">
            <CommandEmpty>Nothing matches.</CommandEmpty>
            {groups.map((group) => {
              const items = group === undefined ? found : found.filter((action) => action.group === group);
              if (items.length === 0) return null;
              return (
                <CommandGroup key={group ?? 'found'} heading={group} className={group ? '' : 'pt-1'}>
                  {items.map((action) => (
                    <CommandItem key={action.value} value={action.value} onSelect={() => choose(action)}>
                      {action.icon}
                      <span className="flex min-w-0 flex-1 items-baseline gap-2">
                        <span className="flex-none">{action.label}</span>
                        {action.hint && <span className="truncate text-muted-foreground">{action.hint}</span>}
                      </span>
                      {group === undefined ? (
                        <span className="flex-none text-muted-foreground">{action.group}</span>
                      ) : (
                        action.keys && (
                          <CommandShortcut className="pointer-coarse:hidden">{action.keys}</CommandShortcut>
                        )
                      )}
                    </CommandItem>
                  ))}
                </CommandGroup>
              );
            })}
            {typed && page === undefined && (
              <CommandGroup heading="Composer">
                <CommandItem
                  value="say"
                  onSelect={() => {
                    onClose();
                    void say(typed);
                  }}
                >
                  <MessageCircle />
                  <span className="min-w-0 wrap-anywhere">Ask the composer for “{typed}”</span>
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

const WRITE_PATTERN: Action = {
  value: 'write-pattern',
  label: 'Write a pattern',
  hint: 'Your own Strudel code',
  also: 'editor program script',
  group: 'Create',
  icon: icon(CodeXml),
  run: writePattern,
};

const SOUNDS: Action[] = SOUND_GROUPS.flatMap(({ title, items }) =>
  items.map(({ name, layer }) => ({
    value: `sound-${title}-${name}`,
    label: name,
    hint: 'Add',
    group: title,
    about: aboutLayer(layer, name),
    icon: swatch(layer),
    run: () => studio.addLayers([layer]),
  })),
);

function layerActions(layer: Layer, index: number, soloed: boolean): Action[] {
  const last = studio.getState().scene.layers.length - 1;
  const group = 'Sound';
  return [
    { value: 'edit', label: 'Edit', group, icon: icon(SlidersHorizontal), run: () => studio.select(index) },
    {
      value: 'rename',
      label: 'Rename',
      also: 'name title call',
      group,
      icon: icon(Pencil),
      keys: 'F2',
      run: () => studio.renameLayer(index),
    },
    {
      value: 'solo',
      label: soloed ? 'Stop solo' : 'Solo',
      group,
      icon: icon(Headphones),
      run: () => studio.toggleSolo(index),
    },
    {
      value: 'mute',
      label: layer.mute ? 'Unmute' : 'Mute',
      also: 'silence quiet',
      group,
      icon: icon(layer.mute ? Volume2 : VolumeX),
      run: () => studio.editLayer(index, { mute: !layer.mute }),
    },
    {
      value: 'duplicate',
      label: 'Duplicate',
      also: 'copy',
      group,
      icon: icon(Plus),
      run: () => studio.duplicateLayer(index),
    },
    {
      value: 'keep',
      label: 'Save to my sounds',
      also: 'bookmark keep favourite favorite',
      group,
      icon: icon(BookmarkPlus),
      run: () => studio.keepSound(layer),
    },
    {
      value: 'copy-sound',
      label: 'Copy sound',
      also: 'share link clipboard',
      group,
      icon: icon(ClipboardCopy),
      keys: 'Ctrl C',
      run: () => void copySound(layer),
    },
    ...(index > 0
      ? [{ value: 'up', label: 'Move up', group, icon: icon(Layers), run: () => studio.moveLayer(index, -1) }]
      : []),
    ...(index < last
      ? [
          {
            value: 'down',
            label: 'Move down',
            group,
            icon: icon(Layers),
            run: () => studio.moveLayer(index, 1),
          },
        ]
      : []),
    {
      value: 'remove',
      label: 'Remove',
      also: 'delete',
      group,
      icon: icon(Trash2),
      run: () => removeSound(index),
    },
    ...(layer.kind === 'texture'
      ? variantsOf(layer.sound).map(({ id, short }) => ({
          value: `kind-${id}`,
          label: short,
          hint: id === findVariant(layer.sound, layer.variant).id ? 'Now' : undefined,
          also: 'kind variant',
          group: 'Kind',
          icon: swatch(layer),
          run: () => studio.editLayer(index, { variant: id }),
        }))
      : []),
    ...[1, 0.75, 0.5, 0.25, 0.1].map((level) => ({
      value: `level-${level}`,
      label: `${level * 100}%`,
      group: 'Level',
      icon: icon(Volume2),
      run: () => studio.editLayer(index, { level }),
    })),
  ];
}

async function copyLink(scene: Scene, { online, origin }: ServerInfo): Promise<void> {
  const { chat, chatTooLong, studio: page } = linksFor(scene, origin);
  try {
    // The one that shows a card in chats, where there is a server to draw it.
    await navigator.clipboard.writeText(online && !chatTooLong ? chat : page);
    studio.notify('Link copied');
  } catch {
    studio.notify('This browser refused to copy. Copy the address of this page instead.');
  }
}
