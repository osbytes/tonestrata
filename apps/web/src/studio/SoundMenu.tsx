import { type Layer, layerLabel } from '@tonestrata/core/scene';
import { findVariant, variantsOf } from '@tonestrata/core/variants';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  ClipboardCopy,
  CodeXml,
  Copy,
  Headphones,
  Pencil,
  Shapes,
  SlidersHorizontal,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { type ReactNode, useRef } from 'react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { removeSound } from './removeSound.ts';
import { copySound } from './soundClipboard.ts';
import { studio, useStudio } from './store.ts';
import { percent } from './units.ts';

const LEVELS = [1, 0.75, 0.5, 0.25, 0.1];

/** Opens on a right click, a long press, or the menu key. */
export function SoundMenu({
  layer,
  index,
  onOpen,
  children,
}: {
  layer: Layer;
  index: number;
  onOpen: () => void;
  children: ReactNode;
}) {
  const { scene, solo } = useStudio();
  const soloed = solo.includes(index);
  /** Closing the menu gives the focus back to the sound, so the name has to wait for that. */
  const wantsName = useRef(false);
  const copyPattern = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      studio.notify('Pattern copied');
    } catch {
      studio.notify('This browser refused to copy. Open the sound and copy its pattern there.');
    }
  };
  return (
    <ContextMenu onOpenChange={(open) => open && onOpen()}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent
        className="w-60"
        onCloseAutoFocus={(event) => {
          if (!wantsName.current) return;
          wantsName.current = false;
          event.preventDefault();
          studio.renameLayer(index);
        }}
      >
        <ContextMenuLabel>{layerLabel(layer)}</ContextMenuLabel>
        <ContextMenuItem onSelect={() => studio.select(index)}>
          <SlidersHorizontal /> Edit
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            wantsName.current = true;
          }}
        >
          <Pencil /> Rename <ContextMenuShortcut className="pointer-coarse:hidden">F2</ContextMenuShortcut>
        </ContextMenuItem>
        {layer.kind === 'texture' && (
          <ContextMenuSub>
            <ContextMenuSubTrigger className="gap-2 [&_svg]:text-muted-foreground">
              <Shapes className="size-4" /> Kind
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <ContextMenuRadioGroup
                value={findVariant(layer.sound, layer.variant).id}
                onValueChange={(variant) => studio.editLayer(index, { variant })}
              >
                {variantsOf(layer.sound).map(({ id, short }) => (
                  <ContextMenuRadioItem key={id} value={id}>
                    {short}
                  </ContextMenuRadioItem>
                ))}
              </ContextMenuRadioGroup>
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        <ContextMenuItem onSelect={() => studio.toggleSolo(index)}>
          <Headphones /> {soloed ? 'Stop solo' : 'Solo'}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => studio.editLayer(index, { mute: !layer.mute })}>
          {layer.mute ? <Volume2 /> : <VolumeX />} {layer.mute ? 'Unmute' : 'Mute'}
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger className="gap-2 [&_svg]:text-muted-foreground">
            <Volume1 className="size-4" /> Level
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuRadioGroup
              value={String(layer.level)}
              onValueChange={(value) => studio.editLayer(index, { level: Number(value) })}
            >
              {LEVELS.map((level) => (
                <ContextMenuRadioItem key={level} value={String(level)}>
                  {percent(level)}
                </ContextMenuRadioItem>
              ))}
            </ContextMenuRadioGroup>
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSeparator />
        <ContextMenuItem disabled={index === 0} onSelect={() => studio.moveLayer(index, -1)}>
          <ArrowUp /> Move up
        </ContextMenuItem>
        <ContextMenuItem
          disabled={index === scene.layers.length - 1}
          onSelect={() => studio.moveLayer(index, 1)}
        >
          <ArrowDown /> Move down
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => studio.duplicateLayer(index)}>
          <Copy /> Duplicate
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => studio.keepSound(layer)}>
          <BookmarkPlus /> Save to my sounds
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => void copySound(layer)}>
          <ClipboardCopy /> Copy sound
          <ContextMenuShortcut className="pointer-coarse:hidden">Ctrl C</ContextMenuShortcut>
        </ContextMenuItem>
        {layer.kind === 'pattern' && (
          <ContextMenuItem onSelect={() => void copyPattern(layer.code)}>
            <CodeXml /> Copy pattern code
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onSelect={() => removeSound(index)}>
          <Trash2 /> Remove <ContextMenuShortcut>Del</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
