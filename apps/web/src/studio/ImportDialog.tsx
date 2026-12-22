import type { Imported } from '@tonestrata/core/importers/types';
import { FileUp } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import { studio } from './store.ts';
import { importInWorker } from './tools.ts';

export function openImported({ scene, notes }: Imported): void {
  studio.open(scene, [`Imported ${scene.title}.`, ...notes].join(' '));
}

export function ImportDialog({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const run = async (read: () => Promise<Imported>) => {
    setBusy(true);
    setError(undefined);
    try {
      openImported(await read());
      onDone();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This could not be imported.');
    } finally {
      setBusy(false);
    }
  };
  const readFile = (file: File | undefined) => file && void run(() => importInWorker(file));
  return (
    <DialogContent aria-describedby={undefined}>
      <DialogHeader>
        <DialogTitle>Import</DialogTitle>
      </DialogHeader>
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
          readFile(event.dataTransfer.files[0]);
        }}
      >
        <input type="file" className="sr-only" onChange={(event) => readFile(event.target.files?.[0])} />
        <span className="flex items-center gap-2 text-base font-medium">
          <FileUp className="size-5" aria-hidden="true" />
          {busy ? 'Reading…' : 'Choose a file, or drop one here'}
        </span>
        <span className="text-muted-foreground">
          MIDI, scene JSON, Strudel code, or audio. Files exported from Tonestrata reopen exactly. Any other
          recording becomes noise with the same balance.
        </span>
      </label>
      <form
        className="grid justify-items-start gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => (await import('@tonestrata/core/importers/index')).importText(text));
        }}
      >
        <Field className="gap-2">
          <FieldLabel htmlFor="import-text">Or paste a link or code</FieldLabel>
          <ScrollArea className="max-h-60 rounded-md border border-input bg-card focus-within:ring-[3px] focus-within:ring-ring/50">
            <Textarea
              id="import-text"
              className="min-h-28 resize-none border-0 font-mono text-sm break-all shadow-none focus-visible:ring-0"
              value={text}
              spellCheck={false}
              placeholder="A Tonestrata, strudel.cc or myNoise link, or Strudel code"
              onChange={(event) => setText(event.target.value)}
            />
          </ScrollArea>
          {error && <FieldError>{error}</FieldError>}
        </Field>
        <Button type="submit" disabled={!text.trim() || busy}>
          Import text
        </Button>
      </form>
    </DialogContent>
  );
}
