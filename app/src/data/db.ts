import {
  deleteDatabaseAsync,
  openDatabaseAsync,
  type SQLiteDatabase,
} from 'expo-sqlite';
import { Platform } from 'react-native';
import { STREAM_MIGRATION } from './stream-migration';

export const LIBRARY_DATABASE_NAME = 'library.db';

/**
 * Schema v1. tracks_fts is an external-content FTS5 table synced by triggers;
 * FTS5 is compiled into native expo-sqlite builds by default (the
 * `expo.sqlite.enableFTS` build prop only exists to opt OUT). The web WASM
 * build does not include FTS5, so web creates the core schema only and the
 * repository uses a small-library fallback search.
 *
 * The FTS rowid mapping relies on tracks' implicit rowid staying stable — the
 * PK is TEXT, so never VACUUM without rebuilding the index via
 * `INSERT INTO tracks_fts(tracks_fts) VALUES ('rebuild')`.
 */
const SCHEMA_V1_CORE = `
CREATE TABLE tracks (
  id TEXT PRIMARY KEY NOT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('managed', 'mediaStore')),
  file_uri TEXT,
  content_key TEXT,
  content_uri TEXT,
  media_store_id TEXT,
  size_bytes INTEGER,
  modified_at INTEGER,
  title TEXT NOT NULL,
  artist TEXT,
  album TEXT,
  album_id TEXT,
  artist_id TEXT,
  track_number INTEGER,
  disc_number INTEGER,
  year INTEGER,
  duration_ms INTEGER,
  format TEXT NOT NULL DEFAULT 'unknown',
  artwork_uri TEXT,
  has_waveform INTEGER NOT NULL DEFAULT 0,
  favorite INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL,
  play_count INTEGER NOT NULL DEFAULT 0,
  last_played_at INTEGER
);

CREATE TABLE albums (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  artist_id TEXT,
  artist_name TEXT,
  artwork_uri TEXT,
  year INTEGER,
  sortable TEXT NOT NULL
);

CREATE TABLE artists (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL
);

CREATE TABLE playlists (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE playlist_entries (
  id TEXT PRIMARY KEY NOT NULL,
  playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  position REAL NOT NULL
);

CREATE TABLE waveforms (
  track_id TEXT PRIMARY KEY NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  peaks TEXT NOT NULL,
  rms TEXT
);

CREATE INDEX idx_tracks_title ON tracks(title);
CREATE INDEX idx_tracks_content_key ON tracks(content_key);
CREATE INDEX idx_tracks_artist_id ON tracks(artist_id);
CREATE INDEX idx_tracks_album_id ON tracks(album_id);
CREATE INDEX idx_playlist_entries_playlist ON playlist_entries(playlist_id, position);
`;

const SCHEMA_V1_FTS = `
CREATE VIRTUAL TABLE tracks_fts USING fts5(
  title,
  artist,
  album,
  content='tracks',
  content_rowid='rowid',
  prefix='2 3 4',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER tracks_fts_after_insert AFTER INSERT ON tracks BEGIN
  INSERT INTO tracks_fts(rowid, title, artist, album)
  VALUES (new.rowid, new.title, new.artist, new.album);
END;

CREATE TRIGGER tracks_fts_after_delete AFTER DELETE ON tracks BEGIN
  INSERT INTO tracks_fts(tracks_fts, rowid, title, artist, album)
  VALUES ('delete', old.rowid, old.title, old.artist, old.album);
END;

CREATE TRIGGER tracks_fts_after_update
AFTER UPDATE OF title, artist, album ON tracks BEGIN
  INSERT INTO tracks_fts(tracks_fts, rowid, title, artist, album)
  VALUES ('delete', old.rowid, old.title, old.artist, old.album);
  INSERT INTO tracks_fts(rowid, title, artist, album)
  VALUES (new.rowid, new.title, new.artist, new.album);
END;
`;

const SCHEMA_V2_LIBRARY_INDEXES = `
CREATE INDEX IF NOT EXISTS idx_tracks_favorite_title
  ON tracks(favorite, title COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_tracks_added_at ON tracks(added_at);
CREATE INDEX IF NOT EXISTS idx_tracks_last_played_at ON tracks(last_played_at);
`;

interface Migration {
  toVersion: number;
  rebuild?: boolean;
  up(db: SQLiteDatabase): Promise<void>;
}

