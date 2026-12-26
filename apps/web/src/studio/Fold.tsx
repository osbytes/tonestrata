import { ChevronDown } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import * as z from 'zod';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { load, save } from './storage.ts';

const FOLDS_KEY = 'tonestrata.folds';
const Folds = z.record(z.string(), z.boolean());

/**
 * Settings most people never need, under a heading that says how they stand. Whether each is open is remembered in this
 * browser, so whoever uses them sees them every time.
 */
export function Fold({
  id,
  title,
  now,
  children,
}: {
  id: string;
  title: string;
  /** How it stands, in a few words, shown while it is closed. */
  now?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => load(FOLDS_KEY, Folds, {})[id] ?? false);
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        save(FOLDS_KEY, { ...load(FOLDS_KEY, Folds, {}), [id]: next });
      }}
      className="border-t"
    >
      <h3>
        <CollapsibleTrigger className="group flex min-h-12 w-full items-center gap-3 rounded-md py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <span className="font-semibold">{title}</span>
          <span className="ml-auto min-w-0 truncate text-sm text-muted-foreground group-data-[state=open]:invisible">
            {now}
          </span>
          <ChevronDown
            className="size-4 flex-none text-muted-foreground transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent className="grid grid-cols-1 gap-5 pt-1 pb-5">{children}</CollapsibleContent>
    </Collapsible>
  );
}
