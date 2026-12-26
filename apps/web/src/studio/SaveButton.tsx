import { cn } from 'cn';
import { Bookmark, BookmarkCheck, ChevronDown, CopyPlus, LibraryBig, Pencil } from 'lucide-react';
import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { focusSceneTitle } from './SceneTitle.tsx';
import { studio, useSaveState } from './store.ts';

const LABELS = {
  new: ['Save', 'Save this scene in this browser (Ctrl S)'],
  changed: ['Update', 'Save your changes to this scene (Ctrl S)'],
  saved: ['Saved', 'This scene is saved in this browser'],
} as const;

/** Saves the open scene and says how it stands. A scene that is saved already can also be saved as another. */
export function SaveButton({ onShowSaved }: { onShowSaved: () => void }) {
  const state = useSaveState();
  const [label, title] = LABELS[state];
  /** Closing the menu gives the focus back to its button, so the title has to wait for that. */
  const wantsTitle = useRef(false);
  return (
    <div className="flex flex-1">
      <Button
        variant="outline"
        className={cn(
          'flex-1 has-[>svg]:px-2 sm:has-[>svg]:px-3',
          state !== 'new' && 'rounded-r-none border-r-0',
          state === 'saved' && 'text-muted-foreground',
        )}
        title={title}
        aria-keyshortcuts="Control+S Meta+S"
        onClick={() => studio.saveScene()}
      >
        {state === 'saved' ? <BookmarkCheck /> : <Bookmark />} {label}
      </Button>
      {state !== 'new' && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              className="w-8 rounded-l-none px-0 has-[>svg]:px-0 pointer-coarse:w-11"
              aria-label="More ways to save"
              title="More ways to save"
            >
              <ChevronDown className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-56"
            onCloseAutoFocus={(event) => {
              if (!wantsTitle.current) return;
              wantsTitle.current = false;
              event.preventDefault();
              focusSceneTitle();
            }}
          >
            <DropdownMenuItem onSelect={() => studio.saveCopy()}>
              <CopyPlus /> Save as a new scene
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                wantsTitle.current = true;
              }}
            >
              <Pencil /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onShowSaved}>
              <LibraryBig /> Show saved scenes
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
