import { PROVIDERS } from '@tonestrata/core/models';
import { isKept, pictureIdea } from '@tonestrata/core/picture';
import { PICTURE_PROVIDERS } from '@tonestrata/core/picture-models';
import type { PictureKind } from '@tonestrata/core/scene';
import { ImageUp, LoaderCircle, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { pictureSettings, useAi } from './ai.ts';
import { IconButton, TextField, ToggleField } from './fields.tsx';
import { ModelPicker } from './ModelPicker.tsx';
import { PICTURE_KIND_NAMES, PictureFinder } from './PictureFinder.tsx';
import {
  addPictureFile,
  makePicture,
  removePicture,
  showPicture,
  showPictureAt,
  stopMaking,
  useMaking,
} from './picture.ts';
import { forgetPicture, type KeptPicture, listPictures, restorePicture } from './pictures.ts';
import { studio, useStudio } from './store.ts';
import { escapeInsideFirst } from './suggestions.ts';

/** Picks what the picture view shows: a file, an address, or something a model makes. */
export function PictureDialog({ onDone }: { onDone: () => void }) {
  const { scene } = useStudio();
  const { picture } = scene;
  const [error, setError] = useState<string>();
  const [address, setAddress] = useState(picture.source.startsWith('https:') ? picture.source : '');
  const [kind, setKind] = useState<PictureKind>(picture.source ? picture.kind : 'image');
  const [over, setOver] = useState(false);
  const [checking, setChecking] = useState(false);

  const addFile = async (file: File | undefined) => {
    if (!file) return;
    setError(undefined);
    try {
      await addPictureFile(file);
      onDone();
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  return (
    <DialogContent
      aria-describedby={undefined}
      onEscapeKeyDown={escapeInsideFirst}
      onOpenAutoFocus={(event) => {
        // The first field is already filled in, and focus there would bring up a phone's keyboard.
        event.preventDefault();
        (event.currentTarget as HTMLElement).focus();
      }}
    >
      <DialogHeader>
        <DialogTitle>Picture</DialogTitle>
      </DialogHeader>
      <PictureFinder onDone={onDone} />
      <label
        className="grid cursor-pointer gap-1 rounded-lg border border-dashed border-input p-6 text-sm focus-within:ring-[3px] focus-within:ring-ring/50 hover:bg-accent data-[over=true]:bg-accent"
        data-over={over}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOver(false);
          void addFile(event.dataTransfer.files[0]);
        }}
      >
        <input
          type="file"
          accept="image/*,video/*"
          className="sr-only"
          onChange={(event) => {
            void addFile(event.target.files?.[0]);
            // So that choosing the same file again counts as a change.
            event.target.value = '';
          }}
        />
        <span className="flex items-center gap-2 text-base font-medium">
          <ImageUp className="size-5" aria-hidden="true" /> Choose an image or video, or drop one here
        </span>
        <span className="text-muted-foreground">
          Files stay in this browser. People you send the link to see the layers instead.
        </span>
      </label>
      {error && <FieldError>{error}</FieldError>}

      <form
        className="grid gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          setError(undefined);
          setChecking(true);
          try {
            await showPictureAt(address);
            onDone();
          } catch (reason) {
            setError((reason as Error).message);
          } finally {
            setChecking(false);
          }
        }}
      >
        <TextField
          label="Or its address on the web"
          type="url"
          value={address}
          placeholder="https://…"
          hint="Travels in the link. It is fetched from its own site when someone looks at it."
          onChange={setAddress}
        />
        <Button
          type="submit"
          variant="outline"
          className="justify-self-start"
          disabled={checking || !address.trim()}
        >
          {checking ? 'Checking…' : 'Use address'}
        </Button>
      </form>

      <Maker kind={kind} onKind={setKind} onDone={onDone} />
      <Kept onDone={onDone} />

      {picture.source && (
        <>
          <TextField
            label="Description"
            value={picture.description}
            maxLength={300}
            hint={`For people who cannot see it.${isKept(picture) ? '' : ' It travels in the link too.'}`}
            onChange={(description) =>
              studio.editScene({ picture: { ...picture, description } }, 'picture.description')
            }
          />
          <Button
            variant="outline"
            className="justify-self-start"
            onClick={() => {
              removePicture();
              onDone();
            }}
          >
            <Trash2 /> Remove picture
          </Button>
        </>
      )}
    </DialogContent>
  );
}

