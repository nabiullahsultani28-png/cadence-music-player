import { useCallback, useEffect, useState } from 'react';

import { desktopBridge } from '@/platform';
import { useServices } from '@/services/services-context';

export interface DesktopLibrary {
  /** False on iOS, Android and plain web — callers keep their existing UI. */
  available: boolean;
  /** Folders the user has added, as `file://` URLs. */
  roots: string[];
  /** Opens the OS picker and imports the chosen files as app-owned copies. */
  importFiles: () => Promise<string | null>;
  /** Adds a folder, then rescans every root. */
  addFolder: () => Promise<string | null>;
  removeFolder: (root: string) => Promise<string | null>;
  /** Rescans all roots: picks up new files and reconciles deleted ones. */
  rescan: () => Promise<string | null>;
}

/**
 * Desktop library management.
 *
 * Every action resolves to an error message or null, so screens can surface
 * failures through the existing notice system rather than throwing into an
 * event handler.
 *
 * Scans always cover ALL roots at once. Reconciliation deletes rows whose file
 * has vanished, so scanning a single folder would drop the tracks belonging to
 * the folders left out.
 */
export function useDesktopLibrary(): DesktopLibrary {
  const { ingestor, library } = useServices();
  const bridge = desktopBridge();
  const [roots, setRoots] = useState<string[]>([]);

  useEffect(() => {
    if (!bridge) return;
    let stale = false;
    void bridge
      .getLibraryRoots()
      .then((next) => {
        if (!stale) setRoots(next);
      })
      .catch(() => {
        // An unreadable roots file simply means "no folders yet".
      });
    const unsubscribe = bridge.onLibraryRootsChanged((next) => {
      if (!stale) setRoots(next);
    });
    return () => {
      stale = true;
      unsubscribe();
    };
  }, [bridge]);

  const scan = useCallback(
    async (nextRoots: string[]): Promise<string | null> => {
      if (nextRoots.length === 0) {
        return null;
      }
      try {
        await ingestor.start({ kind: 'folderScan', roots: nextRoots });
        return null;
      } catch (error) {
        return messageOf(error, 'The library scan could not start.');
      }
    },
    [ingestor],
  );

  const importFiles = useCallback(async (): Promise<string | null> => {
    if (!bridge) return null;
    try {
      const uris = await bridge.pickAudioFiles();
      if (uris.length === 0) return null;
      await ingestor.start({ kind: 'pickedFiles', uris });
      return null;
    } catch (error) {
      return messageOf(error, 'The import could not start.');
    }
  }, [bridge, ingestor]);

  const addFolder = useCallback(async (): Promise<string | null> => {
    if (!bridge) return null;
    try {
      const picked = await bridge.pickLibraryFolder();
      if (!picked) return null;
      const nextRoots = await bridge.addLibraryRoot(picked);
      setRoots(nextRoots);
      return await scan(nextRoots);
    } catch (error) {
      return messageOf(error, 'That folder could not be added.');
    }
  }, [bridge, scan]);

  const removeFolder = useCallback(
    async (root: string): Promise<string | null> => {
      if (!bridge) return null;
      try {
        const nextRoots = await bridge.removeLibraryRoot(root);
        setRoots(nextRoots);
        await library.removeFolderTracks(root, nextRoots);
        return await scan(nextRoots);
      } catch (error) {
        return messageOf(error, 'That folder could not be removed.');
      }
    },
    [bridge, scan, library],
  );

  const rescan = useCallback(async (): Promise<string | null> => {
    if (!bridge) return null;
    try {
      return await scan(await bridge.getLibraryRoots());
    } catch (error) {
      return messageOf(error, 'The library scan could not start.');
    }
  }, [bridge, scan]);

  return {
    available: bridge !== null,
    roots,
    importFiles,
    addFolder,
    removeFolder,
    rescan,
  };
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
