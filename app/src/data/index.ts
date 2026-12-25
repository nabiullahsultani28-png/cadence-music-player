import type { SQLiteDatabase } from 'expo-sqlite';

import type {
  Ingestor,
  LibraryRepository,
  PlaylistRepository,
  WaveformRepository,
} from '@/core/contracts';

import { openLibraryDatabase } from './db';
import { LibraryChangeEmitter } from './events';
import { createIngestSystem, ExpoFileGateway, type IngestPlatform } from './ingest';
import { SqliteLibraryRepository } from './library-repository';
import { SqlitePlaylistRepository } from './playlist-repository';
import { SqliteWaveformRepository } from './waveform-repository';

export {
  LIBRARY_DATABASE_NAME,
  albumIdFor,
  artistIdFor,
  migrateLibraryDatabase,
  newId,
  openLibraryDatabase,
  resetLibraryDatabase,
  sortableAlbumTitle,
} from './db';
export { LibraryChangeEmitter, type LibraryChangeListener } from './events';
export {
  ExpoFileGateway,
  createIngestSystem,
  type FileGateway,
  type IngestPlatform,
} from './ingest';
export { SqliteLibraryRepository } from './library-repository';
export { SqlitePlaylistRepository } from './playlist-repository';
export { SqliteWaveformRepository } from './waveform-repository';
export { insertOrUpdateTrack, type NewTrack, type TrackUpsertResult } from './track-upsert';

export interface DataLayer {
  library: LibraryRepository;
  playlists: PlaylistRepository;
  waveforms: WaveformRepository;
  /**
   * Shared bus behind every repository. Exposed so ingestion (which writes
   * via insertOrUpdateTrack, outside the repositories) can broadcast a single
   * invalidation after committing a batch.
   */
  changes: LibraryChangeEmitter;
}

export function createDataLayer(
  db: SQLiteDatabase,
  platform: IngestPlatform = { files: new ExpoFileGateway() },
): DataLayer {
  const changes = new LibraryChangeEmitter();
  return {
    library: new SqliteLibraryRepository(db, changes, platform.files),
    playlists: new SqlitePlaylistRepository(db, changes),
    waveforms: new SqliteWaveformRepository(db, changes),
    changes,
  };
}

export async function createDataSystem(
  platform: IngestPlatform = { files: new ExpoFileGateway() },
): Promise<{
  library: LibraryRepository;
  playlists: PlaylistRepository;
  waveforms: WaveformRepository;
  ingestor: Ingestor;
  dispose: () => Promise<void>;
}> {
  const db = await openLibraryDatabase();
  const dataLayer = createDataLayer(db, platform);
  const { ingestor } = createIngestSystem({ db, dataLayer, platform });
  return {
    library: dataLayer.library,
    playlists: dataLayer.playlists,
    waveforms: dataLayer.waveforms,
    ingestor,
    dispose: () => db.closeAsync(),
  };
}
