import { Play, Undo2, X } from 'lucide-react';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { IconButton } from './fields.tsx';
import { studio, usePlayer, useStudio } from './store.ts';

/** Greets whoever comes by somebody's link: what this is, one button to hear it, and the way back to their own. */
export function Arrival() {
  const { scene, past, guest } = useStudio();
  const { status } = usePlayer();
  useEffect(() => {
    if (status === 'playing') studio.welcome();
  }, [status]);
  if (!guest) return null;
  return (
    <section
      aria-label="This scene was shared with you"
      className="flex items-center gap-3 rounded-lg border bg-card p-3 md:gap-4 md:p-4"
    >
      <Button
        className="size-14 flex-none rounded-full md:size-16 pointer-coarse:h-14 md:pointer-coarse:h-16 [&_svg:not([class*='size-'])]:size-7"
        aria-label={`Play ${scene.title}`}
        onClick={() => void studio.player.play()}
      >
        <Play fill="currentColor" />
      </Button>
      <div className="min-w-0 flex-1">
        <h2 className="text-lg leading-tight font-semibold wrap-anywhere">{scene.title}</h2>
        <p className="text-sm text-pretty text-muted-foreground">
          {scene.description && `${scene.description} `}Play it, then change anything: this copy is yours.
        </p>
        {past.length > 0 && (
          <Button
            variant="link"
            className="h-auto min-h-8 px-0 has-[>svg]:px-0 pointer-coarse:min-h-11"
            onClick={() => studio.undo()}
          >
            <Undo2 /> Back to my last scene
          </Button>
        )}
      </div>
      <IconButton icon={X} className="self-start" label="Close" onClick={() => studio.welcome()} />
    </section>
  );
}
