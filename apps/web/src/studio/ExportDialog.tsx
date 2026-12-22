import { standaloneHtml } from '@tonestrata/core/exporters/embeds';
import { FORMAT_INFO, type Format } from '@tonestrata/core/exporters/formats';
import { fileName } from '@tonestrata/core/exporters/names';
import { toStrudelUrl } from '@tonestrata/core/exporters/strudel';
import { toZip } from '@tonestrata/core/exporters/zip';
import { type LoopPlan, ownSeconds } from '@tonestrata/core/loop';
import type { Scene } from '@tonestrata/core/scene';
import { useEffect, useId, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Progress } from '@/components/ui/progress';
import type { ServerInfo } from './ai.ts';
import { Combobox } from './Combobox.tsx';
import { SelectField, SwitchField } from './fields.tsx';
import { isLocal } from './hosts.ts';
import { useStudio } from './store.ts';
import { download, exportInWorker, planLoopInWorker } from './tools.ts';

type Choice = Format | 'html';

const HTML_INFO = { label: 'Web page', hint: 'One file that plays offline', timed: false };
const infoFor = (choice: Choice) => (choice === 'html' ? HTML_INFO : FORMAT_INFO[choice]);

const GROUPS: readonly (readonly [string, readonly Choice[]])[] = [
  ['Audio', ['mp3', 'wav']],
  ['For a DAW', ['stems', 'dawproject', 'midi']],
  ['Code and pages', ['strudel', 'json', 'html']],
];
const FORMAT_OPTIONS = GROUPS.flatMap(([group, choices]) =>
  choices.map((value) => ({ value, group, label: infoFor(value).label, hint: infoFor(value).hint })),
);

const LENGTHS = [
  ['30', '30 seconds'],
  ['60', '1 minute'],
  ['120', '2 minutes'],
  ['300', '5 minutes'],
  ['600', '10 minutes'],
  ['1800', '30 minutes'],
  ['3600', '1 hour'],
] as const;
type Length = (typeof LENGTHS)[number][0] | 'whole';

/** Bytes in a second of 24-bit stereo audio at 48 kHz. */
const WAV_RATE = 288_000;
/** Finished files wait in memory until all are done, so their total size sets the longest length. */
const MAX_TOTAL_BYTES = 1e9;
const AT_ONCE = 3;

function bytesPerSecond(choice: Choice, layers: number): number {
  if (choice === 'mp3') return 24_000;
  if (choice === 'wav') return WAV_RATE;
  // One uncompressed file for each sound.
  return choice === 'stems' || choice === 'dawproject' ? WAV_RATE * layers : 0;
}

