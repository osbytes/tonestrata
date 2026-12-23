import { isKept } from '@tonestrata/core/picture';
import type { Picture } from '@tonestrata/core/scene';
import { cn } from 'cn';
import { ImagePlus, Maximize2, Pencil } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { prefersLessMotion } from '../strata.ts';
import { FullPicture } from './FullPicture.tsx';
import { IconButton } from './fields.tsx';
import { PictureFinder } from './PictureFinder.tsx';
import { readPicture } from './pictures.ts';
import { usePlayer, useStudio } from './store.ts';

/** The address to load a picture from. Undefined while it is looked up, empty when this browser does not have it. */
function useAddress(picture: Picture): string | undefined {
  const { source } = picture;
  const kept = isKept(picture);
  const [found, setFound] = useState<{ source: string; address: string }>();
  useEffect(() => {
    if (!kept) return;
    let address = '';
    let current = true;
    readPicture(source)
      .catch(() => undefined)
      .then((file) => {
        if (!current) return;
        if (file) address = URL.createObjectURL(file.file);
        setFound({ source, address });
      });
    return () => {
      current = false;
      if (address) URL.revokeObjectURL(address);
    };
  }, [source, kept]);
  if (!kept) return source;
  return found?.source === source ? found.address : undefined;
}

/** The picture alone, filling whatever holds it. */
export function PictureStage({ picture, className }: { picture: Picture; className?: string }) {
  const address = useAddress(picture);
  const [failed, setFailed] = useState<string>();
  if (address === undefined) return <div className={className} />;
  if (address === '' || failed === address)
    return (
      <p className={cn('grid place-items-center p-6 text-center', className)} role="status">
        {address === ''
          ? 'This picture is kept in the browser it was added in, and is not here.'
          : 'This picture could not be loaded.'}
      </p>
    );
  const shared = {
    src: address,
    className: cn('object-contain', className),
    onError: () => setFailed(address),
  };
  return picture.kind === 'video' ? (
    <Video key={address} {...shared} label={picture.description || 'Video for this scene'} />
  ) : (
    <img {...shared} alt={picture.description || 'Picture for this scene'} referrerPolicy="no-referrer" />
  );
}

/** Silent, and moves only while the scene plays, so that one button stops everything. */
function Video({
  src,
  label,
  className,
  onError,
}: {
  src: string;
  label: string;
  className: string;
  onError: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const { scene } = useStudio();
  const { status } = usePlayer();
  const still = prefersLessMotion();
  // A scene without sounds cannot be played.
  const moving = !still && (status === 'playing' || scene.layers.length === 0);
  useEffect(() => {
    const { current } = video;
    if (!current) return;
    // Some browsers only take this as a property, and refuse to start a video that has sound.
    current.muted = true;
    if (moving) void current.play().catch(() => undefined);
    else current.pause();
  }, [moving]);
  return (
    <video
      ref={video}
      src={src}
      className={className}
      aria-label={label}
      muted
      loop
      playsInline
      controls={still}
      preload="auto"
      onError={onError}
    />
  );
}

/** Open licences ask for the author and licence to be shown with the picture. */
export function Credit({ picture: { credit, page } }: { picture: Picture }) {
  if (!credit) return null;
  const shape =
    'absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-background/90 px-2 py-1 text-xs';
  return page ? (
    <a
      className={cn(shape, 'underline underline-offset-2 pointer-coarse:py-3.5')}
      href={page}
      target="_blank"
      rel="noreferrer"
    >
      {credit}
    </a>
  ) : (
    <p className={shape}>{credit}</p>
  );
}

/** Takes the place of the strata. */
export function PictureView({ onEdit }: { onEdit: () => void }) {
  const { scene } = useStudio();
  const [full, setFull] = useState(false);
  const leave = useCallback(() => setFull(false), []);
  const { picture } = scene;
  if (!picture.source)
    return (
      <div className="flex min-h-72 flex-1 flex-col gap-4">
        <PictureFinder />
        <Button variant="outline" className="self-start" onClick={onEdit}>
          <ImagePlus /> Use your own
        </Button>
      </div>
    );
  return (
    <div className="relative min-h-72 flex-1 overflow-hidden rounded-lg bg-muted">
      <PictureStage key={picture.source} picture={picture} className="absolute inset-0 size-full" />
      <Credit picture={picture} />
      <div className="absolute top-2 right-2 flex rounded-md bg-background/90">
        <IconButton icon={Pencil} label="Change picture" onClick={onEdit} />
        <IconButton icon={Maximize2} label="Fill the screen" onClick={() => setFull(true)} />
      </div>
      {full && <FullPicture picture={picture} onClose={leave} />}
    </div>
  );
}
