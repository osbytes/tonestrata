import { type Layer, layerLabel } from '@tonestrata/core/scene';
import { cn } from 'cn';
import { Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { studio, useStudio } from './store.ts';

/** The name of the open sound, as a heading that can be typed over. Give it a `key` that changes with the sound. */
export function LayerName({ index, className }: { index: number; className?: string }) {
  const layer = useStudio().scene.layers[index];
  return layer ? <NameField layer={layer} index={index} className={className} /> : null;
}

function NameField({ layer, index, className }: { layer: Layer; index: number; className?: string }) {
  // Kept here until it is done, because a pattern takes its colour from its name.
  const [draft, setDraft] = useState<string>();
  const usual = layerLabel({ ...layer, name: '' });
  const apply = () => {
    if (draft === undefined) return;
    const name = draft.trim();
    if (name !== layer.name) studio.editLayer(index, { name: name === usual ? '' : name });
    setDraft(undefined);
  };
  const latest = useRef(apply);
  latest.current = apply;
  // Closing the sheet on a phone takes the field away without a blur.
  useEffect(() => () => latest.current(), []);
  return (
    <div className={cn('group relative min-w-0 flex-1', className)}>
      <Input
        data-layer-name=""
        className="border-transparent bg-transparent pr-9 pl-2 text-xl font-semibold text-ellipsis shadow-none hover:border-input md:text-xl"
        aria-label="Name of this sound"
        title="Rename (F2)"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        maxLength={60}
        placeholder={usual}
        value={draft ?? layerLabel(layer)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={apply}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            apply();
            const code = document.querySelector<HTMLElement>('[role=dialog] .cm-content, aside .cm-content');
            // Naming a pattern comes before writing it.
            if (code) code.focus();
            else event.currentTarget.blur();
          } else if (event.key === 'Escape') setDraft(undefined);
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
      />
      <Pencil
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground opacity-60 group-focus-within:hidden group-hover:opacity-100"
        aria-hidden="true"
      />
    </div>
  );
}