function Maker({
  kind,
  onKind,
  onDone,
}: {
  kind: PictureKind;
  onKind: (kind: PictureKind) => void;
  onDone: () => void;
}) {
  const { scene } = useStudio();
  const making = useMaking();
  const settings = pictureSettings(kind, useAi());
  const id = useId();
  const [prompt, setPrompt] = useState(() => pictureIdea(scene));
  const working = making.status === 'working';
  const makers = PICTURE_PROVIDERS[kind].filter((provider) => !PROVIDERS[provider].local);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await makePicture(kind, prompt.trim())) onDone();
      }}
    >
      <h3 className="mt-2 font-semibold">Make one with a model</h3>
      <ToggleField label="Kind" value={kind} options={PICTURE_KIND_NAMES} onChange={onKind} />
      <ModelPicker key={kind} kind={kind} />
      <Field className="gap-2">
        <FieldLabel htmlFor={id}>What to show</FieldLabel>
        <Textarea
          id={id}
          className="min-h-20 resize-none"
          value={prompt}
          maxLength={1000}
          onChange={(event) => setPrompt(event.target.value)}
        />
        <FieldDescription>
          {settings?.model
            ? `Only these words go to ${PROVIDERS[settings.provider].title}, which may charge your account.${kind === 'video' ? ' A video costs more and can take minutes.' : ''}`
            : `Needs a key from ${new Intl.ListFormat('en', { type: 'disjunction' }).format(makers.map((provider) => PROVIDERS[provider].title))}.`}
        </FieldDescription>
      </Field>
      {making.status === 'failed' && <FieldError>{making.problem}</FieldError>}
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={working || !settings?.model || !prompt.trim()}>
          {working ? <LoaderCircle className="animate-spin motion-reduce:animate-none" /> : <Sparkles />}
          {working ? `Making the ${making.kind}…` : `Make ${kind === 'image' ? 'an image' : 'a video'}`}
        </Button>
        {working && (
          <Button type="button" variant="ghost" onClick={stopMaking}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

/** Files added or made before, to use again or delete. */
function Kept({ onDone }: { onDone: () => void }) {
  const [pictures, setPictures] = useState<readonly (KeptPicture & { address: string })[]>([]);
  const [round, setRound] = useState(0);
  const { status } = useMaking();
  useEffect(() => {
    let current = true;
    let addresses: string[] = [];
    listPictures().then(
      (found) => {
        if (!current) return;
        const shown = found.map((item) => ({ ...item, address: URL.createObjectURL(item.file) }));
        addresses = shown.map(({ address }) => address);
        setPictures(shown);
      },
      () => undefined,
    );
    return () => {
      current = false;
      for (const address of addresses) URL.revokeObjectURL(address);
    };
  }, [round, status]);
  if (pictures.length === 0) return null;
  const remove = async (item: KeptPicture) => {
    await forgetPicture(item.id);
    setRound((before) => before + 1);
    studio.notify('Deleted from this browser', () => {
      void restorePicture(item).then(() => setRound((before) => before + 1));
    });
  };
  return (
    <section className="grid gap-2" aria-labelledby="kept-pictures">
      <h3 id="kept-pictures" className="mt-2 font-semibold">
        Kept in this browser
      </h3>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {pictures.map((item) => {
          const name = item.description || (item.kind === 'video' ? 'Video' : 'Image');
          return (
            <li key={item.id} className="relative aspect-video overflow-hidden rounded-md bg-muted">
              <button
                type="button"
                className="size-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
                aria-label={`Use ${name}`}
                title={name}
                onClick={() => {
                  showPicture(item);
                  onDone();
                }}
              >
                {item.kind === 'video' ? (
                  <video src={item.address} muted preload="metadata" className="size-full object-cover" />
                ) : (
                  <img src={item.address} alt="" className="size-full object-cover" />
                )}
              </button>
              <IconButton
                icon={Trash2}
                label={`Delete ${name}`}
                className="absolute top-1 right-1 bg-background/90"
                onClick={() => void remove(item)}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
