import type { PictureKind } from '@tonestrata/core/scene';

/** An image or video file kept in this browser. Scenes name it by its id. */
export interface KeptPicture {
  id: string;
  kind: PictureKind;
  description: string;
  added: number;
  file: Blob;
}

const DATABASE = 'tonestrata';
const STORE = 'pictures';

let opened: Promise<IDBDatabase> | undefined;

/** Files are too big for local storage, which holds everything else. */
function database(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  // Private windows may refuse now and allow it later.
  opened.catch(() => {
    opened = undefined;
  });
  return opened;
}

async function run<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = (await database()).transaction(STORE, mode);
  const request = act(transaction.objectStore(STORE));
  return new Promise((resolve, reject) => {
    // Only a finished transaction is on disk: running out of space shows at the end.
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function keepPicture(file: Blob, kind: PictureKind, description: string): Promise<KeptPicture> {
  // Not from the file's contents, so a shared link says nothing about them. `randomUUID` needs https.
  const id = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  const picture = { id: `file:${id}`, kind, description, added: Date.now(), file };
  await run('readwrite', (store) => store.put(picture));
  return picture;
}

export async function readPicture(id: string): Promise<KeptPicture | undefined> {
  return run('readonly', (store) => store.get(id) as IDBRequest<KeptPicture | undefined>);
}

/** Newest first. */
export async function listPictures(): Promise<KeptPicture[]> {
  const all = await run('readonly', (store) => store.getAll() as IDBRequest<KeptPicture[]>);
  return all.sort((a, b) => b.added - a.added);
}

export async function restorePicture(picture: KeptPicture): Promise<void> {
  await run('readwrite', (store) => store.put(picture));
}

export async function forgetPicture(id: string): Promise<void> {
  await run('readwrite', (store) => store.delete(id));
}
