/**
 * Service interfaces implemented by src/data, src/playback, and src/platform,
 * and consumed by src/features via hooks. Like types.ts, this module imports
 * nothing from expo/react-native and changes require joint review.
 */
import type {
  Album,
  CatalogTrack,
  Artist,
  ExtractedMetadata,
  IngestEvent,
  IngestRequest,
  LibraryChange,
  Playlist,
  PlaylistEntry,
  PlayerSnapshot,
  QueueSnapshot,
  RepeatMode,
  Track,
  WaveformEnvelope,
} from './types';

export type Unsubscribe = () => void;

export type TrackSort = 'title' | 'artist' | 'album' | 'addedAt' | 'lastPlayedAt';

export interface TrackQuery {
  sort?: TrackSort;
  descending?: boolean;
  favoritesOnly?: boolean;
  offlineOnly?: boolean;
  albumId?: string;
  artistId?: string;
  limit?: number;
  offset?: number;
}

export interface LibraryRepository {
  cacheCatalogTrack(track: CatalogTrack, save?: boolean): Promise<string>;
  setOfflineUri(trackId: string, uri: string | null): Promise<void>;
  removeFolderTracks(root: string, remainingRoots: string[]): Promise<void>;
  getTracks(query?: TrackQuery): Promise<Track[]>;
  getTracksByIds(ids: string[]): Promise<Track[]>;
  getTrackCount(): Promise<number>;
  getTrack(id: string): Promise<Track | null>;
  getAlbums(): Promise<Album[]>;
  getAlbum(id: string): Promise<Album | null>;
  getArtists(): Promise<Artist[]>;
  getArtist(id: string): Promise<Artist | null>;
  /** FTS-backed search across title/artist/album. */
  search(term: string, limit?: number): Promise<Track[]>;
  setFavorite(trackId: string, favorite: boolean): Promise<void>;
  recordPlay(trackId: string, playedAt: number): Promise<void>;
  /**
   * Deletion semantics differ by source (managed files are deleted from disk;
   * mediaStore rows are only removed from the library) — final UX rules are a
   * deferred decision; implementations must not touch MediaStore content.
   */
  removeTrack(trackId: string): Promise<void>;
  subscribe(listener: (change: LibraryChange) => void): Unsubscribe;
}

export interface PlaylistRepository {
  list(): Promise<Playlist[]>;
  get(id: string): Promise<{ playlist: Playlist; entries: PlaylistEntry[] } | null>;
  create(name: string): Promise<Playlist>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
  addTracks(playlistId: string, trackIds: string[]): Promise<void>;
  removeEntry(playlistId: string, entryId: string): Promise<void>;
  moveEntry(playlistId: string, entryId: string, toPosition: number): Promise<void>;
  subscribe(listener: (change: LibraryChange) => void): Unsubscribe;
}

export interface WaveformRepository {
  get(trackId: string): Promise<WaveformEnvelope | null>;
  save(envelope: WaveformEnvelope): Promise<void>;
  remove(trackId: string): Promise<void>;
}

/**
 * Seam over metadata extraction so the backing implementation can change
 * per-platform (Android: @missingcore/react-native-metadata-retriever;
 * iOS/managed: patched @missingcore/audio-metadata) or be swapped for a
 * native module later without touching ingestion.
 */
export interface AudioMetadataExtractor {
  /** Never throws for bad tags — returns best-effort fields with nulls. Throws only on unreadable input. */
  extract(uri: string): Promise<ExtractedMetadata>;
}

export interface LoadQueueOptions {
  autoplay?: boolean;
  startPositionMs?: number;
}

/**
 * Facade over the playback engine (expo-audio pending the P1 gate). The UI
 * only ever talks to this interface — no engine types may leak through it.
 */
export interface PlayerController {
  loadQueue(queue: QueueSnapshot, options?: LoadQueueOptions): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  toggle(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  skipTo(index: number): Promise<void>;
  /** Inserts a saved track immediately after the current queue entry. */
  enqueueNext(trackId: string): Promise<void>;
  seekTo(positionMs: number): Promise<void>;
  seekBy(deltaMs: number): Promise<void>;
  setRate(rate: number): Promise<void>;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  setRepeat(mode: RepeatMode): Promise<void>;
  setShuffle(enabled: boolean): Promise<void>;
  getSnapshot(): PlayerSnapshot;
  getQueue(): QueueSnapshot;
  subscribe(listener: (snapshot: PlayerSnapshot) => void): Unsubscribe;
  subscribeQueue(listener: (queue: QueueSnapshot) => void): Unsubscribe;
}

export interface Ingestor {
  /** Returns immediately; progress arrives via subscribe. One batch at a time. */
  start(request: IngestRequest): Promise<{ batchId: string }>;
  cancel(batchId: string): Promise<void>;
  subscribe(listener: (event: IngestEvent) => void): Unsubscribe;
}
