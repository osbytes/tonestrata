import { layerLabel } from '@tonestrata/core/scene';
import { cn } from 'cn';
import { Image, Layers, LibraryBig, Plus, Redo2, Search, Settings2, Undo2, X } from 'lucide-react';
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Toaster } from '@/components/ui/sonner';
import { Arrival } from './Arrival.tsx';
import { readServer, type ServerInfo } from './ai.ts';
import { Conversation } from './Conversation.tsx';
import { IconButton } from './fields.tsx';
import { insideDiscord, insideTelegram, startInDiscord, startInTelegram } from './hosts.ts';
import { ImportDialog, openImported } from './ImportDialog.tsx';
import { LayerInspector, SceneInspector } from './Inspector.tsx';
import { LayerName } from './LayerName.tsx';
import { Library } from './Library.tsx';
import { LiveView } from './LiveView.tsx';
import { Mixer } from './Mixer.tsx';
import { PictureDialog } from './PictureDialog.tsx';
import { PictureView } from './PictureView.tsx';
import { addPictureFile, isPictureFile } from './picture.ts';
import { SettingsDialog } from './SettingsDialog.tsx';
import { ShareDialog } from './ShareDialog.tsx';
import { ShortcutsDialog } from './Shortcuts.tsx';
import { useSoundClipboard } from './soundClipboard.ts';
import { carriesSounds } from './soundDrag.ts';
import { type Notice, studio, usePlayer, useStudio } from './store.ts';
import { escapeInsideFirst } from './suggestions.ts';
import { Transport } from './Transport.tsx';
import { importInWorker } from './tools.ts';
import { useMediaSession, useShortcuts } from './useShortcuts.ts';

const CommandMenu = lazy(async () => ({ default: (await import('./CommandMenu.tsx')).CommandMenu }));
const ExportDialog = lazy(async () => ({ default: (await import('./ExportDialog.tsx')).ExportDialog }));

export type Panel =
  'share' | 'export' | 'import' | 'picture' | 'settings' | 'shortcuts' | 'library' | 'scene' | 'commands';
type Open = Panel | undefined;

const wide = matchMedia('(min-width: 1080px)');
const watchWide = (listener: () => void) => {
  wide.addEventListener('change', listener);
  return () => wide.removeEventListener('change', listener);
};

