import { BAND_HZ } from '@tonestrata/core/bands';
import {
  BEAT_MODES,
  BELL_PATTERN,
  capitalize,
  type DroneLayer,
  type Layer,
  layerLabel,
  NOISE_COLORS,
  ROOTS,
  SCALES,
  type Scene,
  TEXTURE_GROUPS,
  type TextureLayer,
  TIMBRES,
} from '@tonestrata/core/scene';
import { findVariant, variantsOf } from '@tonestrata/core/variants';
import { cn } from 'cn';
import { ArrowDown, ArrowUp, BookmarkPlus, ClipboardCopy, Copy, Maximize2, Trash2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { CodeProblem } from './CodeEditor.tsx';
import { checkPattern } from './checkPattern.ts';
import { Fold } from './Fold.tsx';
import { IconButton, SelectField, SliderField, TextField, ToggleField, ValueInput } from './fields.tsx';
import { LayerName } from './LayerName.tsx';
import { removeSound } from './removeSound.ts';
import { SectionsEditor } from './SectionsEditor.tsx';
import { copySound } from './soundClipboard.ts';
import { studio, usePlayer, useStudio } from './store.ts';
import { escapeInsideFirst } from './suggestions.ts';
import {
  BARE_PERCENT,
  DURATION,
  EVOLVE,
  HERTZ,
  PAN,
  percent,
  SPEED,
  TEMPO,
  TIMER,
  type Unit,
} from './units.ts';

const names = <T extends string>(values: readonly T[]) =>
  values.map((value) => [value, capitalize(value)] as const);

const TEXTURE_OPTIONS = Object.entries(TEXTURE_GROUPS).flatMap(([group, sounds]) =>
  sounds.map((sound) => [sound, capitalize(sound), group] as const),
);

export function LayerInspector({ index }: { index: number }) {
  const { scene, opening } = useStudio();
  const layer = scene.layers[index];
  if (!layer) return null;
  const edit = (change: Partial<Layer>, key?: string) => studio.editLayer(index, change, key);
  return (
    <div className="grid grid-cols-1 gap-5" key={`${opening}-${layer.kind}`}>
      <div className="-mx-2 flex items-center">
        <IconButton
          icon={ArrowUp}
          label="Move up"
          disabled={index === 0}
          onClick={() => studio.moveLayer(index, -1)}
        />
        <IconButton
          icon={ArrowDown}
          label="Move down"
          disabled={index === scene.layers.length - 1}
          onClick={() => studio.moveLayer(index, 1)}
        />
        <IconButton icon={Copy} label="Duplicate" onClick={() => studio.duplicateLayer(index)} />
        <IconButton icon={BookmarkPlus} label="Save to my sounds" onClick={() => studio.keepSound(layer)} />
        <IconButton icon={ClipboardCopy} label="Copy sound" onClick={() => void copySound(layer)} />
        <IconButton
          icon={Trash2}
          className="ml-auto"
          label={`Remove ${layerLabel(layer)}`}
          onClick={() => removeSound(index)}
        />
      </div>
      <SliderField label="Level" value={layer.level} onChange={(level) => edit({ level }, 'level')} />
      <KindFields layer={layer} index={index} edit={edit} />
      <Fold id="placement" title="Placement" now={`${PAN.format(layer.pan)}, ${percent(layer.send)} reverb`}>
        <SliderField
          label="Left to right"
          min={-1}
          max={1}
          value={layer.pan}
          unit={PAN}
          onChange={(pan) => edit({ pan }, 'pan')}
        />
        <SliderField label="Reverb" value={layer.send} onChange={(send) => edit({ send }, 'send')} />
        {scene.drift.mode !== 'off' && (
          <SliderField
            label="Follows drift"
            value={layer.drift}
            onChange={(drift) => edit({ drift }, 'drift')}
            hint="How far the automatic changes move this sound."
          />
        )}
        {scene.evolve > 0 && layer.kind !== 'beat' && (
          <SliderField
            label="Follows evolve"
            value={layer.evolve}
            onChange={(evolve) => edit({ evolve }, 'evolve')}
            hint="How far this sound changes as the scene evolves."
          />
        )}
      </Fold>
    </div>
  );
}

/** Every kind in view, because hearing the next one is how people choose. */
function KindChips({ layer, onChange }: { layer: TextureLayer; onChange: (variant: string) => void }) {
  return (
    <Field className="gap-2">
      <span id="kind-label" className="text-sm font-medium">
        Kind
      </span>
      <ToggleGroup
        type="single"
        variant="outline"
        spacing={1}
        aria-labelledby="kind-label"
        className="w-full flex-wrap"
        // Radix takes an empty value as nothing chosen, and the usual kind is saved as one.
        value={findVariant(layer.sound, layer.variant).id || 'usual'}
        onValueChange={(next) => next && onChange(next === 'usual' ? '' : next)}
      >
        {variantsOf(layer.sound).map(({ id, short }) => (
          <ToggleGroupItem
            key={id}
            value={id || 'usual'}
            className="flex-none data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
          >
            {short}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Field>
  );
}

function KindFields({
  layer,
  index,
  edit,
}: {
  layer: Layer;
  index: number;
  edit: (change: Partial<Layer>, key?: string) => void;
}) {
  switch (layer.kind) {
    case 'noise':
      return (
        <>
          <SelectField
            label="Colour"
            value={layer.color}
            options={names(NOISE_COLORS)}
            onChange={(color) => edit({ color })}
          />
          <Bands
            label="Balance, %"
            values={layer.bands}
            middle={0.5}
            max={1}
            step={0.01}
            onChange={(bands) => edit({ bands }, 'bands')}
          />
        </>
      );
    case 'texture':
      return (
        <>
          <SelectField
            label="Sound"
            value={layer.sound}
            options={TEXTURE_OPTIONS}
            // Kinds belong to one sound, so another starts from its usual one.
            onChange={(sound) => edit({ sound, variant: '' })}
          />
          <KindChips layer={layer} onChange={(variant) => edit({ variant })} />
          <SliderField
            label="Amount"
            value={layer.density}
            onChange={(density) => edit({ density }, 'density')}
          />
          <SliderField label="Brightness" value={layer.tone} onChange={(tone) => edit({ tone }, 'tone')} />
          <SliderField
            label="Movement"
            value={layer.motion}
            onChange={(motion) => edit({ motion }, 'motion')}
          />
        </>
      );
    case 'drone':
      return (
        <>
          <SelectField
            label="Voice"
            value={layer.timbre}
            options={names(TIMBRES)}
            onChange={(timbre) => edit({ timbre })}
          />
          <DroneNotes layer={layer} onChange={(notes) => edit({ notes }, 'notes')} />
          <SliderField label="Brightness" value={layer.tone} onChange={(tone) => edit({ tone }, 'tone')} />
          <SliderField
            label="Movement"
            value={layer.motion}
            onChange={(motion) => edit({ motion }, 'motion')}
          />
        </>
      );
    case 'beat':
      return (
        <>
          <ToggleField
            label="Type"
            value={layer.mode}
            options={names(BEAT_MODES)}
            onChange={(mode) => edit({ mode })}
          />
          <FieldDescription>
            {layer.mode === 'binaural'
              ? 'Needs headphones: each ear hears a slightly different tone.'
              : 'Works on speakers and headphones.'}
          </FieldDescription>
          <SliderField
            label="Beat"
            min={0.5}
            max={50}
            step={0.5}
            value={layer.rate}
            unit={HERTZ}
            onChange={(rate) => edit({ rate }, 'rate')}
          />
          <SliderField
            label="Tone"
            min={40}
            max={1000}
            step={1}
            value={layer.carrier}
            unit={HERTZ}
            onChange={(carrier) => edit({ carrier }, 'carrier')}
          />
        </>
      );
    case 'pattern':
      return <PatternEditor code={layer.code} index={index} onChange={(code) => edit({ code }, 'code')} />;
  }
}

const CodeEditor = lazy(() => import('./CodeEditor.tsx'));
const MAX_PATTERN_CHARS = 4000;
const CHECK_AFTER_MS = 250;

interface PatternProps {
  code: string;
  index: number;
  onChange: (code: string) => void;
}

/** The side panel is narrow for code, so the same editor also opens large. */
function PatternEditor(props: PatternProps) {
  const [isLarge, setLarge] = useState(false);
  return (
    <>
      {!isLarge && <PatternField {...props} onExpand={() => setLarge(true)} />}
      <Dialog open={isLarge} onOpenChange={setLarge}>
        <DialogContent
          className="sm:max-w-4xl"
          aria-describedby={undefined}
          onEscapeKeyDown={escapeInsideFirst}
          onOpenAutoFocus={(event) => {
            const editor = document.querySelector<HTMLElement>('[role=dialog] .cm-content');
            if (!editor) return;
            event.preventDefault();
            editor.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle className="sr-only">Edit pattern</DialogTitle>
            <LayerName index={props.index} className="-ml-2 mr-8" />
          </DialogHeader>
          <PatternField {...props} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function PatternField({ code, index, onChange, onExpand }: PatternProps & { onExpand?: () => void }) {
  const { warnings, status } = usePlayer();
  const [problem, setProblem] = useState<CodeProblem>();
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const found = await checkPattern(code);
      if (current) setProblem(found);
    }, CHECK_AFTER_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [code]);
  const notes = warnings.filter((item) => item.layer === index);
  return (
    <Field className="gap-2">
      <div className="flex min-h-10 items-center justify-between">
        <FieldLabel id="pattern-label">Strudel pattern</FieldLabel>
        {onExpand && <IconButton icon={Maximize2} label="Edit in a larger window" onClick={onExpand} />}
      </div>
      <ScrollArea
        data-invalid={problem ? true : undefined}
        className={cn(
          onExpand ? 'max-h-[min(28rem,60dvh)] min-h-52' : 'h-[min(28rem,55dvh)]',
          'rounded-md border border-input bg-card shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 data-invalid:border-destructive',
        )}
      >
        <Suspense fallback={<pre className="px-3 py-2 font-mono text-sm whitespace-pre-wrap">{code}</pre>}>
          <CodeEditor
            value={code}
            maxLength={MAX_PATTERN_CHARS}
            problem={problem}
            labelledBy="pattern-label"
            describedBy="pattern-note"
            onChange={onChange}
          />
        </Suspense>
      </ScrollArea>
      <FieldDescription id="pattern-note" className={problem ? 'text-destructive' : undefined} role="status">
        {problem
          ? `${problem.message}${problem.position === undefined ? '' : ` (${place(code, problem.position)})`}`
          : notes.length > 0
            ? notes.map((note) => note.message).join(' ')
            : status === 'playing'
              ? 'Edits are heard as you type.'
              : 'One cycle is one bar. Ctrl+Space lists what fits here.'}{' '}
        <a href="https://strudel.cc/learn/mini-notation/" target="_blank" rel="noopener">
          How patterns work
        </a>
      </FieldDescription>
    </Field>
  );
}

function place(code: string, position: number): string {
  const lines = code.slice(0, position).split('\n');
  return `line ${lines.length}, character ${lines.at(-1)!.length + 1}`;
}

function DroneNotes({ layer, onChange }: { layer: DroneLayer; onChange: (notes: string[]) => void }) {
  const written = layer.notes.join(' ');
  const [text, setText] = useState(written);
  useEffect(() => setText(written), [written]);
  const notes = text.split(/[\s,]+/).filter(Boolean);
  const wrong = notes.find((note) => !/^[A-Ga-g](#|b)?[0-8]$/.test(note));
  const error = wrong
    ? `${wrong} is not a note. Write them like D2 or F#3.`
    : notes.length === 0
      ? 'Give at least one note.'
      : notes.length > 6
        ? 'Six notes at most.'
        : undefined;
  return (
    <TextField
      label="Notes"
      value={text}
      error={error}
      hint="Up to six, low to high, like D2 A2 D3."
      onChange={(next) => {
        setText(next);
        const list = next.split(/[\s,]+/).filter(Boolean);
        if (list.length > 0 && list.length <= 6 && list.every((note) => /^[A-Ga-g](#|b)?[0-8]$/.test(note)))
          onChange(list);
      }}
    />
  );
}

const hertz = (frequency: number) => (frequency >= 1000 ? `${frequency / 1000}k` : String(frequency));

/** Ten octave sliders, low to high. */
export function Bands({
  label,
  values,
  middle,
  min = 0,
  max,
  step,
  unit = BARE_PERCENT,
  onChange,
}: {
  label: string;
  values: readonly number[];
  middle: number;
  min?: number;
  max: number;
  step: number;
  unit?: Unit;
  onChange: (values: number[]) => void;
}) {
  return (
    <fieldset className="grid grid-cols-1 gap-2">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="grid grid-cols-10">
        {BAND_HZ.map((frequency, band) => (
          <div key={frequency} data-value-group="" className="grid justify-items-center gap-2">
            <div className="h-32">
              <Slider
                orientation="vertical"
                className="data-[orientation=vertical]:min-h-0"
                min={min}
                max={max}
                step={step}
                value={[values[band]!]}
                aria-label={`${frequency} Hz`}
                valueText={unit.format(values[band]!)}
                onDoubleClick={() =>
                  onChange(values.map((value, index) => (index === band ? middle : value)))
                }
                onValueChange={([next]) =>
                  onChange(values.map((value, index) => (index === band ? next! : value)))
                }
              />
            </div>
            <span aria-hidden="true" className="text-xs text-muted-foreground tabular-nums">
              {hertz(frequency)}
            </span>
            <ValueInput
              className="h-8 px-0 text-center"
              style={{ width: 'calc(100% - 2px)' }}
              label={`${frequency} Hz, value`}
              value={values[band]!}
              onChange={(next) => onChange(values.map((value, index) => (index === band ? next : value)))}
              min={min}
              max={max}
              step={step}
              unit={unit}
            />
          </div>
        ))}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-start"
        disabled={values.every((value) => value === middle)}
        onClick={() => onChange(values.map(() => middle))}
      >
        Flatten
      </Button>
    </fieldset>
  );
}

const DRIFT_NAMES = [
  ['off', 'Off'],
  ['soft', 'Gentle: everything wanders'],
  ['hard', 'Strong: sounds come and go'],
  ['solo', 'One sound leads at a time'],
  ['duo', 'Two sounds lead'],
  ['trio', 'Three sounds lead'],
] as const;

export function SceneInspector() {
  const { scene } = useStudio();
  const { master, drift, session } = scene;
  const editMaster = (change: Partial<Scene['master']>, key: string) =>
    studio.editScene({ master: { ...master, ...change } }, key);
  const editDrift = (change: Partial<Scene['drift']>, key?: string) =>
    studio.editScene({ drift: { ...drift, ...change } }, key);
  const editSession = (change: Partial<Scene['session']>, key: string) =>
    studio.editScene({ session: { ...session, ...change } }, key);
  const [bell, setBell] = useState(session.bell);
  useEffect(() => setBell(session.bell), [session.bell]);
  return (
    <div className="grid grid-cols-1 gap-5">
      <Field className="gap-2">
        <FieldLabel htmlFor="scene-description">Description</FieldLabel>
        <Textarea
          id="scene-description"
          className="min-h-16 resize-none"
          value={scene.description}
          maxLength={280}
          onChange={(event) => studio.editScene({ description: event.target.value }, 'description')}
        />
      </Field>

      <h3 className="mt-3 font-semibold">Evolve</h3>
      <SliderField
        label="How much it changes"
        value={scene.evolve}
        unit={EVOLVE}
        onChange={(evolve) => studio.editScene({ evolve }, 'evolve')}
        hint="Fills, new voicings and parts sitting out in music. Slow changes in noise and weather."
      />
      <Button variant="outline" onClick={() => studio.newTake()}>
        New variation
      </Button>
      <div>
        <Fold
          id="sections"
          title="Sections"
          now={scene.sections.map(({ name }, index) => name || `Section ${index + 1}`).join(', ') || 'None'}
        >
          <SectionsEditor />
        </Fold>
        <Fold id="mix" title="Mix" now={`${percent(master.level)}, ${percent(master.space)} room`}>
          <SliderField
            label="Scene level"
            value={master.level}
            onChange={(level) => editMaster({ level }, 'level')}
          />
          <SliderField
            label="Room size"
            value={master.space}
            onChange={(space) => editMaster({ space }, 'space')}
          />
          <SliderField
            label="Stereo width"
            max={2}
            value={master.width}
            onChange={(width) => editMaster({ width }, 'width')}
          />
          <SliderField
            label="Tape speed"
            min={0.5}
            max={2}
            value={master.speed}
            unit={SPEED}
            onChange={(speed) => editMaster({ speed }, 'speed')}
            hint="Changes pitch and tempo together."
          />
        </Fold>
        <Fold id="music" title="Music" now={`${TEMPO.format(scene.bpm)}, ${scene.root} ${scene.scale}`}>
          <SliderField
            label="Tempo"
            min={20}
            max={240}
            step={1}
            value={scene.bpm}
            unit={TEMPO}
            onChange={(bpm) => studio.editScene({ bpm }, 'bpm')}
          />
          <div className="grid grid-cols-[1fr_1.7fr] gap-3">
            <SelectField
              label="Key"
              value={scene.root}
              options={ROOTS.map((root) => [root, root] as const)}
              onChange={(root) => studio.editScene({ root })}
            />
            <SelectField
              label="Scale"
              value={scene.scale}
              options={names(SCALES)}
              onChange={(scale) => studio.editScene({ scale })}
            />
          </div>
          <FieldDescription>
            Used by bowls, chimes and any parts you add. Patterns keep the notes written in them.
          </FieldDescription>
        </Fold>
        <Fold id="drift" title="Drift" now={DRIFT_NAMES.find(([mode]) => mode === drift.mode)?.[1]}>
          <SelectField
            label="Automatic changes"
            value={drift.mode}
            options={DRIFT_NAMES}
            onChange={(mode) => editDrift({ mode })}
          />
          {drift.mode !== 'off' && (
            <>
              <SliderField label="Quietest" value={drift.low} onChange={(low) => editDrift({ low }, 'low')} />
              <SliderField
                label="Loudest"
                min={0.5}
                max={2}
                value={drift.high}
                onChange={(high) => editDrift({ high }, 'high')}
              />
              <SliderField
                label="Time per change"
                min={2}
                max={600}
                step={2}
                value={drift.period}
                unit={DURATION}
                onChange={(period) => editDrift({ period }, 'period')}
              />
            </>
          )}
        </Fold>
        <Fold
          id="session"
          title="Session"
          now={
            session.minutes > 0 ? `Stops after ${TIMER.format(session.minutes)}` : 'Plays until you stop it'
          }
        >
          <SliderField
            label="Stop after"
            max={240}
            step={5}
            value={session.minutes}
            unit={TIMER}
            limit={1440}
            onChange={(minutes) => studio.setTimer(minutes)}
          />
          <SliderField
            label="Fade in"
            max={60}
            step={1}
            value={session.fadeIn}
            limit={600}
            unit={DURATION}
            onChange={(fadeIn) => editSession({ fadeIn }, 'fadeIn')}
          />
          {session.minutes > 0 && (
            <SliderField
              label="Fade out"
              max={600}
              step={5}
              value={session.fadeOut}
              limit={1800}
              unit={DURATION}
              onChange={(fadeOut) => editSession({ fadeOut }, 'fadeOut')}
            />
          )}
          <TextField
            label="Bell, in minutes"
            value={bell}
            placeholder="Off"
            error={bell && !BELL_PATTERN.test(bell) ? 'Use 10, 5~15 or 25+5.' : undefined}
            hint="10 rings every ten, 5~15 at random gaps, 25+5 alternates."
            onChange={(value) => {
              setBell(value);
              if (!value || BELL_PATTERN.test(value)) editSession({ bell: value }, 'bell');
            }}
          />
        </Fold>
      </div>
    </div>
  );
}
