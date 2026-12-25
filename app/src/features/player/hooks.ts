import { useCallback, useEffect, useState } from 'react';

import type { PlayerSnapshot, QueueSnapshot, Track } from '@/core/types';
import { useServices } from '@/services/services-context';
import { useNotices } from '@/ui';

/**
 * Player commands from UI handlers are intentionally not awaited — but their
 * rejections must be surfaced to the user, not just console.warn'd. Use the
 * hook form (useFirePlayerCommand) inside components so failures raise a
 * visible notice; the bare function remains for non-component callers.
 */
export function firePlayerCommand(command: Promise<unknown>): void {
  command.catch((error: unknown) => {
    console.warn('[player] command failed:', error);
  });
}

/** Component-friendly variant: reports command failures as a visible notice. */
export function useFirePlayerCommand(): (command: Promise<unknown>) => void {
  const notices = useNotices();
  return useCallback(
    (command: Promise<unknown>) => {
      command.catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Playback failed.';
        notices.error(message);
      });
    },
    [notices],
  );
}

export function usePlayerSnapshot(): PlayerSnapshot {
  const { player } = useServices();
  const [snapshot, setSnapshot] = useState<PlayerSnapshot>(() => player.getSnapshot());
  useEffect(() => player.subscribe(setSnapshot), [player]);
  return snapshot;
}

export function usePlayerQueue(): QueueSnapshot {
  const { player } = useServices();
  const [queue, setQueue] = useState<QueueSnapshot>(() => player.getQueue());
  useEffect(() => player.subscribeQueue(setQueue), [player]);
  return queue;
}

/** Current track's library row; null while nothing is loaded. */
export function useCurrentTrack(): Track | null {
  const { library } = useServices();
  const { trackId } = usePlayerSnapshot();
  // Keyed by the id it was loaded for, so switching tracks derives to null
  // (no synchronous state reset needed in the effect).
  const [loaded, setLoaded] = useState<{ forId: string; track: Track | null } | null>(null);

  useEffect(() => {
    if (!trackId) return;
    let stale = false;
    let generation = 0;
    const refresh = () => {
      const currentGeneration = ++generation;
      library
        .getTrack(trackId)
        .then((track) => {
          if (!stale && generation === currentGeneration) {
            setLoaded({ forId: trackId, track });
          }
        })
        .catch(() => {
          if (!stale && generation === currentGeneration) {
            setLoaded({ forId: trackId, track: null });
          }
        });
    };
    refresh();
    const unsubscribe = library.subscribe((change) => {
      if (
        change.scope === 'all' ||
        (change.scope === 'tracks' &&
          (change.trackIds === null || change.trackIds.includes(trackId)))
      ) {
        refresh();
      }
    });
    return () => {
      stale = true;
      generation += 1;
      unsubscribe();
    };
  }, [library, trackId]);

  return trackId && loaded?.forId === trackId ? loaded.track : null;
}