export function Studio() {
  const { scene, selected, opening, notice, past, future, view } = useStudio();
  const isWide = useSyncExternalStore(watchWide, () => wide.matches);
  const [open, show] = useState<Open>();
  const setOpen = useCallback((next: Open) => {
    // A message about the last step would cover what opens now.
    const { notice } = studio.getState();
    if (next && notice) studio.dismissNotice(notice.id);
    show(next);
  }, []);
  const close = useCallback(() => show(undefined), []);
  // Once opened it stays, because an export carries on while the dialog is closed.
  const exportOpened = useRef(false);
  if (open === 'export') exportOpened.current = true;
  const [tab, setTab] = useState<'scenes' | 'sounds' | 'saved'>('scenes');
  const [server, setServer] = useState<ServerInfo>({
    online: false,
    origin: location.origin,
    model: undefined,
    discordClientId: undefined,
  });

  useShortcuts(
    useCallback(() => setOpen('shortcuts'), [setOpen]),
    useCallback(() => setOpen('commands'), [setOpen]),
  );
  useFileDrop();
  useSoundClipboard();
  useNotices(notice);
  useEffect(() => {
    void readServer().then((info) => {
      setServer(info);
      if (insideDiscord() && info.discordClientId) {
        startInDiscord(info.discordClientId).catch(() =>
          studio.notify('Discord did not respond. Sound still works here.'),
        );
      }
    });
    if (insideTelegram()) startInTelegram().catch(() => undefined);
  }, []);
  useEffect(() => {
    document.title = `${scene.title} · Tonestrata`;
  }, [scene.title]);

  const showSounds = () => {
    setTab('sounds');
    if (!isWide) setOpen('library');
  };
  const layer = selected === undefined ? undefined : scene.layers[selected];
  const library = <Library tab={tab} onTab={setTab} onPick={close} canDrag={isWide} />;
  const inspector =
    layer && selected !== undefined ? <LayerInspector index={selected} /> : <SceneInspector />;

  return (
    <div className="grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] pt-[env(safe-area-inset-top)] min-[1080px]:grid-cols-[20rem_minmax(0,1fr)_20rem]">
      <header className="col-span-full flex flex-wrap items-center gap-1 px-3 py-2 md:flex-nowrap md:px-4">
        <img src="/icon.svg" alt="Tonestrata" width="32" height="32" />
        <Input
          className="mx-1 w-0 flex-1 border-transparent bg-transparent px-2 text-lg font-semibold text-ellipsis shadow-none hover:border-input md:text-lg"
          aria-label="Scene title"
          value={scene.title}
          maxLength={80}
          onChange={(event) => studio.editScene({ title: event.target.value }, 'title')}
        />
        <IconButton icon={Undo2} label="Undo" disabled={past.length === 0} onClick={() => studio.undo()} />
        <IconButton icon={Redo2} label="Redo" disabled={future.length === 0} onClick={() => studio.redo()} />
        <nav aria-label="Scene" className="order-1 flex w-full gap-1 md:order-none md:w-auto">
          <Button variant="ghost" className="flex-1" onClick={() => setOpen('import')}>
            Import
          </Button>
          <Button variant="ghost" className="flex-1" onClick={() => setOpen('export')}>
            Export
          </Button>
          <Button className="flex-1" onClick={() => setOpen('share')}>
            Share
          </Button>
        </nav>
        <IconButton
          icon={Search}
          label="Search everything (Ctrl K)"
          aria-keyshortcuts="Control+K Meta+K"
          onClick={() => setOpen('commands')}
        />
        <IconButton icon={Settings2} label="Settings" onClick={() => setOpen('settings')} />
      </header>

      {isWide && (
        <aside aria-label="Library" className="flex min-h-0 flex-col pt-1 pl-4">
          {library}
        </aside>
      )}

      <main className="flex min-h-0 flex-col">
        <ScrollArea className="flex-1">
          <div className="flex flex-1 flex-col gap-3 px-3 pt-1 pb-3">
            <Arrival />
            {view === 'picture' ? (
              <PictureView onEdit={() => setOpen('picture')} />
            ) : (
              <Mixer onAdd={showSounds} />
            )}
            <div className="flex gap-2">
              {!isWide && (
                <Button
                  variant="outline"
                  className="flex-1 md:flex-none"
                  onClick={() => {
                    setTab('scenes');
                    setOpen('library');
                  }}
                >
                  <LibraryBig className="hidden sm:block" /> Scenes
                </Button>
              )}
              <Button
                variant="outline"
                data-add-sound=""
                className="flex-1 min-[1080px]:flex-none md:flex-none"
                onClick={showSounds}
              >
                <Plus className="hidden sm:block" /> Add sound
              </Button>
              {!isWide && (
                <Button variant="outline" className="flex-1 md:flex-none" onClick={() => setOpen('scene')}>
                  Details
                </Button>
              )}
              <Button
                variant="outline"
                className="flex-none md:ml-auto"
                aria-label={view === 'picture' ? 'Show layers' : 'Show picture'}
                title={view === 'picture' ? 'Show layers' : 'Show picture'}
                onClick={() => studio.setView(view === 'picture' ? 'layers' : 'picture')}
              >
                {view === 'picture' ? <Layers /> : <Image />}
                <span className="hidden md:inline">{view === 'picture' ? 'Layers' : 'Picture'}</span>
              </Button>
            </div>
          </div>
        </ScrollArea>
        <Conversation onSettings={() => setOpen('settings')} />
      </main>

      {isWide && (
        <aside aria-label="Details" className="flex min-h-0 flex-col pt-1">
          <div className="flex min-h-12 px-4 items-center justify-between">
            <h2 className={cn('text-xl font-semibold', layer && 'sr-only')}>
              {layer ? layerLabel(layer) : 'Scene'}
            </h2>
            {layer && selected !== undefined && (
              <LayerName key={opening} index={selected} className="-ml-2" />
            )}
            {layer && (
              <IconButton icon={X} label="Back to scene settings" onClick={() => studio.select(undefined)} />
            )}
          </div>
          <ScrollArea className="flex-1">
            <div className="px-4 pb-6">{inspector}</div>
          </ScrollArea>
        </aside>
      )}

      <Transport />

      <BottomSheet
        title={layer ? layerLabel(layer) : 'Sound'}
        heading={
          selected !== undefined && <LayerName key={opening} index={selected} className="-ml-2 mr-8" />
        }
        open={!isWide && layer !== undefined && !open}
        onClose={() => studio.select(undefined)}
      >
        {layer && inspector}
      </BottomSheet>
      <BottomSheet title="Scene details" open={!isWide && open === 'scene'} onClose={close}>
        <SceneInspector />
      </BottomSheet>
      <BottomSheet title="Library" fill open={!isWide && open === 'library'} onClose={close}>
        {library}
      </BottomSheet>
      <Dialog open={open === 'share'} onOpenChange={(next) => !next && close()}>
        {open === 'share' && <ShareDialog server={server} />}
      </Dialog>
      <Dialog open={open === 'export'} onOpenChange={(next) => !next && close()}>
        {exportOpened.current && (
          <Suspense>
            <ExportDialog server={server} open={open === 'export'} />
          </Suspense>
        )}
      </Dialog>
      <Dialog open={open === 'import'} onOpenChange={(next) => !next && close()}>
        {open === 'import' && <ImportDialog onDone={close} />}
      </Dialog>
      <Dialog open={open === 'picture'} onOpenChange={(next) => !next && close()}>
        {open === 'picture' && <PictureDialog onDone={close} />}
      </Dialog>
      <Dialog open={open === 'settings'} onOpenChange={(next) => !next && close()}>
        {open === 'settings' && <SettingsDialog server={server} />}
      </Dialog>
      <Dialog open={open === 'shortcuts'} onOpenChange={(next) => !next && close()}>
        {open === 'shortcuts' && <ShortcutsDialog />}
      </Dialog>
      <Dialog open={open === 'commands'} onOpenChange={(next) => !next && close()}>
        {open === 'commands' && (
          <Suspense>
            <CommandMenu
              server={server}
              onOpen={(panel) => {
                // On a wide screen the details are always there, behind the open sound.
                if (panel === 'scene' && isWide) studio.select(undefined);
                else setOpen(panel);
              }}
              onClose={close}
            />
          </Suspense>
        )}
      </Dialog>
      <LiveView />
      <Toaster position="bottom-center" offset={96} mobileOffset={{ bottom: 146 }} />
      <PlayingStatus />
      <MediaSession />
    </div>
  );
}

