import { layerLabel, type Section } from '@tonestrata/core/scene';
import { arrange, removeSection, sectionAt, withoutSections } from '@tonestrata/core/sections';
import { cn } from 'cn';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FieldDescription } from '@/components/ui/field';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { IconButton, SelectField, TextField } from './fields.tsx';
import { studio, usePlayer, useStudio } from './store.ts';

const MOST_SECTIONS = 16;
const LENGTHS = [1, 2, 4, 8, 12, 16, 24, 32, 64];

export function SectionsEditor() {
  const { scene } = useStudio();
  const { sections } = scene;
  const { status, bar } = usePlayer();
  const current = status === 'playing' || status === 'paused' ? sectionAt(scene, bar) : undefined;
  const editSection = (index: number, change: Partial<Section>, key?: string) =>
    studio.editScene(
      { sections: sections.map((section, at) => (at === index ? { ...section, ...change } : section)) },
      key && `section.${index}.${key}`,
    );
  /** `playing` holds the positions of the sounds that are on in this section. */
  const setPlaying = (index: number, playing: readonly string[]) =>
    studio.editScene({
      layers: scene.layers.map((layer, at) => {
        const others = layer.rests.filter((rest) => rest !== index);
        return {
          ...layer,
          rests: playing.includes(String(at)) ? others : [...others, index].sort((a, b) => a - b),
        };
      }),
    });

  return (
    <>
      {sections.length === 0 && (
        <FieldDescription>Bring sounds in and out, like an intro and a breakdown.</FieldDescription>
      )}
      {sections.map((section, index) => (
        <section
          key={index}
          aria-label={section.name || `Section ${index + 1}`}
          aria-current={current === index ? 'step' : undefined}
          className={cn(
            'grid grid-cols-1 gap-3 rounded-md border p-3',
            current === index && 'border-foreground',
          )}
        >
          <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] items-end gap-2">
            <TextField
              label="Name"
              value={section.name}
              placeholder={`Section ${index + 1}`}
              maxLength={40}
              onChange={(name) => editSection(index, { name }, 'name')}
            />
            <SelectField
              label="Length"
              value={String(section.bars)}
              options={[...new Set([...LENGTHS, section.bars])]
                .sort((a, b) => a - b)
                .map((bars) => [String(bars), `${bars} ${bars === 1 ? 'bar' : 'bars'}`] as const)}
              onChange={(bars) => editSection(index, { bars: Number(bars) })}
            />
            <IconButton
              icon={X}
              label={`Remove ${section.name || `section ${index + 1}`}`}
              onClick={() => studio.change(removeSection(scene, index))}
            />
          </div>
          <ToggleGroup
            type="multiple"
            variant="outline"
            spacing={1}
            aria-label="Sounds that play"
            className="w-full flex-wrap"
            value={scene.layers.flatMap((layer, at) => (layer.rests.includes(index) ? [] : [String(at)]))}
            onValueChange={(playing) => setPlaying(index, playing)}
          >
            {scene.layers.map((layer, at) => (
              <ToggleGroupItem key={at} value={String(at)} className="flex-none">
                {layerLabel(layer)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </section>
      ))}
      <div className="flex flex-wrap gap-2">
        {sections.length === 0 && scene.layers.length > 1 && (
          <Button variant="outline" onClick={() => studio.change(arrange(scene, ['song']))}>
            Arrange for me
          </Button>
        )}
        {sections.length < MOST_SECTIONS && (
          <Button
            variant="outline"
            onClick={() => studio.editScene({ sections: [...sections, { name: '', bars: 8 }] })}
          >
            <Plus />
            Add section
          </Button>
        )}
        {sections.length > 0 && (
          <Button variant="ghost" onClick={() => studio.change(withoutSections(scene))}>
            Remove all
          </Button>
        )}
      </div>
    </>
  );
}
