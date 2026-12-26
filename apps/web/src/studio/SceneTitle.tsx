import { Pencil } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { studio, useStudio } from './store.ts';

/** The name of the open scene, as a heading that can be typed over. */
export function SceneTitle() {
  const { title } = useStudio().scene;
  return (
    <div className="group mx-1 flex w-0 flex-1 items-center">
      <Input
        data-scene-title=""
        className="field-sizing-content w-auto max-w-full min-w-28 border-transparent bg-transparent pr-2 pl-2 text-lg md:pr-9 font-semibold text-ellipsis shadow-none hover:border-input md:text-lg"
        aria-label="Scene title"
        title="Rename this scene"
        placeholder="Name this scene"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        value={title}
        maxLength={80}
        onChange={(event) => studio.editScene({ title: event.target.value }, 'title')}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      />
      <Pencil
        className="pointer-events-none relative -ml-7 hidden size-4 flex-none md:block text-muted-foreground opacity-60 group-focus-within:invisible group-hover:opacity-100"
        aria-hidden="true"
      />
    </div>
  );
}

export function focusSceneTitle(): void {
  const field = document.querySelector<HTMLInputElement>('[data-scene-title]');
  field?.focus();
  field?.select();
}
