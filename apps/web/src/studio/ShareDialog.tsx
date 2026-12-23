import {
  linksFor,
  SNIPPET_INFO,
  SNIPPETS,
  type SnippetName,
  snippetFor,
} from '@tonestrata/core/exporters/embeds';
import { isKept } from '@tonestrata/core/picture';
import { encodeScene, MAX_PAYLOAD_CHARS } from '@tonestrata/core/share';
import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import type { ServerInfo } from './ai.ts';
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
  return (
    <DialogContent aria-describedby={undefined}>
      <DialogHeader>
        <DialogTitle>Share</DialogTitle>
      </DialogHeader>
      <CopyField
        label="Link"
        value={links.studio}
        hint={`Holds the whole scene. Nothing is uploaded.${isLocal(server.origin) ? ' This address only opens on this computer.' : ''}`}
      />
      {isKept(scene.picture) && (
        <p className="text-sm text-muted-foreground">
          The picture stays in this browser, so others see the layers. To share one, give its address on the
          web instead.
        </p>
      )}
      {server.online ? (
        <>
          <CopyField
            label="Link for chat apps"
            value={links.chat}
            hint={
              links.chatTooLong
                ? 'This scene is too big for Discord and Telegram links. Shorten its patterns, or send the MP3.'
                : 'Shows a cover and a playable preview in Discord, Telegram, Slack and the rest.'
            }
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <a
                href={`https://t.me/share/url?url=${encodeURIComponent(links.chat)}&text=${encodeURIComponent(scene.title)}`}
                target="_blank"
                rel="noopener"
              >
                Send on Telegram
              </a>
            </Button>
            {typeof navigator.share === 'function' && (
              <Button
                variant="outline"
                onClick={() =>
                  void navigator.share({ title: scene.title, url: links.chat }).catch(() => undefined)
                }
              >
                Other apps
              </Button>
            )}
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Chat previews and audio links need the Tonestrata server, which is not running here.
        </p>
      )}
      <SelectField
        label="Embed on"
        value={snippet}
        options={SNIPPETS.map((name) => [name, SNIPPET_INFO[name].label] as const)}
        hint={SNIPPET_INFO[snippet].hint}
        onChange={setSnippet}
      />
      <CopyField key={snippet} label="Code" value={snippetFor(snippet, scene, server.origin)} multiline />
    </DialogContent>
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
