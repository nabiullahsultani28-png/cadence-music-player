/**
 * Core domain types shared between the data/playback layer and the
 * UI layer. This module must stay free of expo/react-native imports
 * — it is the contract seam, joint-reviewed before either side builds on a
 * change. See PROJECT_CONTEXT.md for the ownership split.
 */

/**
 * Where a track's audio lives.
 * - `managed`: app-owned copy under `Documents/Music` (all iOS tracks; Android
 *   picker/SAF imports). Durable; safe to reference by file URI.
 * - `mediaStore`: referenced in place — Android's MediaStore scan, and desktop
 *   library folders, which are read where they already live rather than copied.
 *   The identifying URI can be re-issued when files move, so reconciliation
 *   fields are stored to re-link on rescan rather than duplicate. Deletion is
 *   always row-only for this kind; the file belongs to the user, not the app.
 */
export type TrackSource =
  | {
      kind: 'stream';
      provider: 'audius';
      providerId: string;
      downloadable: boolean;
      offlineUri: string | null;
    }
  | {
      kind: 'managed';
      fileUri: string;
      /**
       * Stable content identity computed from the original picked file. Uses
       * a content hash for normal-sized files and a name+size fallback, so
       * re-imports dedupe instead of creating "song (1).mp3". Null for legacy rows.
       */
      contentKey: string | null;
    }
  | {
      kind: 'mediaStore';
      contentUri: string;
      mediaStoreId: string;
      sizeBytes: number;
      modifiedAt: number;
    };

export type AudioFormat =
  | 'mp3'
  | 'm4a'
  | 'flac'
  // Desktop libraries routinely contain these; mobile pickers filter to audio/*
  // and simply never produce them.
  | 'wav'
  | 'ogg'
  | 'opus'
  | 'unknown';

export interface Track {
  id: string;
  source: TrackSource;
  title: string;
  artist: string | null;
  album: string | null;
  albumId: string | null;
  artistId: string | null;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  /** null until known — MediaStore rows carry it; managed files may need a playback probe. */
  durationMs: number | null;
  format: AudioFormat;
  /** File URI of deduplicated artwork image on disk; never base64/blobs. */
  artworkUri: string | null;
  hasWaveform: boolean;
  favorite: boolean;
  addedAt: number;
  playCount: number;
  lastPlayedAt: number | null;
}

/** Public catalog metadata. Stream URLs are resolved at playback, never persisted. */
export interface CatalogTrack {
  provider: 'audius';
  providerId: string;
  title: string;
  artist: string;
  artworkUri: string | null;
  durationMs: number;
  genre: string;
  downloadable: boolean;
  permalink: string;
  downloadExtension: AudioFormat;
}

export interface Album {
  id: string;
  title: string;
  artistId: string | null;
  artistName: string | null;
  artworkUri: string | null;
  trackCount: number;
  year: number | null;
}

export interface Artist {
  id: string;
  name: string;
  trackCount: number;
  albumCount: number;
}

export interface Playlist {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  entryCount: number;
  /** Derived from entry artwork; null when empty. */
  artworkUri: string | null;
}

export interface PlaylistEntry {
  id: string;
  playlistId: string;
  trackId: string;
  /** Orderable position; gaps allowed (fractional-index style reordering is fine). */
  position: number;
}

export type RepeatMode = 'off' | 'one' | 'all';

export interface QueueEntry {
  /** Stable per queue insertion — the same track can appear twice in a queue. */
  queueEntryId: string;
  trackId: string;
}

export interface QueueSnapshot {
  entries: QueueEntry[];
  currentIndex: number;
  shuffle: boolean;
  repeat: RepeatMode;
  /** Pre-shuffle order so un-shuffling restores it; null when shuffle is off. */
  unshuffledEntryIds: string[] | null;
}

export type PlaybackState =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'ended'
  | 'error';

export interface PlayerSnapshot {
  buffering?: boolean;
  trackId: string | null;
  state: PlaybackState;
  positionMs: number;
  durationMs: number | null;
  rate: number;
  /** Independent output level. Muting never destroys this value. */
  volume: number;
  muted: boolean;
  updatedAt: number;
}

/**
 * Precomputed amplitude envelope for waveform rendering. Generated post-ingest
 * by the WaveformGenerator (decoder-only react-native-audio-api); generation
 * failure never fails an import — tracks without one render a fallback bar.
 */
export interface WaveformEnvelope {
  trackId: string;
  version: number;
  /** 512–1024 normalized peak values in [0, 1]. */
  peaks: number[];
  /** Optional matching RMS bins in [0, 1]. */
  rms: number[] | null;
  durationMs: number;
}

/** Coarse-grained invalidation events emitted by repositories. */
export type LibraryChange =
  | { scope: 'tracks'; trackIds: string[] | null }
  | { scope: 'albums' }
  | { scope: 'artists' }
  | { scope: 'playlists'; playlistId: string | null }
  | { scope: 'all' };

export type IngestRequest =
  | { kind: 'pickedFiles'; uris: string[] }
  | { kind: 'mediaStoreScan' }
  /**
   * Desktop library folders, scanned in place. Always carries EVERY registered
   * root: reconciliation deletes rows whose file has disappeared, so scanning a
   * subset would drop tracks belonging to the roots left out.
   */
  | { kind: 'folderScan'; roots: string[] };

/**
 * Discriminated ingest progress stream. `failed` items are per-file and
 * recoverable — a batch continues past individual failures.
 */
export type IngestEvent =
  | { type: 'queued'; batchId: string; total: number }
  | { type: 'copying'; batchId: string; index: number; uri: string }
  | { type: 'extracting'; batchId: string; index: number; uri: string }
  | { type: 'waveform'; batchId: string; index: number; trackId: string }
  | { type: 'persisted'; batchId: string; index: number; trackId: string }
  | {
      type: 'failed';
      batchId: string;
      index: number;
      uri: string;
      reason: 'unsupported-format' | 'copy-failed' | 'corrupt' | 'unknown';
      message: string;
    }
  | { type: 'completed'; batchId: string; persisted: number; failed: number }
  | { type: 'cancelled'; batchId: string };

export interface ExtractedMetadata {
  title: string | null;
  artist: string | null;
  album: string | null;
  /** Album-level artist (ID3 TPE2 etc.); keeps compilations' album identity correct. */
  albumArtist: string | null;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  durationMs: number | null;
  format: AudioFormat;
  /** Extractors hand artwork back as bytes or a temp file; ingestion owns writing the deduped artwork file. */
  artwork:
    | { kind: 'base64'; data: string; mimeType: string }
    | { kind: 'file'; fileUri: string }
    | null;
}
