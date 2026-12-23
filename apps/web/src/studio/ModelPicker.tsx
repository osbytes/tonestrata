import type { ModelInfo, ModelKind, ProviderId } from '@tonestrata/core/models';
import { PROVIDER_IDS, PROVIDERS } from '@tonestrata/core/models';
import { PICTURE_PROVIDERS, usualPictureModel } from '@tonestrata/core/picture-models';
import { VOICE_MODELS, VOICE_PROVIDERS, type VoiceProvider } from '@tonestrata/core/voice-models';
import { cn } from 'cn';
import {
  Check,
  ChevronsUpDown,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  Monitor,
  RefreshCw,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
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
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  type AiSettings,
  credentialsOf,
  editAi,
  forgetModels,
  isConnected,
  modelsOf,
  pictureSettings,
  useAi,
  voiceSettings,
} from './ai.ts';
import { IconButton, SwitchField, TextField } from './fields.tsx';
import { fuzzySearch } from './fuzzy.ts';

/** Rows shown at first: routers list hundreds. */
const PAGE = 60;

type Listing =
  { state: 'asking' } | { state: 'ready'; models: ModelInfo[] } | { state: 'failed'; reason: string };
type Listings = Partial<Record<ProviderId, Listing>>;

interface Role {
  providers: readonly ProviderId[];
  label: string;
  /** Shown until a model is chosen. */
  hint: string;
  current: (ai: AiSettings) => { provider: ProviderId; model: string } | undefined;
  usual: (provider: ProviderId) => string | undefined;
  change: (provider: ProviderId, model: string) => Partial<AiSettings>;
}

const pictureRole = (kind: 'image' | 'video', label: string): Role => ({
  providers: PICTURE_PROVIDERS[kind],
  label,
  hint: 'From a provider, with your own key',
  current: (ai) => pictureSettings(kind, ai),
  usual: (provider) => usualPictureModel(kind, provider),
  change: (provider, model) => ({ [kind]: { provider, model } }),
});

/** What each kind of model is for, and where its choice is kept. */
const ROLES: Record<ModelKind, Role> = {
  text: {
    providers: PROVIDER_IDS,
    label: 'Model',
    hint: 'On your computer, or from a provider',
    current: (ai) => ai,
    usual: () => undefined,
    change: (provider, model) => ({ mode: 'model', provider, model }),
  },
  voice: {
    providers: VOICE_PROVIDERS,
    label: 'Voice model',
    hint: 'Needs an OpenAI, Google or xAI key',
    current: voiceSettings,
    usual: (provider) => VOICE_MODELS[provider as VoiceProvider],
    change: (provider, model) => ({ voice: { provider: provider as VoiceProvider, model } }),
  },
  image: pictureRole('image', 'Image model'),
  video: pictureRole('video', 'Video model'),
};

/** Newer kinds of model are missing from some providers' lists, so the usual one is always offered. */
function withUsual(models: ModelInfo[], provider: ProviderId, kind: ModelKind): ModelInfo[] {
  const usual = ROLES[kind].usual(provider);
  if (!usual || models.some(({ id }) => id === usual)) return models;
  return [{ id: usual, note: 'Usual choice' }, ...models];
}

/** Asks every connected provider for its models while the picker is open. */
function useListings(
  open: boolean,
  kind: ModelKind,
  providers: readonly ProviderId[],
): { listings: Listings; again: (provider: ProviderId) => void } {
  const ai = useAi();
  const [listings, setListings] = useState<Listings>({});
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const show = (provider: ProviderId, listing: Listing) =>
      live && setListings((before) => ({ ...before, [provider]: listing }));
    for (const provider of providers) {
      if (!isConnected(provider, ai)) {
        setListings(({ [provider]: _, ...rest }) => rest);
        continue;
      }
      show(provider, { state: 'asking' });
      modelsOf(credentialsOf(provider, ai), kind).then(
        (models) => show(provider, { state: 'ready', models: withUsual(models, provider, kind) }),
        (error: Error) => show(provider, { state: 'failed', reason: error.message }),
      );
    }
    return () => {
      live = false;
    };
  }, [open, ai.accounts, round]);
  return {
    listings,
    again: (provider) => {
      forgetModels(credentialsOf(provider, ai), kind);
      setRound(round + 1);
    },
  };
}

