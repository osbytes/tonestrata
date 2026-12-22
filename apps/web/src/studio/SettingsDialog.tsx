import { DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { type AiSettings, editAi, type ServerInfo, useAi } from './ai.ts';
import { SelectField } from './fields.tsx';
import { Bands } from './Inspector.tsx';
import { ModelPicker, RememberKeys } from './ModelPicker.tsx';
import { Shortcuts } from './Shortcuts.tsx';
import { studio, useStudio } from './store.ts';
import { escapeInsideFirst } from './suggestions.ts';
import { DECIBELS } from './units.ts';

export function SettingsDialog({ server }: { server: ServerInfo }) {
  const ai = useAi();
  const { calibration } = useStudio();
  const modes = [
    ['off', 'Built-in composer'],
    ['model', 'A model you choose'],
    ...(server.model ? [['server', `This server’s model (${server.model})`] as const] : []),
  ] as const satisfies readonly (readonly [AiSettings['mode'], string])[];
  return (
    <DialogContent aria-describedby={undefined} onEscapeKeyDown={escapeInsideFirst}>
      <DialogHeader>
        <DialogTitle>Settings</DialogTitle>
      </DialogHeader>
      <h3 className="mt-2 font-semibold">Who composes</h3>
      <SelectField
        label="Composer"
        value={ai.mode}
        options={modes}
        onChange={(mode) => editAi({ mode })}
        hint={
          ai.mode === 'off'
            ? 'Works offline, answers at once and reads English.'
            : 'Your requests and the open scene are sent to this model.'
        }
      />
      {ai.mode === 'model' && <ModelPicker />}

      <h3 className="mt-2 font-semibold">Live voice</h3>
      <p className="text-sm text-muted-foreground">
        Talk with a voice model while the scene plays, and it changes the scene as you speak. Your voice goes
        to the provider, which charges your account by the minute.
      </p>
      <ModelPicker kind="voice" />
      <RememberKeys />

      <h3 className="mt-2 font-semibold">Hearing and headphones</h3>
      <p className="text-sm text-muted-foreground">
        Play grey noise and raise any band that sounds weaker than the rest. This applies to everything you
        hear and is never shared or exported.
      </p>
      <Bands
        label="Calibration, dB"
        values={calibration}
        middle={0}
        min={-18}
        max={18}
        step={1}
        unit={DECIBELS}
        onChange={(values) => studio.setCalibration(values)}
      />

      <h3 className="mt-2 font-semibold">Keyboard</h3>
      <Shortcuts />
      <p className="text-sm text-muted-foreground">
        Tonestrata is free software under the AGPL. Patterns are written in{' '}
        <a className="underline underline-offset-4" href="https://strudel.cc" target="_blank" rel="noopener">
          Strudel
        </a>
        .
      </p>
    </DialogContent>
  );
}
