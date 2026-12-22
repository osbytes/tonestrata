import { suggestionsFor } from '@tonestrata/core/compose/suggest';
import { layerLabel } from '@tonestrata/core/scene';
import { cn } from 'cn';
import { ArrowUp, AudioLines, ChevronDown, ChevronUp, Mic, Minus, Plus, Square, X } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import { useAi, voiceSettings } from './ai.ts';
import { cancel, clearConversation, goTo, say, type Turn, useConversation } from './conversation.ts';
import { canDictate, staysOnDevice, useDictation } from './dictation.ts';
import { IconButton } from './fields.tsx';
import { dismissLiveProblem, startLive, useLive } from './live.ts';
import { load, save } from './storage.ts';
import { studio, useStudio } from './store.ts';

const DICTATION_KEY = 'tonestrata.dictation';
/** Longer lists of changes are cut here, since the tonestrata above show them too. */
const SHOWN_CHANGES = 6;

/** Says what to make or change, by typing or talking, and shows what came of it. */
export function Conversation({ onSettings }: { onSettings: () => void }) {
  const turns = useConversation();
  const ai = useAi();
  const { problem: liveProblem } = useLive();
  const { scene } = useStudio();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(true);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  /** Where the up arrow is in what was said before. */
  const recalled = useRef(0);
  const busy = turns.at(-1)?.status === 'working';
  const suggestions = useMemo(() => suggestionsFor(scene, turns.length), [scene, turns.length]);

  const send = (request: string) => {
    if (!request.trim()) return;
    setText('');
    recalled.current = 0;
    setOpen(true);
    void say(request);
  };
  const dictation = useDictation((heard, finished) => (finished ? send(heard) : setText(heard)));
  const problem = dictation.problem ?? liveProblem;

  const last = turns.at(-1);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [last?.id, last?.status, open]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send(text);
    } else if (event.key === 'ArrowUp' && (text === '' || recalled.current > 0)) {
      const request = turns.at(-1 - recalled.current)?.request;
      if (!request) return;
      event.preventDefault();
      recalled.current++;
      setText(request);
    }
  };

  return (
    <section aria-label="Composer" className="flex flex-none flex-col gap-2 border-t px-3 pt-2 pb-3">
      {turns.length > 0 && (
        <div className="flex min-h-0 flex-col">
          <div className="flex items-center justify-between">
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2 text-muted-foreground"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? <ChevronDown /> : <ChevronUp />} Conversation
            </Button>
            {open && (
              <Button
                variant="ghost"
                size="sm"
                className="-mr-2 text-muted-foreground"
                onClick={clearConversation}
              >
                Clear
              </Button>
            )}
          </div>
          {open && (
            <ScrollArea className="max-h-[max(6rem,22dvh)]">
              <ol className="flex flex-col gap-3 py-1 pr-3" aria-live="polite">
                {turns.map((turn) => (
                  <TurnItem key={turn.id} turn={turn} onSettings={onSettings} />
                ))}
              </ol>
              <div ref={end} />
            </ScrollArea>
          )}
        </div>
      )}
      {problem && (
        <p className="flex items-center gap-1 text-sm text-destructive" role="alert">
          <span className="flex-1">{problem}</span>
          {liveProblem && <IconButton icon={X} label="Dismiss" onClick={dismissLiveProblem} />}
        </p>
      )}
      <ScrollArea orientation="horizontal" type="scroll">
        <ul className="flex gap-2 pb-0.5" aria-label="Suggestions">
          {suggestions.map((suggestion) => (
            <li key={suggestion}>
              <Button
                variant="outline"
                size="sm"
                className="rounded-full font-normal text-muted-foreground"
                onClick={() => send(suggestion)}
              >
                {suggestion}
              </Button>
            </li>
          ))}
        </ul>
      </ScrollArea>
      <form
        className="flex items-end gap-1 rounded-xl border border-input bg-card p-1 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          send(text);
        }}
      >
        <Textarea
          ref={input}
          id="prompt"
          rows={1}
          className="max-h-32 min-h-10 flex-1 resize-none border-0 bg-transparent px-3 py-2 text-base shadow-none focus-visible:ring-0 md:text-base pointer-coarse:min-h-11 dark:bg-transparent"
          aria-label="Describe a sound, or a change to this one"
          placeholder={
            dictation.listening
              ? 'Listening…'
              : scene.layers.length === 0
                ? 'Describe a sound'
                : 'What should change?'
          }
          value={text}
          maxLength={600}
          enterKeyHint="send"
          autoComplete="off"
          onChange={(event) => {
            recalled.current = 0;
            setText(event.target.value);
          }}
          onKeyDown={onKeyDown}
        />
        {canDictate && <DictateButton {...dictation} />}
        <LiveButton ready={voiceSettings(ai) !== undefined} onSettings={onSettings} />
        {busy ? (
          <Button
            type="button"
            size="icon"
            aria-label="Stop composing"
            title="Stop composing"
            onClick={cancel}
          >
            <Square />
          </Button>
        ) : (
          <Button type="submit" size="icon" aria-label="Send" title="Send" disabled={!text.trim()}>
            <ArrowUp />
          </Button>
        )}
      </form>
    </section>
  );
}

