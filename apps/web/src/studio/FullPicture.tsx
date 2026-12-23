import type { Picture } from '@tonestrata/core/scene';
import { cn } from 'cn';
import { Minimize2, Pause, Play } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useEffect, useState } from 'react';
import { IconButton } from './fields.tsx';
import { Credit, PictureStage } from './PictureView.tsx';
import { studio, usePlayer } from './store.ts';

const IDLE_MS = 3000;

/** Hides the controls while nobody moves, as video players do. */
function useIdle(): { idle: boolean; stir: () => void } {
  const [idle, setIdle] = useState(false);
  const [moves, setMoves] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setIdle(true), IDLE_MS);
    return () => clearTimeout(timer);
  }, [moves]);
  return {
    idle,
    stir: () => {
      setIdle(false);
      setMoves((before) => before + 1);
    },
  };
}

/**
 * The picture over everything. It fills the window by itself, because iPhones and browsers inside other apps do not
 * give a page the whole screen, and some never answer when asked. Where they do, the window becomes the screen.
 */
export function FullPicture({ picture, onClose }: { picture: Picture; onClose: () => void }) {
  const { status } = usePlayer();
  const { idle, stir } = useIdle();
  const playing = status === 'playing';

  useEffect(() => {
    let was = false;
    const onChange = () => {
      // Escape leaves the browser's full screen without telling the page of the key.
      if (was && !document.fullscreenElement) onClose();
      was = document.fullscreenElement !== null;
    };
    document.addEventListener('fullscreenchange', onChange);
    // The whole page, because a dialog is not inside the picture's own frame.
    document.documentElement.requestFullscreen?.().catch(() => undefined);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [onClose]);

  const controls = cn(
    'transition-opacity focus-within:opacity-100 motion-reduce:transition-none',
    idle && 'opacity-0',
  );
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={cn('fixed inset-0 z-50 bg-black outline-none', idle && 'cursor-none')}
          onOpenAutoFocus={(event) => {
            // Focus on a button would keep the controls in view.
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          onPointerMove={stir}
          onPointerDown={stir}
          onKeyDown={(event) => {
            stir();
            if (event.key !== ' ' || event.target !== event.currentTarget) return;
            event.preventDefault();
            void studio.player.toggle();
          }}
        >
          <DialogPrimitive.Title className="sr-only">
            {picture.description || 'Picture for this scene'}
          </DialogPrimitive.Title>
          <PictureStage picture={picture} className="absolute inset-0 size-full" />
          <div className={controls}>
            <Credit picture={picture} />
            <div className="absolute top-[calc(0.5rem+env(safe-area-inset-top))] right-2 flex rounded-md bg-background/90">
              <IconButton
                icon={playing ? Pause : Play}
                label={playing ? 'Pause' : 'Play'}
                onClick={() => void studio.player.toggle()}
              />
              <IconButton icon={Minimize2} label="Leave full screen" onClick={onClose} />
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