interface MadeFile {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

/** `open` is false while an export goes on behind the closed dialog. */
export function ExportDialog({ server, open }: { server: ServerInfo; open: boolean }) {
  const { scene } = useStudio();
  const [chosen, setChosen] = useState<readonly Choice[]>(['mp3']);
  const [length, setLength] = useState<Length>('whole');
  const [loop, setLoop] = useState(true);
  const [progress, setProgress] = useState<{ done: number; finished: number }>();
  const [result, setResult] = useState<{ saved?: string; problems: string[] }>();
  const abort = useRef<AbortController>(undefined);
  useEffect(() => () => abort.current?.abort(), []);

  const layers = scene.layers.filter((layer) => !layer.mute).length;
  const rate = chosen.reduce((total, choice) => total + bytesPerSecond(choice, layers), 0);
  const fits = (value: number) => value * rate <= MAX_TOTAL_BYTES;
  const own = ownSeconds(scene);
  const fixed = LENGTHS.filter(([value], index) => index === 0 || fits(Number(value)));
  const lengths: (readonly [Length, string])[] = [
    ...(own && fits(own) ? [['whole', `All sections (${clock(own)})`] as const] : []),
    ...fixed,
  ];
  const usual = own && fits(own) ? 'whole' : '120';
  const wanted = length === 'whole' ? usual : length;
  const chosenLength = lengths.some(([value]) => value === wanted) ? wanted : lengths.at(-1)![0];
  const seconds = chosenLength === 'whole' ? own! : Number(chosenLength);
  const timed = chosen.some((choice) => infoFor(choice).timed);

  const hints: string[] = [];
  if (fixed.length < LENGTHS.length) hints.push('For something longer, choose fewer formats, or only MP3.');

  const plan = useLoopPlan(scene, seconds, open && timed && loop);

  const run = async () => {
    const controller = new AbortController();
    abort.current = controller;
    setResult(undefined);
    const made: (MadeFile | undefined)[] = [];
    const failed: (string | undefined)[] = [];
    const parts = chosen.map(() => 0);
    let finished = 0;
    const show = () =>
      setProgress({ done: parts.reduce((total, part) => total + part, 0) / parts.length, finished });
    const queue = [...chosen.entries()];
    const work = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const [index, choice] = next;
        try {
          made[index] = await make(
            scene,
            choice,
            { seconds, loop },
            server.origin,
            controller.signal,
            (part) => {
              parts[index] = part;
              show();
            },
          );
        } catch (error) {
          if (controller.signal.aborted) return;
          // One format that cannot be made should not lose the others.
          const reason = error instanceof Error ? error.message : 'the export failed.';
          failed[index] = `${infoFor(choice).label}: ${reason}`;
        }
        parts[index] = 1;
        finished++;
        show();
      }
    };
    show();
    try {
      await Promise.all(Array.from({ length: AT_ONCE }, work));
      if (controller.signal.aborted) return;
      const files = made.filter((file) => file !== undefined);
      const problems = failed.filter((problem) => problem !== undefined);
      const [first] = files;
      if (!first) {
        setResult({ problems });
        return;
      }
      const file =
        files.length === 1
          ? first
          : { name: `${fileName(scene.title)}.zip`, mime: 'application/zip', bytes: toZip(files) };
      download(file.name, file.bytes, file.mime);
      setResult({ saved: file.name, problems });
    } finally {
      setProgress(undefined);
    }
  };

  return (
    <DialogContent aria-describedby={undefined}>
      <DialogHeader>
        <DialogTitle>Export</DialogTitle>
      </DialogHeader>
      <FormatPicker
        chosen={chosen}
        disabled={progress !== undefined}
        onChange={(next) => {
          setChosen(next);
          setResult(undefined);
        }}
      />
      {chosen.includes('html') && (
        <FieldDescription>
          The web page links back to this scene at {server.origin}.
          {isLocal(server.origin) && ' That address only opens on this computer.'}
        </FieldDescription>
      )}
      {timed && (
        <SelectField
          label="Length"
          value={chosenLength}
          options={lengths}
          onChange={setLength}
          hint={hints.join(' ') || undefined}
        />
      )}
      {timed && (
        <SwitchField
          label="Seamless loop"
          checked={loop}
          onChange={setLoop}
          hint={loop ? (plan ? describeLoop(plan) : 'Finding where it repeats.') : describeTake(scene)}
        />
      )}
      {progress && (
        <div className="grid gap-2">
          <Progress value={progress.done * 100} aria-label="Export progress" />
          <p className="text-sm text-muted-foreground">
            {chosen.length === 1
              ? `Making ${infoFor(chosen[0]!).label}`
              : `${progress.finished} of ${chosen.length} done`}
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {progress ? (
          <Button variant="outline" onClick={() => abort.current?.abort()}>
            Cancel
          </Button>
        ) : (
          <Button disabled={chosen.length === 0 || scene.layers.length === 0} onClick={() => void run()}>
            {chosen.length === 0
              ? 'Export'
              : chosen.length === 1
                ? `Export ${infoFor(chosen[0]!).label}`
                : `Export ${chosen.length} formats`}
          </Button>
        )}
        {chosen.includes('strudel') && (
          <Button variant="outline" asChild>
            <a href={toStrudelUrl(scene)} target="_blank" rel="noopener">
              Open at strudel.cc
            </a>
          </Button>
        )}
      </div>
      {chosen.includes('strudel') && (
        <p className="text-sm text-muted-foreground">
          In Strudel code, patterns carry over exactly. Rain, noise and drones become close imitations.
        </p>
      )}
      <div role="status" className="grid gap-1 text-sm empty:hidden">
        {result?.saved && <p>Saved {result.saved}</p>}
        {result?.problems.map((problem) => (
          <p key={problem} className="text-destructive">
            {problem}
          </p>
        ))}
      </div>
    </DialogContent>
  );
}

function useLoopPlan(scene: Scene, seconds: number, wanted: boolean): LoopPlan | undefined {
  const [plan, setPlan] = useState<LoopPlan>();
  useEffect(() => {
    setPlan(undefined);
    if (!wanted) return;
    const controller = new AbortController();
    planLoopInWorker(scene, seconds, controller.signal).then(setPlan, () => undefined);
    return () => controller.abort();
  }, [scene, seconds, wanted]);
  return plan;
}

const listOf = (names: string[]) => new Intl.ListFormat('en').format(names);

function clock(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Without a loop nothing has to come round again, so a longer file simply keeps changing. */
function describeTake(scene: Scene): string {
  return scene.evolve > 0 ? 'Keeps changing to the end, then fades.' : 'Ends with a short fade.';
}

function describeLoop({ seconds, bars, period, sections, varied, cut }: LoopPlan): string {
  const time = clock(seconds);
  const sentences: string[] = [];
  if (bars === undefined) sentences.push(`Repeats after ${time}, with the end blended into the start.`);
  else {
    const passes = period ? bars / period : 0;
    const times = passes === 1 ? '' : `${passes} times through `;
    if (sections === 'whole') sentences.push(`${time} long: ${times}all sections.`);
    else if (period && period > 1) sentences.push(`${time} long: ${times}the ${period}-bar pattern.`);
    else sentences.push(`${time} long: ${bars} ${bars === 1 ? 'bar' : 'bars'}.`);
  }
  if (sections === 'cut')
    sentences.push('Too short for all sections, so it goes back to the first one early.');
  if (varied.length > 0)
    sentences.push(
      `${varied.length > 3 ? 'Most sounds' : listOf(varied)} ${varied.length === 1 ? 'varies' : 'vary'} throughout, the same way each time round. A longer loop holds more variety.`,
    );
  if (cut.length > 0)
    sentences.push(
      `${listOf(cut)} ${cut.length === 1 ? 'needs' : 'need'} longer to repeat, so ${cut.length === 1 ? 'it starts' : 'they start'} again early.`,
    );
  return sentences.join(' ');
}

function FormatPicker({
  chosen,
  onChange,
  disabled,
}: {
  chosen: readonly Choice[];
  onChange: (chosen: readonly Choice[]) => void;
  disabled: boolean;
}) {
  const id = useId();
  return (
    <Field className="gap-2">
      <FieldLabel htmlFor={id}>Formats</FieldLabel>
      <Combobox
        id={id}
        label="Formats"
        multiple
        value={chosen}
        options={FORMAT_OPTIONS}
        onChange={onChange}
        disabled={disabled}
        className="h-auto min-h-10 px-2 py-1.5 pointer-coarse:h-auto pointer-coarse:min-h-11"
      >
        <span className="flex flex-wrap gap-1">
          {chosen.length === 0 && <span className="px-1 text-muted-foreground">Choose formats</span>}
          {chosen.map((choice) => (
            <Badge key={choice} variant="secondary" className="text-sm font-medium">
              {infoFor(choice).label}
            </Badge>
          ))}
        </span>
      </Combobox>
      {chosen.length > 1 && <FieldDescription>Saved together in one zip file.</FieldDescription>}
    </Field>
  );
}

async function make(
  scene: Scene,
  choice: Choice,
  timing: { seconds: number; loop: boolean },
  origin: string,
  signal: AbortSignal,
  onProgress: (done: number) => void,
): Promise<MadeFile> {
  if (choice !== 'html') return exportInWorker(scene, choice, timing, { signal, onProgress });
  const response = await fetch('/embed/tonestrata-player.js', { signal });
  if (!response.ok) throw new Error('The player script is missing. Run pnpm build first.');
  const page = standaloneHtml(scene, await response.text(), origin);
  return { name: `${fileName(scene.title)}.html`, mime: 'text/html', bytes: new TextEncoder().encode(page) };
}