function DictateButton({
  listening,
  start,
  stop,
}: {
  listening: boolean;
  start: () => Promise<void>;
  stop: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const begin = async () => {
    if (listening) return stop();
    // Said once, before the first word is heard. Speech that stays on the device needs no warning.
    if (load(DICTATION_KEY, z.boolean(), false) || (await staysOnDevice())) return start();
    setAsking(true);
  };
  return (
    <Popover open={asking} onOpenChange={setAsking}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-pressed={listening}
          aria-label={listening ? 'Stop listening' : 'Dictate'}
          title={listening ? 'Stop listening' : 'Dictate'}
          className={cn(
            listening && 'bg-destructive text-background hover:bg-destructive hover:text-background',
          )}
          onClick={(event) => {
            event.preventDefault();
            void begin();
          }}
        >
          {listening ? <Square /> : <Mic />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid gap-3 text-sm">
        <p>
          Your browser turns speech into text, and may send the recording to its maker to do so. Tonestrata
          only gets the text.
        </p>
        <Button
          type="button"
          onClick={() => {
            save(DICTATION_KEY, true);
            setAsking(false);
            void start();
          }}
        >
          Start dictating
        </Button>
      </PopoverContent>
    </Popover>
  );
}

function LiveButton({ ready, onSettings }: { ready: boolean; onSettings: () => void }) {
  const button = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Talk live"
      title="Talk live"
      onClick={ready ? () => void startLive() : undefined}
    >
      <AudioLines />
    </Button>
  );
  if (ready) return button;
  return (
    <Popover>
      <PopoverTrigger asChild>{button}</PopoverTrigger>
      <PopoverContent align="end" className="grid gap-3 text-sm">
        <p className="font-medium">Talk while it plays</p>
        <p>
          A voice model listens, answers and changes the scene as you speak. It needs your own OpenAI, Google
          or xAI key, and the provider charges by the minute.
        </p>
        <Button type="button" onClick={onSettings}>
          Set up live voice
        </Button>
      </PopoverContent>
    </Popover>
  );
}

function TurnItem({ turn, onSettings }: { turn: Turn; onSettings: () => void }) {
  return (
    <li className="flex flex-col gap-1.5 text-sm">
      <p className="flex max-w-[85%] items-center gap-2 self-end rounded-2xl rounded-br-sm bg-secondary px-3 py-1.5 wrap-anywhere">
        {turn.live && <AudioLines className="size-4 flex-none" aria-label="Spoken" />}
        {turn.request}
      </p>
      <div className="flex max-w-[92%] flex-col items-start gap-1.5">
        <Answer turn={turn} onSettings={onSettings} />
      </div>
    </li>
  );
}

function Answer({ turn, onSettings }: { turn: Turn; onSettings: () => void }) {
  const { scene } = useStudio();
  const ai = useAi();
  const { status, before, after, mode, changes, reply, notes, ignored, problem } = turn;
  if (status === 'working')
    return (
      <p className="text-muted-foreground motion-safe:animate-pulse">
        {ai.mode === 'off' ? 'Composing…' : 'Composing. A model on your own computer can take a minute.'}
      </p>
    );
  if (status === 'failed')
    return (
      <>
        <p className="text-destructive">{problem}</p>
        {turn.needsSetup && (
          <Button variant="outline" size="sm" onClick={onSettings}>
            Open settings
          </Button>
        )}
      </>
    );
  const shown = changes.slice(0, SHOWN_CHANGES);
  return (
    <>
      {reply && <p>{reply}</p>}
      {after && mode === 'new' && (
        <p>
          <span className="font-medium">{after.title}</span>
          <span className="text-muted-foreground">: {after.layers.map(layerLabel).join(', ')}</span>
        </p>
      )}
      {after && mode === 'edit' && shown.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {shown.map(({ kind, what, how }, index) => (
            <li key={index} className="flex items-center gap-1 rounded-md border px-2 py-0.5">
              {kind === 'added' && <Plus className="size-3.5" aria-label="Added" />}
              {kind === 'removed' && <Minus className="size-3.5" aria-label="Removed" />}
              <span className={cn('font-medium', kind === 'removed' && 'line-through')}>{what}</span>
              {how && <span className="text-muted-foreground">{how}</span>}
            </li>
          ))}
          {changes.length > shown.length && (
            <li className="px-1 py-0.5 text-muted-foreground">and {changes.length - shown.length} more</li>
          )}
        </ul>
      )}
      {after && mode === 'edit' && changes.length === 0 && !reply && <p>That changed nothing.</p>}
      {notes.map((note) => (
        <p key={note} className="text-muted-foreground">
          {note}
        </p>
      ))}
      {ignored.length > 0 && (
        <p className="text-muted-foreground">Not understood: {ignored.slice(0, 8).join(', ')}</p>
      )}
      {after && (mode === 'new' || changes.length > 0) && (
        <div className="flex flex-wrap gap-1">
          {scene === before ? (
            <Button variant="outline" size="sm" onClick={() => goTo(after)}>
              Redo
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => goTo(before)}>
              {scene === after ? 'Undo' : 'Back to before this'}
            </Button>
          )}
          {mode === 'new' && scene === after && before.layers.length > 0 && !turn.live && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                studio.undo();
                void say(turn.request, { keepScene: before });
              }}
            >
              Add to {before.title} instead
            </Button>
          )}
        </div>
      )}
    </>
  );
}
