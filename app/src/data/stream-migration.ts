/** Run in a transaction with foreign_keys OFF; caller checks foreign_key_check
 * before commit and restores the pragma. Preserve rowids for the FTS index. */
export const STREAM_MIGRATION = `
CREATE TABLE tracks_next (
  id TEXT PRIMARY KEY NOT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('managed', 'mediaStore', 'stream')),
  file_uri TEXT, content_key TEXT, content_uri TEXT, media_store_id TEXT,
  size_bytes INTEGER, modified_at INTEGER,
  title TEXT NOT NULL, artist TEXT, album TEXT, album_id TEXT, artist_id TEXT,
  track_number INTEGER, disc_number INTEGER, year INTEGER, duration_ms INTEGER,
  format TEXT NOT NULL DEFAULT 'unknown', artwork_uri TEXT,
  has_waveform INTEGER NOT NULL DEFAULT 0, favorite INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL, play_count INTEGER NOT NULL DEFAULT 0, last_played_at INTEGER,
  provider_id TEXT, downloadable INTEGER NOT NULL DEFAULT 0, offline_uri TEXT,
  catalog_saved INTEGER NOT NULL DEFAULT 0
);
INSERT INTO tracks_next (
  rowid, id, source_kind, file_uri, content_key, content_uri, media_store_id,
  size_bytes, modified_at, title, artist, album, album_id, artist_id,
  track_number, disc_number, year, duration_ms, format, artwork_uri,
  has_waveform, favorite, added_at, play_count, last_played_at
) SELECT rowid, * FROM tracks;
DROP TABLE tracks;
ALTER TABLE tracks_next RENAME TO tracks;
CREATE INDEX idx_tracks_title ON tracks(title);
CREATE INDEX idx_tracks_content_key ON tracks(content_key);
CREATE INDEX idx_tracks_artist_id ON tracks(artist_id);
CREATE INDEX idx_tracks_album_id ON tracks(album_id);
CREATE INDEX idx_tracks_favorite_title ON tracks(favorite, title COLLATE NOCASE);
CREATE INDEX idx_tracks_added_at ON tracks(added_at);
CREATE INDEX idx_tracks_last_played_at ON tracks(last_played_at);
CREATE UNIQUE INDEX idx_tracks_provider ON tracks(provider_id) WHERE source_kind = 'stream';
`;
