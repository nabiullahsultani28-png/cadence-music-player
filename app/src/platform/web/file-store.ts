/** Browser audio is stored as Blobs in IndexedDB; object URLs are session-only. */
const PREFIX = 'cadence-file:';
const objectUrls = new Map<string, string>();
const pendingUrls = new Map<string, Promise<string>>();
const picked = new Map<string, { blob: Blob; name: string }>();
let database: Promise<IDBDatabase> | undefined;

function openStore(): Promise<IDBDatabase> {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open('cadence-audio', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('files');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('Browser storage is unavailable. Check your privacy or storage settings.'));
    });
    database.catch(() => { database = undefined; });
  }
  return database;
}

export function registerPickedFile(uri: string, blob: Blob, name: string): void {
  picked.set(uri, { blob, name });
}
export function releasePickedFile(uri: string): void { picked.delete(uri); if (uri.startsWith('blob:')) URL.revokeObjectURL(uri); }
export function pickedName(uri: string): string | undefined { return picked.get(uri)?.name; }

export async function readStoredBlob(uri: string): Promise<Blob> {
  const selection = picked.get(uri);
  if (selection) return selection.blob;
  if (!uri.startsWith(PREFIX)) {
    if (!uri.startsWith('blob:')) throw new Error('Unsupported browser file reference.');
    const response = await fetch(uri);
    if (!response.ok) throw new Error('This selected file is no longer available. Please import it again.');
    return response.blob();
  }
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const request = db.transaction('files').objectStore('files').get(uri);
    request.onsuccess = () => request.result instanceof Blob ? resolve(request.result)
      : reject(new Error('This offline file is missing. Download or import it again.'));
    request.onerror = () => reject(request.error);
  });
}

export async function storeBlob(name: string, blob: Blob): Promise<string> {
  const uri = `${PREFIX}${crypto.randomUUID()}/${encodeURIComponent(name)}`;
  const db = await openStore();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(blob, uri);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(new Error('Could not save this file. Free some browser storage and retry.'));
  });
  return uri;
}

export async function deleteStoredBlob(uri: string): Promise<void> {
  if (!uri.startsWith(PREFIX)) throw new Error('Only Cadence offline files can be removed.');
  const db = await openStore();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').delete(uri);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  const url = objectUrls.get(uri);
  if (url) URL.revokeObjectURL(url);
  objectUrls.delete(uri);
}

export function resolveBrowserUri(uri: string): Promise<string> {
  if (!uri.startsWith(PREFIX)) return Promise.resolve(uri);
  const cached = objectUrls.get(uri);
  if (cached) return Promise.resolve(cached);
  const pending = pendingUrls.get(uri);
  if (pending) return pending;
  const loading = readStoredBlob(uri).then((blob) => {
    const url = URL.createObjectURL(blob);
    objectUrls.set(uri, url);
    return url;
  }).finally(() => pendingUrls.delete(uri));
  pendingUrls.set(uri, loading);
  return loading;
}
