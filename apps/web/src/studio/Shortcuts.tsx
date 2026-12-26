import { DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SwitchField } from './fields.tsx';
import { studio, useStudio } from './store.ts';

const SHORTCUTS = [
  ['Ctrl K', 'Search everything'],
  ['Space', 'Play or pause'],
  ['Ctrl Z', 'Undo'],
  ['Ctrl Y', 'Redo'],
  ['Ctrl S', 'Save or update the scene in this browser'],
  ['F2', 'Rename the focused sound'],
  ['Ctrl C', 'Copy the focused sound'],
  ['Ctrl V', 'Paste a sound, a link or Strudel code'],
  ['Ctrl D', 'Duplicate the focused sound'],
  ['← →', 'Change the focused sound’s level'],
  ['Enter', 'Open the focused sound'],
  ['Delete', 'Remove the focused sound'],
] as const;

const LETTERS = [
  ['/', 'Talk to the composer'],
  ['1 to 9', 'Select a sound'],
  ['M, S', 'Mute or solo the selected sound'],
  ['J, K', 'Volume down or up'],
  ['D', 'Drift on or off'],
  ['V', 'Show the picture or the layers'],
  ['R', 'Open a random scene'],
  ['?', 'Show this list'],
] as const;

export function Shortcuts() {
  const { letterKeys } = useStudio();
  return (
    <>
      <dl className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-x-4 gap-y-1.5 text-sm">
        {[...SHORTCUTS, ...(letterKeys ? LETTERS : [])].map(([keys, action]) => (
          <div key={keys} className="flex gap-3">
            <dt className="w-18 flex-none font-medium">{keys}</dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
      <SwitchField
        label="Single-key shortcuts"
        checked={letterKeys}
        hint="Turn this off if letters are pressed by accident, or if you control the computer by voice."
        onChange={(next) => studio.setLetterKeys(next)}
      />
    </>
  );
}

export function ShortcutsDialog() {
  return (
    <DialogContent aria-describedby={undefined}>
      <DialogHeader>
        <DialogTitle>Keyboard shortcuts</DialogTitle>
      </DialogHeader>
      <Shortcuts />
    </DialogContent>
  );
}
