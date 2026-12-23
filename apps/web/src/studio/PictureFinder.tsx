import { chosenPictures, type FoundPicture, pictureSearch } from '@tonestrata/core/find-pictures';
import type { PictureKind } from '@tonestrata/core/scene';
import { LoaderCircle, Play, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { TextField, ToggleField } from './fields.tsx';
import { findOnce, showFound } from './picture.ts';
import { useStudio } from './store.ts';

export const PICTURE_KIND_NAMES = [
  ['image', 'Image'],
  ['video', 'Video'],
] as const satisfies readonly (readonly [PictureKind, string])[];

const PAGE = 9;

type Result = { name: string } & ({ found: FoundPicture[] } | { problem: string });

/** Offers the pictures chosen by hand for what is in the scene. Only a search asks the libraries, and sends them its words. */
export function PictureFinder({ onDone }: { onDone?: () => void }) {
  const { scene } = useStudio();
  const suggested = pictureSearch(scene);
  const [typed, setTyped] = useState<string>();
  const [asked, setAsked] = useState<string>();
  const [kind, setKind] = useState<PictureKind>('image');
  const [shown, setShown] = useState(PAGE);
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<Result>();
  const chosen = useMemo(() => chosenPictures(kind, suggested), [kind, suggested]);
  const name = `${kind}:${asked}:${round}`;

  useEffect(() => {
    if (!asked) return;
    let current = true;
    findOnce(kind, asked).then(
      (found) => {
        if (!current) return;
        setResult({ name, found });
        // The first ones are those already seen when it looked for more of the same.
        setShown(PAGE + (asked === suggested ? chosen.length : 0));
      },
      (reason: Error) => current && setResult({ name, problem: reason.message }),
    );
    return () => {
      current = false;
    };
  }, [name]);

  const waiting = asked !== undefined && result?.name !== name;
  const problem = asked && !waiting && result && 'problem' in result ? result.problem : undefined;
  const found = asked && result && 'found' in result ? result.found : chosen;
  return (
    <section className="grid gap-4" aria-label="Pictures that suit this scene" aria-busy={waiting}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          setAsked(typed === undefined ? suggested : typed.trim() || undefined);
          if (!typed?.trim()) setTyped(undefined);
          if (typed !== undefined) setShown(PAGE);
          setRound((before) => before + 1);
        }}
      >
        <TextField
          label="Pictures that suit this scene"
          value={typed ?? suggested}
          maxLength={200}
          hint="Chosen for the title, description and sounds. To find others, these words go to Wikimedia Commons and Openverse, which share pictures under open licences."
          onChange={setTyped}
        />
        <div className="flex flex-wrap items-end gap-2">
          <ToggleField label="Kind" value={kind} options={PICTURE_KIND_NAMES} onChange={setKind} />
          <Button type="submit" variant="outline" disabled={waiting}>
            {waiting ? <LoaderCircle className="animate-spin motion-reduce:animate-none" /> : <Search />}
            {waiting ? 'Looking…' : typed === undefined ? 'Find more' : 'Search'}
          </Button>
        </div>
      </form>
      {problem && <FieldError>{problem}</FieldError>}
      {!waiting && !problem && found.length === 0 && (
        <p role="status">Nothing found. Try other words, or fewer.</p>
      )}
      {found.length > 0 && (
        <ul
          className="grid grid-cols-2 gap-2 data-[waiting=true]:opacity-50 sm:grid-cols-3"
          data-waiting={waiting}
        >
          {found.slice(0, shown).map((picture) => (
            <li key={picture.source}>
              <button
                type="button"
                className="relative block aspect-video w-full overflow-hidden rounded-md bg-muted outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                aria-label={`Use ${picture.description || 'this picture'}`}
                title={`${picture.description}\n${picture.credit}`}
                onClick={() => {
                  showFound(picture);
                  onDone?.();
                }}
              >
                <img
                  src={picture.preview}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="size-full object-cover"
                />
                {picture.kind === 'video' && (
                  <span className="absolute bottom-1 left-1 rounded-full bg-background/90 p-1.5">
                    <Play className="size-3" aria-hidden="true" />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!waiting && !problem && asked === suggested && found.length === chosen.length && (
        <p role="status">Nothing more found. Try again in a minute, or other words.</p>
      )}
      {found.length > shown && (
        <Button variant="ghost" className="justify-self-start" onClick={() => setShown(shown + PAGE)}>
          Show more
        </Button>
      )}
    </section>
  );
}
