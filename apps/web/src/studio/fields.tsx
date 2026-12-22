import { cn } from 'cn';
import type { LucideIcon } from 'lucide-react';
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Combobox } from './Combobox.tsx';
import { PERCENT, readValue, tidy, type Unit } from './units.ts';

export function IconButton({
  icon: Icon,
  label,
  ...props
}: { icon: LucideIcon; label: string } & Omit<ComponentProps<typeof Button>, 'children'>) {
  return (
    <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} {...props}>
      <Icon />
    </Button>
  );
}

/**
 * A slider's value as text that can be typed over. Enter and leaving apply it, Escape puts it back, and the arrow keys
 * step. Put it inside the element marked `data-value-group` with its slider: Enter hands the focus to the slider, which
 * also closes a phone's keyboard.
 */
export function ValueInput({
  label,
  value,
  onChange,
  min,
  max,
  step,
  unit,
  className,
  ...props
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step: number;
  unit: Unit;
} & Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'min' | 'max' | 'step'>) {
  const [draft, setDraft] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const text = draft ?? unit.format(value);
  // Typing always replaces the value on show, also after Escape or an arrow key.
  useLayoutEffect(() => {
    if (draft === undefined && document.activeElement === input.current) input.current?.select();
  }, [draft, text]);
  const read = () => (draft === undefined ? undefined : readValue(unit, draft, value, min, max));
  const apply = () => {
    const next = read();
    if (next !== undefined && next !== value) onChange(next);
    setDraft(undefined);
  };
  return (
    <Input
      aria-label={label}
      inputMode={unit.keyboard}
      enterKeyHint="done"
      autoComplete="off"
      spellCheck={false}
      data-unsaved={draft === undefined ? undefined : ''}
      className={cn('tabular-nums', className)}
      style={{ width: `calc(${Math.max(3, text.length)}ch + 1.25rem)` }}
      {...props}
      ref={input}
      value={text}
      onMouseDown={(event) => {
        // The first press selects everything, where the browser would put the cursor between two digits.
        if (document.activeElement === event.currentTarget) return;
        event.preventDefault();
        event.currentTarget.focus();
      }}
      onChange={(event) => setDraft(event.target.value)}
      onFocus={(event) => event.target.select()}
      onBlur={apply}
      onKeyDown={(event) => {
        const direction = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0;
        if (direction) {
          onChange(tidy((read() ?? value) + direction * step * (event.shiftKey ? 10 : 1), min, max));
          setDraft(undefined);
        } else if (event.key === 'Enter') {
          event.currentTarget
            .closest('[data-value-group]')
            ?.querySelector<HTMLElement>('[role=slider]')
            ?.focus();
        } else if (event.key === 'Escape') setDraft(undefined);
        else return;
        event.preventDefault();
      }}
    />
  );
}

export function SliderField({
  label,
  value,
  onChange,
  min = 0,
  max = 1,
  limit = max,
  step = 0.01,
  unit = PERCENT,
  hint,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  /** The most that can be typed, where that is more than is handy to drag to. */
  limit?: number;
  step?: number;
  unit?: Unit;
  hint?: string;
}) {
  const id = useId();
  return (
    <Field className="gap-1" data-value-group="">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span id={id} className="font-medium">
          {label}
        </span>
        <ValueInput
          className="h-8 px-2 text-right"
          label={`${label}, value`}
          value={value}
          onChange={onChange}
          min={min}
          max={limit}
          step={step}
          unit={unit}
        />
      </div>
      <Slider
        className="py-2"
        aria-labelledby={id}
        valueText={unit.format(value)}
        min={min}
        max={max}
        step={step}
        value={[Math.min(max, value)]}
        onValueChange={([next]) => onChange(next!)}
      />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: T;
  options: readonly (readonly [value: T, name: string, group?: string])[];
  onChange: (value: T) => void;
  hint?: string;
}) {
  const id = useId();
  return (
    <Field className="gap-2">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Combobox
        id={id}
        label={label}
        value={value}
        options={options.map(([option, name, group]) => ({ value: option, label: name, group }))}
        onChange={onChange}
      />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
}

/** For two or three choices that should all be visible. */
export function SwitchField({
  label,
  checked,
  hint,
  onChange,
}: {
  label: string;
  checked: boolean;
  hint: string;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <Field className="gap-1">
      <div className="flex min-h-10 items-center justify-between pointer-coarse:min-h-11">
        <FieldLabel htmlFor={id} className="flex-1 py-2">
          {label}
        </FieldLabel>
        <Switch id={id} checked={checked} aria-describedby={`${id}-hint`} onCheckedChange={onChange} />
      </div>
      <FieldDescription id={`${id}-hint`} role="status">
        {hint}
      </FieldDescription>
    </Field>
  );
}

export function ToggleField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <Field className="gap-2">
      <span id={id} className="text-sm font-medium">
        {label}
      </span>
      <ToggleGroup
        type="single"
        variant="outline"
        className="w-full"
        aria-labelledby={id}
        value={value}
        // Radix sends an empty value when the chosen item is pressed again.
        onValueChange={(next) => next && onChange(next as T)}
      >
        {options.map(([option, name]) => (
          <ToggleGroupItem
            key={option}
            value={option}
            className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
          >
            {name}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Field>
  );
}

export function TextField({
  label,
  hint,
  error,
  onChange,
  ...input
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  onChange: (value: string) => void;
} & Omit<ComponentProps<typeof Input>, 'onChange'>) {
  const id = useId();
  return (
    <Field className="gap-2" data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? `${id}-note` : undefined}
        onChange={(event) => onChange(event.target.value)}
        {...input}
      />
      {error ? (
        <FieldError id={`${id}-note`}>{error}</FieldError>
      ) : (
        hint && <FieldDescription id={`${id}-note`}>{hint}</FieldDescription>
      )}
    </Field>
  );
}

/** Runs a drawing function every frame while `active`, after every render, and when `target` changes size. */
export function useDrawing(draw: () => void, active: boolean, target: RefObject<HTMLElement | null>): void {
  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    latest.current();
  });
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const run = () => {
      latest.current();
      frame = requestAnimationFrame(run);
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [active]);
  useEffect(() => {
    if (!target.current) return;
    const observer = new ResizeObserver(() => latest.current());
    observer.observe(target.current);
    return () => observer.disconnect();
  }, [target]);
}
