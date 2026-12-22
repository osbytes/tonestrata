import { PRESETS } from '@tonestrata/core/presets';
import { placeInForm } from '@tonestrata/core/sections';
import { Pause, Play, Shuffle, Timer, Volume2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Combobox } from './Combobox.tsx';
import { IconButton } from './fields.tsx';
import { studio, usePlayer, useStudio } from './store.ts';

export const TIMERS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120, 240, 480];

export function shuffleScene(): void {
  const current = studio.getState().scene.title;
  const others = PRESETS.filter((preset) => preset.scene.title !== current);
  const preset = others[Math.floor(Math.random() * others.length)]!;
  studio.open(preset.scene, `Opened ${preset.scene.title}`);
}

export function Transport() {
  const { scene, volume } = useStudio();
  const { status, session, bar, error } = usePlayer();
  const playing = status === 'playing' || status === 'loading';
  const { minutes } = scene.session;
  const options = TIMERS.includes(minutes) ? TIMERS : [...TIMERS, minutes].sort((a, b) => a - b);
  const place = status === 'idle' ? undefined : placeInForm(scene, bar);
  const left = minutes * 60 - session;
  return (
    <footer className="col-span-full flex items-center gap-2 border-t px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:gap-4">
      <Button
        type="button"
        className="size-14 flex-none [&_svg:not([class*='size-'])]:size-7 pointer-coarse:h-14"
        aria-label={playing ? 'Pause' : 'Play'}
        disabled={scene.layers.length === 0}
        onClick={() => void studio.player.toggle()}
      >
        {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </Button>
      <div className="min-w-19 md:min-w-24">
        <span className="block text-lg leading-tight font-semibold tabular-nums">
          {clock(minutes > 0 ? Math.max(0, left) : session)}
        </span>
        <span className="block max-w-24 truncate text-sm text-muted-foreground md:max-w-48">
          {error
            ? 'No sound'
            : minutes > 0
              ? 'left'
              : place
                ? `${place.name} ${place.bar}/${place.bars}`
                : 'playing time'}
        </span>
      </div>
      {error && (
        <p className="flex-1 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <div className="ml-auto flex items-center gap-2">
        <Timer className="size-5 flex-none text-muted-foreground md:hidden" aria-hidden="true" />
        <span className="hidden text-sm font-medium md:inline">Stop after</span>
        <Combobox
          label="Stop after"
          className="w-auto"
          value={String(minutes)}
          options={options.map((value) => ({
            value: String(value),
            label: value === 0 ? 'Never' : value < 60 || value % 30 ? `${value} min` : `${value / 60} h`,
          }))}
          onChange={(value) => studio.setTimer(Number(value))}
        />
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-3 md:w-44 md:flex-none">
        <Volume2 className="hidden size-5 flex-none md:block" aria-hidden="true" />
        <Slider
          aria-label="Volume"
          className="py-3"
          valueText={`${Math.round(volume * 100)}%`}
          min={0}
          max={1}
          step={0.01}
          value={[volume]}
          onValueChange={([next]) => studio.setVolume(next!)}
        />
      </div>
      <IconButton icon={Shuffle} label="Open a random scene" onClick={shuffleScene} />
    </footer>
  );
}

function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}