function BottomSheet({
  title,
  open,
  onClose,
  fill,
  heading,
  children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  /** For content that scrolls by itself: gives it the full height. */
  fill?: boolean;
  /** Shown in place of the title. */
  heading?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="bottom"
        aria-describedby={undefined}
        onEscapeKeyDown={escapeInsideFirst}
        onOpenAutoFocus={(event) => {
          // The first field is the name, and focusing that would bring up a phone's keyboard.
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        className={cn('gap-2 outline-none rounded-t-2xl', fill ? 'h-[92dvh]' : 'max-h-[78dvh]')}
      >
        <SheetHeader className="pb-0">
          <SheetTitle className={heading ? 'sr-only' : 'text-xl'}>{title}</SheetTitle>
          {heading}
        </SheetHeader>
        {fill ? (
          <div className="flex min-h-0 flex-1 flex-col pt-2 pl-4">{children}</div>
        ) : (
          <ScrollArea>
            <div className="px-4 pt-2 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">{children}</div>
          </ScrollArea>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** A file dropped anywhere on the page is imported, or shown when it is a picture. */
function useFileDrop() {
  useEffect(() => {
    const allow = (event: DragEvent) => {
      // Sounds from the library go on the board only, which allows them itself.
      if (!carriesSounds()) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      event.preventDefault();
      const file = event.dataTransfer?.files[0];
      if (!file) return;
      const done = isPictureFile(file) ? addPictureFile(file) : importInWorker(file).then(openImported);
      done.catch((error: Error) => studio.notify(error.message));
    };
    addEventListener('dragover', allow);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragover', allow);
      removeEventListener('drop', drop);
    };
  }, []);
}

/** Shows the store's messages as toasts, with an undo button where undoing makes sense. */
function useNotices(notice: Notice | undefined) {
  useEffect(() => {
    if (!notice) {
      // Undoing by keyboard answers the notice too.
      toast.dismiss('notice');
      return;
    }
    const forget = () => studio.dismissNotice(notice.id);
    toast(notice.text, {
      id: 'notice',
      // Long messages stay longer: about 15 characters a second, never under six seconds.
      duration: Math.max(6000, notice.text.length * 66),
      onAutoClose: forget,
      onDismiss: forget,
      action: notice.undo
        ? {
            label: 'Undo',
            onClick: () => (typeof notice.undo === 'function' ? notice.undo() : studio.undo()),
          }
        : undefined,
    });
  }, [notice]);
}

/** On its own, so that the passing seconds do not redraw the studio. */
function MediaSession() {
  useMediaSession();
  return null;
}

/** Tells screen readers when a pattern breaks, which others see on its stratum. */
function PlayingStatus() {
  const { problems } = usePlayer();
  return (
    <p className="sr-only" role="status">
      {problems.length > 0 ? `${problems.length} pattern${problems.length > 1 ? 's' : ''} not playing` : ''}
    </p>
  );
}
