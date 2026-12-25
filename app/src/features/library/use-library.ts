import { useCallback, useEffect, useRef, useState } from 'react';

import type { Album, Artist, IngestEvent, Track } from '@/core/types';
import type { TrackSort } from '@/core/contracts';
import { useServices } from '@/services/services-context';

/** Live track list — re-queries on any library change event. */
export function useLibraryTracks(sort: TrackSort = 'addedAt'): {
  tracks: Track[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
} {
  const { library } = useServices();
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const queryGeneration = useRef(0);

  const refresh = useCallback(() => {
    const generation = ++queryGeneration.current;
    library
      .getTracks({ sort, descending: sort === 'addedAt' || sort === 'lastPlayedAt' })
      .then((nextTracks) => {
        if (queryGeneration.current === generation) {
          setTracks(nextTracks);
          setError(null);
        }
      })
      .catch(() => {
        if (queryGeneration.current === generation) {
          setError('Could not load your library.');
        }
      })
      .finally(() => {
        if (queryGeneration.current === generation) {
          setLoading(false);
        }
      });
  }, [library, sort]);

  useEffect(() => {
    refresh();
    const unsubscribe = library.subscribe((change) => {
      if (change.scope === 'all' || change.scope === 'tracks') refresh();
    });
    return () => {
      queryGeneration.current += 1;
      unsubscribe();
    };
  }, [library, refresh]);

  return { tracks, loading, error, refresh };
}

/** Live album/artist summaries for the library browse modes. */
export function useLibraryGroups(): {
  albums: Album[];
  artists: Artist[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
} {
  const { library } = useServices();
  const [albums, setAlbums] = useState<Album[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const queryGeneration = useRef(0);

  const refresh = useCallback(() => {
    const generation = ++queryGeneration.current;
    Promise.all([library.getAlbums(), library.getArtists()])
      .then(([nextAlbums, nextArtists]) => {
        if (queryGeneration.current === generation) {
          setAlbums(nextAlbums);
          setArtists(nextArtists);
          setError(null);
        }
      })
      .catch(() => {
        if (queryGeneration.current === generation) {
          setError('Could not load albums and artists.');
        }
      })
      .finally(() => {
        if (queryGeneration.current === generation) setLoading(false);
      });
  }, [library]);

  useEffect(() => {
    refresh();
    const unsubscribe = library.subscribe((change) => {
      if (change.scope === 'all' || change.scope === 'albums' || change.scope === 'artists') {
        refresh();
      }
    });
    return () => {
      queryGeneration.current += 1;
      unsubscribe();
    };
  }, [library, refresh]);

  return { albums, artists, loading, error, refresh };
}

export interface IngestProgress {
  active: boolean;
  done: number;
  failed: number;
  total: number;
  /**
   * The running batch, so any screen can cancel it. Derived from the event
   * stream rather than the call site, so batches started outside the UI —
   * dropped files, "Open with", a folder rescan — are cancellable too.
   */
  batchId: string | null;
  /** Human-readable current stage, e.g. "Copying Song.mp3". */
  stageLabel: string | null;
  /** Set once a batch finishes, for a completion summary; cleared on next start. */
  summary: { persisted: number; failed: number; cancelled: boolean } | null;
}

const IDLE: IngestProgress = {
  active: false,
  done: 0,
  failed: 0,
  total: 0,
  batchId: null,
  stageLabel: null,
  summary: null,
};

function fileLabel(uri: string): string {
  const name = uri.split('/').pop() ?? uri;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

function stageFor(event: IngestEvent): string | null {
  switch (event.type) {
    case 'copying':
      return `Copying ${fileLabel(event.uri)}`;
    case 'extracting':
      return `Reading ${fileLabel(event.uri)}`;
    case 'waveform':
      return 'Analyzing audio';
    default:
      return null;
  }
}

/** Tracks the state of the current ingest batch for progress UI. */
export function useIngestProgress(): IngestProgress {
  const { ingestor } = useServices();
  const [progress, setProgress] = useState<IngestProgress>(IDLE);

  useEffect(
    () =>
      ingestor.subscribe((event) => {
        setProgress((prev) => {
          switch (event.type) {
            case 'queued':
              return {
                active: true,
                done: 0,
                failed: 0,
                total: event.total,
                batchId: event.batchId,
                stageLabel: 'Preparing…',
                summary: null,
              };
            case 'persisted':
              return { ...prev, done: prev.done + 1 };
            case 'failed':
              return { ...prev, failed: prev.failed + 1 };
            case 'completed':
              return {
                ...prev,
                active: false,
                batchId: null,
                stageLabel: null,
                summary: { persisted: event.persisted, failed: event.failed, cancelled: false },
              };
            case 'cancelled':
              return {
                ...prev,
                active: false,
                batchId: null,
                stageLabel: null,
                summary: { persisted: prev.done, failed: prev.failed, cancelled: true },
              };
            default:
              return { ...prev, stageLabel: stageFor(event) ?? prev.stageLabel };
          }
        });
      }),
    [ingestor],
  );

  return progress;
}
