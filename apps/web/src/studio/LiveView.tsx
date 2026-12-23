import { changeInWords } from '@tonestrata/core/compose/changes';
import { thickness } from '@tonestrata/core/cover';
import { layerLabel } from '@tonestrata/core/scene';
import { Mic, MicOff, Undo2, X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { prefersLessMotion, StrataPainter } from '../strata.ts';
import { useConversation } from './conversation.ts';
import { useDrawing } from './fields.tsx';
import { endLive, microphoneLevel, setLiveMuted, useLive } from './live.ts';
import { Credit, PictureStage } from './PictureView.tsx';
import { studio, useStudio } from './store.ts';

/** Fills the screen with the scene while someone talks to it. */
export function LiveView() {
  const { status } = useLive();
  return (
    <DialogPrimitive.Root open={status !== 'off'} onOpenChange={(open) => !open && endLive()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-background outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0"
        >
          <Talk />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Talk() {
  const { status, muted, heard, said } = useLive();
  const { scene, past, view } = useStudio();
  const pictured = view === 'picture' && scene.picture.source !== '';
  const latest = useConversation().findLast((turn) => turn.live);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const voice = useRef<HTMLSpanElement>(null);
  const painter = useRef<StrataPainter>(undefined);
  const phase = useRef(0);
  const shares = thickness(scene.layers);
  const total = shares.reduce((sum, share) => sum + share, 0) || 1;

  useDrawing(
    () => {
      if (!canvas.current || !stage.current) return;
      painter.current ??= new StrataPainter(canvas.current);
      const height = stage.current.clientHeight;
      let top = 0;
      const rows = shares.map((share) => {
        const row = { top, height: (share / total) * height };
        top += row.height;
        return row;
      });
      const still = prefersLessMotion();
      if (!still) phase.current += 0.009;
      painter.current.draw(scene, rows, still ? [] : studio.player.getMeters(), phase.current);
      if (voice.current) voice.current.style.transform = `scaleX(${still ? 0 : microphoneLevel()})`;
    },
    !prefersLessMotion(),
    stage,
  );

  const state = {
    off: '',
    connecting: 'Connecting…',
    listening: muted ? 'Your microphone is off' : 'Listening',
    speaking: 'Speaking',
  }[status];
  return (
    <>
      <div ref={stage} className="relative min-h-0 flex-1">
        {pictured ? (
          <>
            <PictureStage picture={scene.picture} className="absolute inset-0 size-full" />
            <Credit picture={scene.picture} />
          </>
        ) : (
          // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas cannot be focused
          <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 size-full" />
        )}
        <ul className="sr-only" aria-label="Sounds in this scene">
          {scene.layers.map((layer, index) => (
            <li key={index}>{layerLabel(layer)}</li>
          ))}
        </ul>
        {latest && latest.changes.length > 0 && (
          <p
            key={latest.id}
            className="absolute inset-x-4 top-[calc(1rem+env(safe-area-inset-top))] mx-auto w-fit max-w-lg rounded-lg bg-background/90 px-3 py-1.5 text-center text-sm motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2"
          >
            {latest.mode === 'new'
              ? latest.after?.title
              : latest.changes.slice(0, 3).map(changeInWords).join(' · ')}
          </p>
        )}
      </div>
      <div className="flex flex-none flex-col items-center gap-3 border-t px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <DialogPrimitive.Title className="text-sm text-muted-foreground" role="status">
          {state}
        </DialogPrimitive.Title>
        <span className="h-1 w-40 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <span ref={voice} className="block size-full origin-center rounded-full bg-foreground" />
        </span>
        <div className="flex min-h-20 max-w-xl flex-col justify-center gap-1 text-center text-balance">
          {heard && <p className="text-muted-foreground">{heard}</p>}
          {said ? (
            <p className="text-xl font-medium">{said}</p>
          ) : (
            !heard && <p className="text-lg">Try “bring the rain closer” or “this needs something warm”.</p>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" aria-pressed={muted} onClick={() => setLiveMuted(!muted)}>
            {muted ? <MicOff /> : <Mic />} {muted ? 'Unmute' : 'Mute'}
          </Button>
          <Button variant="outline" disabled={past.length === 0} onClick={() => studio.undo()}>
            <Undo2 /> Undo
          </Button>
          <Button onClick={() => endLive()}>
            <X /> End
          </Button>
        </div>
      </div>
    </>
  );
}
