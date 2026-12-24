import { strataSvg } from '@tonestrata/core/cover';
import {
  linksFor,
  SNIPPET_INFO,
  SNIPPETS,
  type SnippetName,
  snippetFor,
} from '@tonestrata/core/exporters/embeds';
import { isKept } from '@tonestrata/core/picture';
import type { Scene } from '@tonestrata/core/scene';
import { encodeScene, MAX_PAYLOAD_CHARS } from '@tonestrata/core/share';
import { Check, Link, Send, Share2 } from 'lucide-react';
import { type RefObject, useEffect, useId, useMemo, useRef, useState } from 'react';
import { encode } from 'uqr';
import { Button } from '@/components/ui/button';
import { DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import type { ServerInfo } from './ai.ts';
import { Fold } from './Fold.tsx';
import { SelectField } from './fields.tsx';
import { isLocal } from './hosts.ts';
import { useStudio } from './store.ts';

export function ShareDialog({ server }: { server: ServerInfo }) {
  const { scene } = useStudio();
  const [snippet, setSnippet] = useState<SnippetName>('iframe');
  const links = linksFor(scene, server.origin);
  if (encodeScene(scene).length > MAX_PAYLOAD_CHARS)
    return (
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Share</DialogTitle>
        </DialogHeader>
        <p>
          This scene is too big for a link. Shorten its patterns, or export it as a scene file and send that.
        </p>
      </DialogContent>
    );
  const link = server.online && !links.chatTooLong ? links.chat : links.studio;
  return (
    <DialogContent aria-describedby={undefined}>
      <DialogHeader>
        <DialogTitle>Share</DialogTitle>
      </DialogHeader>
      <Card scene={scene} />
      <div className="grid gap-2">
        <CopyButton value={link} />
        <p className="text-sm text-pretty text-muted-foreground">
          Whoever opens it can press Play, then change a copy of their own. There is nothing to install, and
          no account.
          {isLocal(server.origin) && ' This address only opens on this computer.'}
          {server.online &&
            links.chatTooLong &&
            ' It is too big for Discord and Telegram: send the MP3 there.'}
        </p>
      </div>
      {isKept(scene.picture) && (
        <p className="text-sm text-muted-foreground">
          The picture stays in this browser, so others see the layers. To share one, give its address on the
          web instead.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {typeof navigator.share === 'function' && (
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => void navigator.share({ title: scene.title, url: link }).catch(() => undefined)}
          >
            <Share2 /> Send to an app
          </Button>
        )}
        {server.online && !links.chatTooLong && (
          <Button variant="outline" className="flex-1" asChild>
            <a
              href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(scene.title)}`}
              target="_blank"
              rel="noopener"
            >
              <Send /> Telegram
            </a>
          </Button>
        )}
      </div>
      <div>
        <Fold id="share-code" title="Code to scan" now="For a phone nearby">
          <ScanCode value={link} />
        </Fold>
        <Fold id="share-embed" title="Put it on a page" now="Website, forum, stream">
          <SelectField
            label="Embed on"
            value={snippet}
            options={SNIPPETS.map((name) => [name, SNIPPET_INFO[name].label] as const)}
            hint={SNIPPET_INFO[snippet].hint}
            onChange={setSnippet}
          />
          <CopyField key={snippet} label="Code" value={snippetFor(snippet, scene, server.origin)} multiline />
          {!server.online && (
            <FieldDescription>
              Covers and audio links need the Tonestrata server, which is not running here.
            </FieldDescription>
          )}
        </Fold>
        <Fold id="share-links" title="Other links" now={server.online ? 'Private, audio' : 'Private'}>
          <CopyField
            label="Private link"
            value={links.studio}
            hint="Holds the whole scene in a part of the address that browsers never send to a server. Chats show no preview of it."
          />
          {server.online && (
            <CopyField
              label="Audio"
              value={links.mp3}
              hint="Two minutes as an MP3, for players that take a link."
            />
          )}
        </Fold>
      </div>
    </DialogContent>
  );
}

/** What the others will see, so it is worth a look before it goes. */
function Card({ scene }: { scene: Scene }) {
  const picture = useMemo(() => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 380">${strataSvg(scene, 1200, 380)}</svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }, [scene]);
  return (
    <figure className="overflow-hidden rounded-lg border bg-card">
      <figcaption className="px-4 py-3">
        <span className="block text-lg leading-tight font-semibold wrap-anywhere">{scene.title}</span>
        {scene.description && (
          <span className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{scene.description}</span>
        )}
      </figcaption>
      <img src={picture} alt="" className="block aspect-[1200/380] w-full" />
    </figure>
  );
}

function CopyButton({ value }: { value: string }) {
  const [state, setState] = useState<'ready' | 'copied' | 'refused'>('ready');
  useEffect(() => {
    if (state !== 'copied') return;
    const timer = setTimeout(() => setState('ready'), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  if (state === 'refused')
    return (
      <CopyField label="Link" value={value} hint="This browser refused to copy. Select the link instead." />
    );
  return (
    <Button
      size="lg"
      className="w-full pointer-coarse:h-12"
      onClick={() =>
        void navigator.clipboard.writeText(value).then(
          () => setState('copied'),
          () => setState('refused'),
        )
      }
    >
      {state === 'copied' ? <Check /> : <Link />}
      <span role="status">{state === 'copied' ? 'Link copied' : 'Copy link'}</span>
    </Button>
  );
}

/** Beyond this the squares are too small for a phone to read off a screen. */
const MOST_SCANNABLE = 1200;

function ScanCode({ value }: { value: string }) {
  const code = useMemo(() => {
    if (value.length > MOST_SCANNABLE) return undefined;
    const { data, size } = encode(value, { ecc: 'L', border: 2 });
    const path = data
      .flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])))
      .join('');
    return { path, size };
  }, [value]);
  if (!code)
    return (
      <FieldDescription>
        This scene holds too much for a code that a phone can read. Copy the link instead.
      </FieldDescription>
    );
  return (
    <svg
      viewBox={`0 0 ${code.size} ${code.size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="A code that opens this scene on a phone"
      // Always dark on white: cameras do not read it the other way round.
      className="mx-auto w-full max-w-80 rounded-md bg-white text-black"
    >
      <path d={code.path} fill="currentColor" />
    </svg>
  );
}

function CopyField({
  label,
  value,
  multiline,
  hint,
}: {
  label: string;
  value: string;
  multiline?: boolean;
  hint?: string;
}) {
  const id = useId();
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // Clipboard access can be refused: leave the text selected, ready for the keyboard.
      field.current?.select();
    }
  };
  const shared = { id, readOnly: true, value, onFocus: () => field.current?.select() };
  return (
    <Field className="gap-2">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex items-start gap-2">
        {multiline ? (
          <ScrollArea className="max-h-32 flex-1 rounded-md border border-input bg-card focus-within:ring-[3px] focus-within:ring-ring/50">
            <Textarea
              {...shared}
              ref={field as RefObject<HTMLTextAreaElement>}
              className="resize-none border-0 font-mono text-sm break-all shadow-none focus-visible:ring-0"
            />
          </ScrollArea>
        ) : (
          <Input {...shared} ref={field as RefObject<HTMLInputElement>} className="text-ellipsis" />
        )}
        <Button type="button" variant="outline" className="min-w-22" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
}
