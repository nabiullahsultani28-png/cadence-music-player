import type { SQLiteDatabase } from 'expo-sqlite';

import type { AudioFormat, TrackSource } from '@/core/types';

import { albumIdFor, artistIdFor, newId, sortableAlbumTitle } from './db';

/**
 * Ingestion-facing input: ExtractedMetadata after ingestion has already
 * persisted the deduped artwork file (bytes never reach the data layer),
 * plus the resolved TrackSource.
 */
export interface NewTrack {
  source: Exclude<TrackSource, { kind: 'stream' }>;
  title: string | null;
  artist: string | null;
  album: string | null;
  /** Album-level artist when tags carry one; album identity falls back to `artist`. */
  albumArtist?: string | null;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  durationMs: number | null;
  format: AudioFormat;
  artworkUri: string | null;
  /** Defaults to Date.now(); only applied to newly created rows. */
  addedAt?: number;
}

export interface TrackUpsertResult {
  trackId: string;
  albumId: string | null;
  artistId: string | null;
  created: boolean;
}

/**
 * Insert or update one track plus its derived albums/artists rows. Does NOT
 * emit LibraryChange — batch callers emit once after committing. For batched
 * ingest, wrap calls in `db.withTransactionAsync` (or pass the `txn` handle
 * from `withExclusiveTransactionAsync` — it shares the SQLiteDatabase shape).
 *
 * Dedupe identity: managed → file_uri; mediaStore → media_store_id. Re-ingest
 * refreshes metadata but preserves favorite/play stats/added_at/has_waveform.
 */
export async function insertOrUpdateTrack(
  db: SQLiteDatabase,
  input: NewTrack,
): Promise<TrackUpsertResult> {
  const source = input.source;
  const title = cleanTag(input.title) ?? fallbackTitle(source);
  const artist = cleanTag(input.artist);
  const album = cleanTag(input.album);
  const albumArtist = cleanTag(input.albumArtist ?? null) ?? artist;
  const artistId = artist ? artistIdFor(artist) : null;
  const albumId = album ? albumIdFor(album, albumArtist) : null;

  if (artist && artistId) {
    // First-seen casing wins so artist rows stay stable across re-ingest.
    await db.runAsync(
      'INSERT INTO artists (id, name) VALUES (?, ?) ON CONFLICT(id) DO NOTHING',
      [artistId, artist],
    );
  }

  if (album && albumId) {
    await db.runAsync(
      `INSERT INTO albums (id, title, artist_id, artist_name, artwork_uri, year, sortable)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         artwork_uri = COALESCE(albums.artwork_uri, excluded.artwork_uri),
         year = COALESCE(albums.year, excluded.year)`,
      [
        albumId,
        album,
        albumArtist ? artistIdFor(albumArtist) : null,
        albumArtist,
        input.artworkUri,
        input.year,
        sortableAlbumTitle(album),
      ],
    );
  }

  // Managed identity prefers the stable content key (survives copy renames);
  // file_uri stays as the fallback for legacy rows without one.
  const existing =
    source.kind === 'managed'
      ? source.contentKey
        ? await db.getFirstAsync<{ id: string }>(
            "SELECT id FROM tracks WHERE source_kind = 'managed' AND (content_key = ? OR file_uri = ?)",
            [source.contentKey, source.fileUri],
          )
        : await db.getFirstAsync<{ id: string }>(
            "SELECT id FROM tracks WHERE source_kind = 'managed' AND file_uri = ?",
            [source.fileUri],
          )
      : await db.getFirstAsync<{ id: string }>(
          "SELECT id FROM tracks WHERE source_kind = 'mediaStore' AND media_store_id = ?",
          [source.mediaStoreId],
        );

  const contentUri = source.kind === 'mediaStore' ? source.contentUri : null;
  const sizeBytes = source.kind === 'mediaStore' ? source.sizeBytes : null;
  const modifiedAt = source.kind === 'mediaStore' ? source.modifiedAt : null;

  const contentKey = source.kind === 'managed' ? source.contentKey : null;

  if (existing) {
    // content_uri can be re-issued by MediaStore, so source columns refresh too.
    await db.runAsync(
      `UPDATE tracks SET
         content_key = COALESCE(?, content_key),
         content_uri = ?, size_bytes = ?, modified_at = ?,
         title = ?, artist = ?, album = ?, album_id = ?, artist_id = ?,
         track_number = ?, disc_number = ?, year = ?, duration_ms = ?,
         format = ?, artwork_uri = COALESCE(?, artwork_uri)
       WHERE id = ?`,
      [
        contentKey,
        contentUri,
        sizeBytes,
        modifiedAt,
        title,
        artist,
        album,
        albumId,
        artistId,
        input.trackNumber,
        input.discNumber,
        input.year,
        input.durationMs,
        input.format,
        input.artworkUri,
        existing.id,
      ],
    );
    return { trackId: existing.id, albumId, artistId, created: false };
  }

  const trackId = newId();
  await db.runAsync(
    `INSERT INTO tracks (
       id, source_kind, file_uri, content_key, content_uri, media_store_id, size_bytes, modified_at,
       title, artist, album, album_id, artist_id,
       track_number, disc_number, year, duration_ms, format, artwork_uri, added_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      trackId,
      source.kind,
      source.kind === 'managed' ? source.fileUri : null,
      contentKey,
      contentUri,
      source.kind === 'mediaStore' ? source.mediaStoreId : null,
      sizeBytes,
      modifiedAt,
      title,
      artist,
      album,
      albumId,
      artistId,
      input.trackNumber,
      input.discNumber,
      input.year,
      input.durationMs,
      input.format,
      input.artworkUri,
      input.addedAt ?? Date.now(),
    ],
  );
  return { trackId, albumId, artistId, created: true };
}

function cleanTag(value: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function fallbackTitle(source: Exclude<TrackSource, { kind: 'stream' }>): string {
  const uri = source.kind === 'managed' ? source.fileUri : source.contentUri;
  const lastSegment = uri.split('/').pop() ?? '';
  let decoded = lastSegment;
  try {
    decoded = decodeURIComponent(lastSegment);
  } catch {
    // Malformed percent-encoding — keep the raw segment.
  }
  const stem = decoded.replace(/\.[^.]+$/, '').trim();
  return stem || 'Unknown Title';
}
