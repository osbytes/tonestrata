import { inkOn, layerColor } from '@tonestrata/core/cover';
import { type Layer, layerLabel } from '@tonestrata/core/scene';
import { cn } from 'cn';
import { Plus, Volume2, VolumeX } from 'lucide-react';
import { type KeyboardEvent, type PointerEvent, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { prefersLessMotion, StrataPainter } from '../strata.ts';
import { IconButton, useDrawing, ValueInput } from './fields.tsx';
import { removeSound } from './removeSound.ts';
import { SoundMenu } from './SoundMenu.tsx';
import { useSoundDrop } from './soundDrag.ts';
import { studio, usePlayer, useStudio } from './store.ts';
import { PERCENT, percent } from './units.ts';

const DRAG_START_PX = 4;
/** Buttons on a stratum take its ink colour, whatever the theme. */
const ON_ROCK = 'hover:bg-current/15 hover:text-current dark:hover:bg-current/15 focus-visible:ring-current';

/** The board: the scene as strata, or a place to start one. Sounds from the library can be dropped on both. */
export function Mixer({ onAdd }: { onAdd: () => void }) {
  const { scene } = useStudio();
  return scene.layers.length === 0 ? <EmptyBoard onAdd={onAdd} /> : <Strata />;
}

function EmptyBoard({ onAdd }: { onAdd: () => void }) {
  const { gap, handlers } = useSoundDrop();
  return (
    <div
      className={cn(
        'flex min-h-72 flex-1 flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-input p-6 text-center',
        gap && 'border-solid border-ring bg-accent',
      )}
      {...handlers}
    >
      <p>Nothing here yet. Describe a sound below, or add one.</p>
      <Button variant="outline" data-add-sound="" onClick={onAdd}>
        <Plus /> Add a sound
      </Button>
    </div>
  );
}

/**
 * Drag a stratum sideways to set its level; its thickness follows. On its own, so that the painter and what watches
 * the size start again with a new canvas after the board was empty.
 */
function Strata() {
  const { scene, selected, solo } = useStudio();
  const { status, problems } = usePlayer();
  const list = useRef<HTMLUListElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef<StrataPainter>(undefined);
  const phase = useRef(0);
  const { gap, handlers } = useSoundDrop(list);

  useDrawing(
    () => {
      if (!canvas.current || !list.current) return;
      painter.current ??= new StrataPainter(canvas.current);
      const rows = [...list.current.children].map((row) => {
        const { offsetTop, offsetHeight } = row as HTMLElement;
        return { top: offsetTop, height: offsetHeight };
      });
      const still = prefersLessMotion();
      if (status === 'playing' && !still) phase.current += 0.006;
      painter.current.draw(scene, rows, still ? [] : studio.player.getMeters(), phase.current);
    },
    status === 'playing' && !prefersLessMotion(),
    list,
  );

  return (
    <div className="relative flex min-h-72 flex-[1_0_auto] overflow-hidden rounded-lg" {...handlers}>
      {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas cannot be focused */}
      <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 size-full" />
      <ul ref={list} aria-label="Sounds in this scene" className="relative flex min-w-0 flex-1 flex-col">
        {scene.layers.map((layer, index) => (
          <Stratum
            key={`${index}-${layer.kind}`}
            layer={layer}
            index={index}
            selected={selected === index}
            quiet={layer.mute || (solo.length > 0 && !solo.includes(index))}
            soloed={solo.includes(index)}
            problem={problems.find((problem) => problem.layer === index)?.message}
          />
        ))}
      </ul>
      {gap && (
        <div
          className="pointer-events-none absolute inset-x-0 h-1 -translate-y-1/2 bg-foreground ring-2 ring-background"
          // Kept whole at the edges, where the board would cut it off.
          style={{ top: `clamp(4px, ${gap.top}px, 100% - 4px)` }}
          aria-hidden="true"
        />
      )}
    </div>
  );
}

function Stratum({
  layer,
  index,
  selected,
  quiet,
  soloed,
  problem,
}: {
  layer: Layer;
  index: number;
  selected: boolean;
  quiet: boolean;
  soloed: boolean;
  problem: string | undefined;
}) {
  const drag = useRef<{ x: number; level: number; width: number; moved: boolean }>(undefined);
  const color = layerColor(layer);
  const ink = inkOn(color);
  const label = layerLabel(layer);

  const setLevel = (level: number) => {
    studio.editLayer(index, { level: Math.round(Math.min(1, Math.max(0, level)) * 100) / 100 }, 'level');
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    drag.current = {
      x: event.clientX,
      level: layer.level,
      width: event.currentTarget.clientWidth,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const { current } = drag;
    if (!current) return;
    const distance = event.clientX - current.x;
    if (!current.moved && Math.abs(distance) < DRAG_START_PX) return;
    current.moved = true;
    setLevel(current.level + distance / current.width);
  };
  const onPointerUp = () => {
    // A press that never moved is a click: open the sound.
    if (drag.current && !drag.current.moved) studio.select(selected ? undefined : index);
    drag.current = undefined;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const steps: Record<string, number> = {
      ArrowRight: 0.02,
      ArrowUp: 0.02,
      ArrowLeft: -0.02,
      ArrowDown: -0.02,
      PageUp: 0.1,
      PageDown: -0.1,
    };
    const step = steps[event.key];
    if (step !== undefined) setLevel(layer.level + step);
    else if (event.key === 'Home') setLevel(0);
    else if (event.key === 'End') setLevel(1);
    else if (event.key === 'Enter') studio.select(selected ? undefined : index);
    else if (event.key === 'Delete' || event.key === 'Backspace') removeSound(index);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <SoundMenu
      layer={layer}
      index={index}
      onOpen={() => {
        // A long press began as a drag; lifting the finger must not count as a click.
        drag.current = undefined;
      }}
    >
      <li
        data-value-group=""
        className={'relative flex flex-[0_0_3.5rem] items-center'}
        style={{ color: ink, flexGrow: layer.mute ? 0 : 10 + layer.level * 100 }}
      >
        <div
          className={cn(
            'absolute inset-0 cursor-ew-resize touch-pan-y outline-current -outline-offset-4 select-none focus-visible:outline-2',
            selected &&
              'after:pointer-events-none after:absolute after:inset-1 after:rounded-md after:border-3 after:border-current focus-visible:-outline-offset-10',
          )}
          role="slider"
          data-sound={index}
          tabIndex={0}
          aria-label={`${label} level`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(layer.level * 100)}
          aria-valuetext={`${percent(layer.level)}${layer.mute ? ', muted' : ''}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            drag.current = undefined;
          }}
          onKeyDown={onKeyDown}
        >
          <span
            className="absolute inset-y-0 -ml-px w-0.5 bg-current opacity-70"
            style={{ left: `${layer.level * 100}%` }}
            aria-hidden="true"
          />
        </div>
        {/* Beside the slider, not in it, as a slider cannot contain an input. Dragging still works through the name. */}
        <div
          className="pointer-events-none relative ml-3 flex max-w-[calc(100%-9.5rem)] items-center gap-2 rounded-md py-1 pr-3 pl-1 font-semibold"
          // The selected sound swaps its colours, so it stands out on any rock.
          style={selected ? { background: ink, color } : { background: color }}
        >
          <ValueInput
            className="pointer-events-auto h-8 flex-none border-current/30 bg-transparent px-1.5 text-right font-medium shadow-none hover:border-current/60 focus-visible:border-current focus-visible:ring-current/40 dark:bg-transparent"
            // Room for "100%" on every row, so the names line up.
            style={{ width: 'calc(4.5ch + 0.875rem)' }}
            label={`${label} level, value`}
            value={layer.level}
            onChange={setLevel}
            min={0}
            max={1}
            step={0.01}
            unit={PERCENT}
          />
          {/* A press goes through to the slider, which can also be dragged. This is for keyboards and screen readers. */}
          <button
            type="button"
            className={cn(
              'rounded-sm text-left leading-tight wrap-anywhere outline-offset-2 outline-current focus-visible:outline-2',
              quiet && 'line-through',
            )}
            aria-label={`Edit ${label}`}
            aria-pressed={selected}
            onClick={() => studio.select(selected ? undefined : index)}
          >
            {label}
          </button>
          {problem && <span className="text-sm font-medium whitespace-nowrap">Not playing</span>}
        </div>
        <div className="absolute right-2 flex rounded-md" style={{ background: color }}>
          <Button
            variant="ghost"
            className={cn(ON_ROCK, 'px-3', soloed && 'underline decoration-3 underline-offset-4')}
            aria-pressed={soloed}
            aria-label={`Solo ${label}`}
            onClick={() => studio.toggleSolo(index)}
          >
            Solo
          </Button>
          <IconButton
            className={ON_ROCK}
            icon={layer.mute ? VolumeX : Volume2}
            label={`Mute ${label}`}
            aria-pressed={layer.mute}
            onClick={() => studio.editLayer(index, { mute: !layer.mute })}
          />
        </div>
      </li>
    </SoundMenu>
  );
}