/** Providers on one side, the models of the chosen one on the other. Typing searches every connected provider. */
export function ModelPicker({ kind = 'text' }: { kind?: ModelKind }) {
  const ai = useAi();
  const role = ROLES[kind];
  const { providers } = role;
  const current = role.current(ai) ?? { provider: providers[0]!, model: '' };
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [provider, setProvider] = useState<ProviderId>(current.provider);
  const [limit, setLimit] = useState(PAGE);
  const { listings, again } = useListings(open, kind, providers);
  const typed = query.trim();

  const everything = useMemo(
    () =>
      providers.flatMap((from) => {
        const listing = listings[from];
        if (listing?.state !== 'ready') return [];
        return listing.models.map((model) => ({
          value: `${from}:${model.id}`,
          label: model.name ?? model.id,
          hint: model.id,
          group: PROVIDERS[from].title,
          provider: from,
          model,
        }));
      }),
    [listings, providers],
  );
  const found = useMemo(
    () =>
      typed
        ? (fuzzySearch(everything, typed) as typeof everything)
        : everything.filter((option) => option.provider === provider),
    [everything, typed, provider],
  );
  const choose = (from: ProviderId, model: string) => {
    editAi(role.change(from, model));
    setOpen(false);
  };
  const show = (next: boolean) => {
    setOpen(next);
    setQuery('');
    setLimit(PAGE);
    if (next) setProvider(current.provider);
  };
  const listing = listings[provider];

  return (
    <Popover open={open} onOpenChange={show} modal>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={`${role.label}: ${current.model || 'none chosen'}`}
          className="h-auto min-h-11 w-full min-w-0 justify-between border-input bg-card px-3 py-1.5 text-left font-normal shadow-xs pointer-coarse:h-auto"
        >
          <span className="min-w-0">
            <span className="block truncate font-medium">{current.model || 'Choose a model'}</span>
            <span className="block text-sm text-muted-foreground">
              {current.model ? PROVIDERS[current.provider].title : role.hint}
            </span>
          </span>
          <ChevronsUpDown className="size-4 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={8}
        aria-label="Model"
        className="w-[min(40rem,calc(100vw-1rem))] overflow-hidden p-0"
      >
        <Command shouldFilter={false} label="Model">
          <CommandInput
            value={query}
            onValueChange={(next) => {
              setQuery(next);
              setLimit(PAGE);
            }}
            placeholder="Search every connected provider"
            aria-label="Search models"
          />
          <div
            className={cn(
              'grid h-[min(24rem,calc(var(--radix-popover-content-available-height)-3rem))] min-h-48',
              !typed && 'grid-cols-[8.75rem_minmax(0,1fr)] sm:grid-cols-[12rem_minmax(0,1fr)]',
            )}
          >
            {!typed && (
              <ScrollArea className="min-h-0 border-r">
                <ul className="p-1" aria-label="Providers">
                  {providers.map((item) => (
                    <ProviderRow
                      key={item}
                      provider={item}
                      listing={listings[item]}
                      current={item === provider}
                      onPick={() => {
                        setProvider(item);
                        setLimit(PAGE);
                      }}
                    />
                  ))}
                </ul>
              </ScrollArea>
            )}
            <div className="flex min-h-0 flex-col">
              {!typed && (
                <Account
                  key={provider}
                  provider={provider}
                  listing={listing}
                  onAgain={() => again(provider)}
                />
              )}
              <CommandList className="max-h-none min-h-0 flex-1">
                {(typed || listing?.state === 'ready') && (
                  <CommandEmpty>{typed ? 'Nothing matches.' : 'It has no models yet.'}</CommandEmpty>
                )}
                {found.length > 0 && (
                  <CommandGroup className="pt-1">
                    {found.slice(0, limit).map(({ value, provider: from, model }) => (
                      <CommandItem key={value} value={value} onSelect={() => choose(from, model.id)}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{model.name ?? model.id}</span>
                          <span className="block truncate text-sm text-muted-foreground">
                            {[typed && PROVIDERS[from].title, model.name && model.id, model.note]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                        {from === current.provider && model.id === current.model && (
                          <Check className="text-foreground" aria-label="In use" />
                        )}
                      </CommandItem>
                    ))}
                    {found.length > limit && (
                      <CommandItem value="more" onSelect={() => setLimit(limit + PAGE * 3)}>
                        Show more ({found.length - limit} left)
                      </CommandItem>
                    )}
                  </CommandGroup>
                )}
                {/* Lists lag behind releases, and some servers have none. */}
                {typed &&
                  isConnected(provider, ai) &&
                  !everything.some(({ model }) => model.id === typed) && (
                    <CommandGroup className="pt-1">
                      <CommandItem value={`use:${typed}`} onSelect={() => choose(provider, typed)}>
                        <span className="min-w-0 wrap-anywhere">
                          Use “{typed}” from {PROVIDERS[provider].title}
                        </span>
                      </CommandItem>
                    </CommandGroup>
                  )}
              </CommandList>
            </div>
          </div>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function ProviderRow({
  provider,
  listing,
  current,
  onPick,
}: {
  provider: ProviderId;
  listing: Listing | undefined;
  current: boolean;
  onPick: () => void;
}) {
  const { title, local } = PROVIDERS[provider];
  const Icon = local ? Monitor : KeyRound;
  const count = listing?.state === 'ready' ? listing.models.length : 0;
  const status = !listing
    ? local
      ? 'Needs an address'
      : 'Needs a key'
    : listing.state === 'asking'
      ? 'Asking…'
      : listing.state === 'failed'
        ? 'Not connected'
        : `${count} model${count === 1 ? '' : 's'}`;
  return (
    <li>
      <button
        type="button"
        aria-pressed={current}
        onClick={onPick}
        className="flex min-h-11 w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:bg-accent"
      >
        <Icon className="hidden size-4 flex-none text-muted-foreground sm:block" aria-hidden="true" />
        <span className="min-w-0">
          <span className="block leading-tight font-medium">{title}</span>
          <span className="block text-muted-foreground">{status}</span>
        </span>
      </button>
    </li>
  );
}

/** The key and address of one provider: a form until it is connected, a line afterwards. */
function Account({
  provider,
  listing,
  onAgain,
}: {
  provider: ProviderId;
  listing: Listing | undefined;
  onAgain: () => void;
}) {
  const ai = useAi();
  const { title, local, keyHint, site, baseUrl: usual } = PROVIDERS[provider];
  const kept = credentialsOf(provider, ai);
  const [editing, setEditing] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(kept.baseUrl || (local ? usual : ''));
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string>();

  const keep = (account: { apiKey: string; baseUrl: string } | undefined) => {
    const { [provider]: _, ...others } = ai.accounts;
    editAi({ accounts: account ? { ...others, [provider]: account } : others });
  };
  const connect = async (event: FormEvent) => {
    event.preventDefault();
    // The settings around it are no form, but a form in a portal still bubbles.
    event.stopPropagation();
    const next = {
      apiKey: apiKey.trim() || kept.apiKey,
      baseUrl: baseUrl.trim() === usual ? '' : baseUrl.trim(),
    };
    setChecking(true);
    setProblem(undefined);
    try {
      // The list proves the key before it is kept.
      await modelsOf({ provider, ...next });
      keep(next);
      setApiKey('');
      setEditing(false);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'It did not answer.');
    } finally {
      setChecking(false);
    }
  };

  if (listing?.state === 'asking' && !checking)
    return (
      <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> Asking {title}…
      </p>
    );
  if (listing?.state === 'ready' && !editing)
    return (
      <div className="flex items-center gap-1 border-b py-0.5 pr-1 pl-3 text-sm text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">
          {kept.apiKey
            ? `Key ending ${kept.apiKey.slice(-4)}`
            : (kept.baseUrl || usual).replace(/^https?:\/\//, '')}
        </span>
        <IconButton icon={RefreshCw} label={`Ask ${title} again`} onClick={onAgain} />
        <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
          Change
        </Button>
      </div>
    );
  return (
    <ScrollArea className={cn('min-h-0', editing ? 'max-h-full flex-none border-b' : 'flex-1')}>
      <form className="grid gap-3 p-3" onSubmit={(event) => void connect(event)}>
        {local && (
          <TextField
            label="Address"
            type="url"
            value={baseUrl}
            placeholder="http://…/v1"
            onChange={setBaseUrl}
          />
        )}
        <TextField
          label={local ? 'Key, if it needs one' : `${title} API key`}
          type="password"
          value={apiKey}
          placeholder={kept.apiKey ? `Ends in ${kept.apiKey.slice(-4)}` : keyHint}
          onChange={setApiKey}
        />
        {(problem || listing?.state === 'failed') && (
          <p className="text-sm text-destructive" role="alert">
            {problem ?? (listing?.state === 'failed' && listing.reason)}
            {local &&
              ` Check that it is running and lets ${location.origin} ask${provider === 'ollama' ? ' (OLLAMA_ORIGINS)' : ''}.`}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={checking || (!local && !apiKey.trim() && !kept.apiKey)}>
            {checking ? 'Checking…' : 'Connect'}
          </Button>
          {editing && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          )}
          {ai.accounts[provider] && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                keep(undefined);
                setEditing(false);
              }}
            >
              Forget
            </Button>
          )}
          {site && (
            <a
              className="inline-flex min-h-8 items-center gap-1 text-sm underline underline-offset-4 pointer-coarse:min-h-11"
              href={site}
              target="_blank"
              rel="noopener"
            >
              {local ? 'Get it' : 'Get a key'} <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </form>
    </ScrollArea>
  );
}

export function RememberKeys() {
  const ai = useAi();
  return (
    <SwitchField
      label="Keep keys in this browser"
      checked={ai.remember}
      hint="Keys are stored unencrypted on this device and sent only to their provider. Turn this off on a shared computer: they go when the tab closes."
      onChange={(remember) => editAi({ remember })}
    />
  );
}
