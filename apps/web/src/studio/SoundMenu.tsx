import { type Layer, layerLabel } from '@tonestrata/core/scene';
import {
  ArrowDown,
  ArrowUp,
  ClipboardCopy,
  Copy,
  Headphones,
  SlidersHorizontal,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ReactNode } from 'react';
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
      <ContextMenuContent className="w-56">
        <ContextMenuLabel>{layerLabel(layer)}</ContextMenuLabel>
        <ContextMenuItem onSelect={() => studio.select(index)}>
          <SlidersHorizontal /> Edit
        </ContextMenuItem>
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
        <ContextMenuItem onSelect={() => studio.addLayers([layer])}>
          <Copy /> Duplicate
        </ContextMenuItem>
        {layer.kind === 'pattern' && (
          <ContextMenuItem onSelect={() => void copyPattern(layer.code)}>
            <ClipboardCopy /> Copy pattern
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
