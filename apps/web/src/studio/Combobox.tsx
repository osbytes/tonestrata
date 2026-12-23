import { type Searchable, search } from '@tonestrata/core/search';
import { cn } from 'cn';
import { Check, ChevronsUpDown } from 'lucide-react';
import { type ReactNode, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface Option<T extends string> extends Searchable {
  value: T;
}

interface Shared<T extends string> {
  id?: string;
  label: string;
  options: readonly Option<T>[];
  disabled?: boolean;
  className?: string;
  /** What the closed control shows. The chosen labels, if left out. */
  children?: ReactNode;
}

type Choosing<T extends string> =
  | { multiple?: false; value: T; onChange: (value: T) => void }
  | { multiple: true; value: readonly T[]; onChange: (value: readonly T[]) => void };

/** A dropdown with a search box that forgives typos. Typing on the closed control opens it and searches. */
export function Combobox<T extends string>(props: Shared<T> & Choosing<T>) {
  const { id, label, options, disabled, className, children } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchBox = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const chosen: readonly T[] = props.multiple ? props.value : [props.value];
  const names = options.filter(({ value }) => chosen.includes(value)).map((option) => option.label);
  const found = useMemo(() => search(options, query), [options, query]);
  // While searching the best match comes first, whatever its group.
  const groups = query.trim() ? [undefined] : [...new Set(options.map(({ group }) => group))];

  const show = (next: boolean, start = '') => {
    setQuery(start);
    setOpen(next);
  };
  const pick = (value: T) => {
    if (!props.multiple) {
      props.onChange(value);
      show(false);
      return;
    }
    const next = chosen.includes(value) ? chosen.filter((item) => item !== value) : [...chosen, value];
    props.onChange(options.map((option) => option.value).filter((item) => next.includes(item)));
  };

  return (
    // Modal, so the list scrolls inside a dialog.
    <Popover open={open} onOpenChange={(next) => show(next)} modal>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={`${label}: ${names.join(', ') || 'none chosen'}`}
          disabled={disabled}
          className={cn(
            'w-full min-w-0 justify-between border-input bg-card px-3 font-normal shadow-xs',
            className,
          )}
          onKeyDown={(event) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            const typed = event.key.length === 1 && event.key !== ' ';
            if (!typed && event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            show(true, typed ? event.key : '');
          }}
        >
          {children ?? <span className="truncate">{names.join(', ') || 'Choose'}</span>}
          <ChevronsUpDown className="size-4 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={list}
        align="start"
        collisionPadding={8}
        aria-label={label}
        className="w-(--radix-popover-trigger-width) min-w-52 p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          // On a touch screen the keyboard would cover the list, so it waits for a tap on the search box.
          if (query || !matchMedia('(pointer: coarse)').matches) searchBox.current?.focus();
          else list.current?.focus();
        }}
      >
        <Command shouldFilter={false} defaultValue={chosen[0]} label={label}>
          <CommandInput
            ref={searchBox}
            value={query}
            onValueChange={setQuery}
            placeholder="Search"
            aria-label={`Search ${label.toLowerCase()}`}
          />
          <CommandList className="max-h-[min(20rem,45dvh)]" aria-multiselectable={props.multiple}>
            <CommandEmpty>Nothing matches.</CommandEmpty>
            {found.length > 0 &&
              groups.map((group) => (
                <CommandGroup key={group ?? ''} heading={group} className={group ? undefined : 'pt-1'}>
                  {found
                    .filter((option) => query.trim() || option.group === group)
                    .map((option) => {
                      const checked = chosen.includes(option.value);
                      return (
                        <CommandItem
                          key={option.value}
                          value={option.value}
                          aria-checked={checked}
                          onSelect={() => pick(option.value)}
                        >
                          {props.multiple && (
                            <span
                              className="grid size-4 flex-none place-items-center rounded-sm border border-input data-[on=true]:border-primary data-[on=true]:bg-primary"
                              data-on={checked}
                            >
                              {checked && <Check className="size-3 text-primary-foreground" />}
                            </span>
                          )}
                          <span className={cn('min-w-0 wrap-anywhere', option.hint && 'font-medium')}>
                            {option.label}
                          </span>
                          {option.hint && (
                            <span className="ml-auto text-right text-muted-foreground">{option.hint}</span>
                          )}
                          {!props.multiple && checked && <Check className="ml-auto text-foreground" />}
                        </CommandItem>
                      );
                    })}
                </CommandGroup>
              ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
