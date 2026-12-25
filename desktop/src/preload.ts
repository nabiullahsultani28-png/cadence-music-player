import { contextBridge, ipcRenderer, webUtils } from 'electron';

import { unwrapInvokeError } from './ipc-error';

/**
 * The only code with a foot in both worlds.
 *
 * Runs sandboxed and context-isolated: the page never touches Node, and every
 * capability it gains is an explicit function below. Path arguments are always
 * `file://` URLs — the same shape expo-file-system stores on native — so the
 * database holds one canonical representation on every platform.
 */

type Listener<T> = (payload: T) => void;

/**
 * Every call into the main process goes through here so a rejection reaches the
 * app as the message the main process actually wrote, not Electron's
 * `Error invoking remote method '<channel>': …` wrapper around it.
 */
async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  try {
    return (await ipcRenderer.invoke(channel, ...args)) as T;
  } catch (error) {
    throw new Error(unwrapInvokeError(error, channel));
  }
}

/** Subscribes to a main-process channel and returns an unsubscribe function. */
function subscribe<T>(channel: string, listener: Listener<T>): () => void {
  const handler = (_event: unknown, payload: T) => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

const openFileListeners = new Set<Listener<string[]>>();

function emitOpenFiles(uris: string[]): void {
  if (uris.length === 0) return;
  for (const listener of [...openFileListeners]) {
    try {
      listener(uris);
    } catch {
      // One bad subscriber must not stop the others.
    }
  }
}

subscribe<string[]>('shell:openFiles', emitOpenFiles);

/**
 * Drag-and-drop is handled here rather than in the app bundle because only the
 * preload can call `webUtils.getPathForFile` — Electron removed `File.path`,
 * so a dropped file's real location is otherwise unreachable.
 */
function installDragAndDrop(): void {
  const preventDefault = (event: DragEvent) => {
    event.preventDefault();
  };

  window.addEventListener('dragover', preventDefault);
  window.addEventListener('dragenter', preventDefault);
  window.addEventListener('drop', (event) => {
    // Without this the window navigates to the dropped file and the app unloads.
    event.preventDefault();
    const files = event.dataTransfer?.files;
    if (!files || files.length === 0) return;

    const paths: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const path = webUtils.getPathForFile(file);
        if (path) paths.push(path);
      } catch {
        // Non-file drags (text, URLs) have no path; ignore them.
      }
    }
    if (paths.length === 0) return;

    void ipcRenderer
      .invoke('shell:resolveDroppedPaths', paths)
      .then((uris: string[]) => emitOpenFiles(uris))
      .catch(() => {
        // A rejected resolve means nothing importable was dropped.
      });
  });
}

if (window.document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', installDragAndDrop, { once: true });
} else {
  installDragAndDrop();
}

const bootstrap = ipcRenderer.sendSync('shell:bootstrap') as {
  appVersion: string;
  osPlatform: NodeJS.Platform;
  media: { origin: string; token: string };
};

contextBridge.exposeInMainWorld('cadenceDesktop', {
  appVersion: bootstrap.appVersion,
  osPlatform: bootstrap.osPlatform,
  media: bootstrap.media,

  pickAudioFiles: () => invoke('files:pickAudio'),
  pickLibraryFolder: () => invoke('files:pickFolder'),

  getLibraryRoots: () => invoke('roots:get'),
  addLibraryRoot: (root: string) => invoke('roots:add', root),
  removeLibraryRoot: (root: string) => invoke('roots:remove', root),

  fileExists: (uri: string) => invoke('files:exists', uri),
  fileDescribe: (uri: string) => invoke('files:describe', uri),
  fileMd5: (uri: string) => invoke('files:md5', uri),
  fileReadBytes: (uri: string) => invoke('files:readBytes', uri),
  copyIntoLibrary: (uri: string, fallbackName: string) =>
    invoke('files:copyIntoLibrary', uri, fallbackName),
  deleteFile: (uri: string) => invoke('files:delete', uri),
  writeArtwork: (name: string, bytes: Uint8Array) =>
    invoke('files:writeArtwork', name, bytes),
  scanAudioFolders: (roots: string[]) => invoke('files:scanFolders', roots),

  readMetadata: (uri: string) => invoke('metadata:read', uri),
  downloadCatalogTrack: (id: string) => invoke('catalog:download', id),
  cancelCatalogDownload: () => invoke('catalog:cancel'),
  onCatalogDownloadProgress: (listener: Listener<unknown>) => subscribe('catalog:progress', listener),


  onMediaKey: (listener: Listener<string>) => subscribe('shell:mediaKey', listener),
  onLibraryRootsChanged: (listener: Listener<string[]>) =>
    subscribe('shell:libraryRoots', listener),
  onOpenFiles: (listener: Listener<string[]>) => {
    openFileListeners.add(listener);
    return () => {
      openFileListeners.delete(listener);
    };
  },

  setNowPlaying: (nowPlaying: { playing: boolean; title: string | null; artist: string | null }) => {
    ipcRenderer.send('shell:nowPlaying', nowPlaying);
  },
});