const MIGRATIONS: Migration[] = [
  {
    toVersion: 1,
    up: async (db) => {
      await db.execAsync(SCHEMA_V1_CORE);
      if (Platform.OS !== 'web') {
        await db.execAsync(SCHEMA_V1_FTS);
      }
    },
  },
  {
    toVersion: 2,
    up: async (db) => {
      await db.execAsync(SCHEMA_V2_LIBRARY_INDEXES);
    },
  },
  {
    toVersion: 3,
    rebuild: true,
    up: async (db) => {
      if (Platform.OS !== 'web') {
        await db.execAsync(`DROP TRIGGER IF EXISTS tracks_fts_after_insert;
          DROP TRIGGER IF EXISTS tracks_fts_after_delete;
          DROP TRIGGER IF EXISTS tracks_fts_after_update;
          DROP TABLE IF EXISTS tracks_fts;`);
      }
      await db.execAsync(STREAM_MIGRATION);
      if (Platform.OS !== 'web') {
        await db.execAsync(SCHEMA_V1_FTS);
        await db.execAsync("INSERT INTO tracks_fts(tracks_fts) VALUES ('rebuild')");
      }
      const broken = await db.getAllAsync('PRAGMA foreign_key_check');
      if (broken.length) throw new Error('Library migration failed its relationship check.');
    },
  },
];

export async function migrateLibraryDatabase(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let current = row?.user_version ?? 0;

  for (const migration of MIGRATIONS) {
    if (migration.toVersion <= current) {
      continue;
    }
    if (migration.rebuild) await db.execAsync('PRAGMA foreign_keys = OFF');
    try {
      await db.withTransactionAsync(async () => {
      await migration.up(db);
      // PRAGMA cannot take bind params; toVersion is a trusted integer literal.
      await db.execAsync(`PRAGMA user_version = ${migration.toVersion}`);
      });
    } finally {
      if (migration.rebuild) await db.execAsync('PRAGMA foreign_keys = ON');
    }
    current = migration.toVersion;
  }
}

export async function openLibraryDatabase(
  databaseName: string = LIBRARY_DATABASE_NAME,
): Promise<SQLiteDatabase> {
  const db = await openDatabaseAsync(databaseName);
  try {
    await db.execAsync('PRAGMA journal_mode = WAL');
    // Per-connection pragma; cascades in the schema depend on it.
    await db.execAsync('PRAGMA foreign_keys = ON');
    await migrateLibraryDatabase(db);
    return db;
  } catch (error) {
    // A failed migration must not leave the web OPFS access handle or native
    // connection open; retrying would otherwise fail with an invalid VFS state.
    await db.closeAsync().catch(() => undefined);
    throw error;
  }
}

/**
 * Explicit disaster-recovery escape hatch for an unreadable database.
 * This is never called automatically: deleting the catalog also removes
 * playlists, favorites, and listening history, although audio files remain.
 */
export async function resetLibraryDatabase(
  databaseName: string = LIBRARY_DATABASE_NAME,
): Promise<void> {
  await deleteDatabaseAsync(databaseName);
}

/**
 * Random UUID v4. Prefers the runtime's crypto.randomUUID when present;
 * otherwise falls back to Math.random — expo-crypto is not installed, and the
 * collision odds are acceptable for a single-device local library (v1).
 */
export function newId(): string {
  const cryptoLike = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (typeof cryptoLike?.randomUUID === 'function') {
    return cryptoLike.randomUUID();
  }

  let out = '';
  for (const ch of 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx') {
    if (ch === 'x') {
      out += ((Math.random() * 16) | 0).toString(16);
    } else if (ch === 'y') {
      out += (((Math.random() * 4) | 0) + 8).toString(16);
    } else {
      out += ch;
    }
  }
  return out;
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Deterministic so re-ingesting the same tags dedupes into one artist row. */
export function artistIdFor(name: string): string {
  return `artist:${normalizeName(name)}`;
}

/** Album identity is title + album-level artist so same-named albums by different artists stay apart. */
export function albumIdFor(title: string, artistName: string | null): string {
  return `album:${normalizeName(title)}|${artistName ? normalizeName(artistName) : ''}`;
}

/** Sort key stored on albums; strips a leading English article. */
export function sortableAlbumTitle(title: string): string {
  return normalizeName(title).replace(/^the\s+/, '');
}
