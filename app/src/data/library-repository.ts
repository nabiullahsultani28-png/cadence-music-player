import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import type { LibraryRepository, TrackQuery, TrackSort, Unsubscribe } from '@/core/contracts';
import type { Album, Artist, AudioFormat, CatalogTrack, LibraryChange, Track, TrackSource } from '@/core/types';

import type { LibraryChangeEmitter } from './events';
import { ExpoFileGateway, type FileGateway } from './ingest/file-gateway';

interface TrackRow {
  provider_id: string | null;
  downloadable: number;
  offline_uri: string | null;
  id: string;
  source_kind: string;
  file_uri: string | null;
  content_key: string | null;
  content_uri: string | null;
  media_store_id: string | null;
  size_bytes: number | null;
  modified_at: number | null;
  title: string;
  artist: string | null;
  album: string | null;
  album_id: string | null;
  artist_id: string | null;
  track_number: number | null;
  disc_number: number | null;
  year: number | null;
  duration_ms: number | null;
  format: string;
  artwork_uri: string | null;
  has_waveform: number;
  favorite: number;
  added_at: number;
  play_count: number;
  last_played_at: number | null;
}

interface AlbumRow {
  id: string;
  title: string;
  artist_id: string | null;
  artist_name: string | null;
  artwork_uri: string | null;
  year: number | null;
  track_count: number;
}

interface ArtistRow {
  id: string;
  name: string;
  track_count: number;
  album_count: number;
}

const AUDIO_FORMATS: readonly string[] = [
  'mp3',
  'm4a',
  'flac',
  'wav',
  'ogg',
  'opus',
  'unknown',
];
const SQLITE_ID_CHUNK_SIZE = 400;
const VISIBLE_TRACK = "(source_kind != 'stream' OR catalog_saved = 1 OR offline_uri IS NOT NULL OR favorite = 1)";

const TRACK_ORDER_BY: Record<TrackSort, string> = {
  title: 'title COLLATE NOCASE',
  artist: 'artist COLLATE NOCASE',
  album: 'album COLLATE NOCASE',
  addedAt: 'added_at',
  lastPlayedAt: 'last_played_at',
};

const ALBUM_SELECT = `
  SELECT a.id, a.title, a.artist_id, a.artist_name, a.artwork_uri, a.year,
         COUNT(t.id) AS track_count
  FROM albums a
  LEFT JOIN tracks t ON t.album_id = a.id AND (t.source_kind != 'stream' OR t.catalog_saved = 1 OR t.offline_uri IS NOT NULL OR t.favorite = 1)
`;

const ARTIST_SELECT = `
  SELECT ar.id, ar.name,
         COUNT(t.id) AS track_count,
         COUNT(DISTINCT t.album_id) AS album_count
  FROM artists ar
  LEFT JOIN tracks t ON t.artist_id = ar.id AND (t.source_kind != 'stream' OR t.catalog_saved = 1 OR t.offline_uri IS NOT NULL OR t.favorite = 1)
`;

export class SqliteLibraryRepository implements LibraryRepository {
  constructor(
    private readonly db: SQLiteDatabase,
    private readonly changes: LibraryChangeEmitter,
    /** Deleting an app-owned copy needs real filesystem access; see FileGateway. */
    private readonly files: FileGateway = new ExpoFileGateway(),
  ) {}

  async getTracks(query: TrackQuery = {}): Promise<Track[]> {
    const clauses: string[] = [VISIBLE_TRACK];
    const params: SQLiteBindValue[] = [];
    if (query.offlineOnly) clauses.push("(source_kind != 'stream' OR offline_uri IS NOT NULL)");

    if (query.favoritesOnly) {
      clauses.push('favorite = 1');
    }
    if (query.albumId !== undefined) {
      clauses.push('album_id = ?');
      params.push(query.albumId);
    }
    if (query.artistId !== undefined) {
      clauses.push('artist_id = ?');
      params.push(query.artistId);
    }

    let sql = 'SELECT * FROM tracks';
    if (clauses.length > 0) {
      sql += ` WHERE ${clauses.join(' AND ')}`;
    }

    const direction = query.descending ? 'DESC' : 'ASC';
    if (query.sort === undefined && query.albumId !== undefined) {
      // Album views default to disc/track order rather than alphabetical.
      sql += ` ORDER BY disc_number ${direction}, track_number ${direction}, title COLLATE NOCASE ${direction}`;
    } else {
      const primary = TRACK_ORDER_BY[query.sort ?? 'title'];
      sql += ` ORDER BY ${primary} ${direction}, title COLLATE NOCASE ASC`;
    }

    if (query.limit !== undefined) {
      sql += ' LIMIT ?';
      params.push(query.limit);
    } else if (query.offset !== undefined) {
      sql += ' LIMIT -1';
    }
    if (query.offset !== undefined) {
      sql += ' OFFSET ?';
      params.push(query.offset);
    }

    const rows = await this.db.getAllAsync<TrackRow>(sql, params);
    return rows.map(rowToTrack);
  }

  async getTrack(id: string): Promise<Track | null> {
    const row = await this.db.getFirstAsync<TrackRow>('SELECT * FROM tracks WHERE id = ?', [id]);
    return row ? rowToTrack(row) : null;
  }

  async getTracksByIds(ids: string[]): Promise<Track[]> {
    const uniqueIds = [...new Set(ids)];
    const rows: TrackRow[] = [];
    for (let start = 0; start < uniqueIds.length; start += SQLITE_ID_CHUNK_SIZE) {
      const chunk = uniqueIds.slice(start, start + SQLITE_ID_CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      rows.push(
        ...(await this.db.getAllAsync<TrackRow>(
          `SELECT * FROM tracks WHERE id IN (${placeholders})`,
          chunk,
        )),
      );
    }
    return rows.map(rowToTrack);
  }

  async getTrackCount(): Promise<number> {
    const row = await this.db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM tracks WHERE ${VISIBLE_TRACK}`,
    );
    return row?.count ?? 0;
  }

  async getAlbums(): Promise<Album[]> {
    const rows = await this.db.getAllAsync<AlbumRow>(
      `${ALBUM_SELECT} GROUP BY a.id ORDER BY a.sortable`,
    );
    return rows.map(rowToAlbum);
  }

  async getAlbum(id: string): Promise<Album | null> {
    const row = await this.db.getFirstAsync<AlbumRow>(
      `${ALBUM_SELECT} WHERE a.id = ? GROUP BY a.id`,
      [id],
    );
    return row ? rowToAlbum(row) : null;
  }

  async getArtists(): Promise<Artist[]> {
    const rows = await this.db.getAllAsync<ArtistRow>(
      `${ARTIST_SELECT} GROUP BY ar.id HAVING COUNT(t.id) > 0 ORDER BY ar.name COLLATE NOCASE`,
    );
    return rows.map(rowToArtist);
  }

  async getArtist(id: string): Promise<Artist | null> {
    const row = await this.db.getFirstAsync<ArtistRow>(
      `${ARTIST_SELECT} WHERE ar.id = ? GROUP BY ar.id`,
      [id],
    );
    return row ? rowToArtist(row) : null;
  }

  async search(term: string, limit = 50): Promise<Track[]> {
    if (Platform.OS === 'web') {
      const tokens = searchTokens(term);
      if (tokens.length === 0) {
        return [];
      }
      const clauses = tokens.map(
        () =>
          `(instr(lower(title), ?) > 0 OR instr(lower(coalesce(artist, '')), ?) > 0 OR instr(lower(coalesce(album, '')), ?) > 0)`,
      );
      const params = tokens.flatMap((token) => [token, token, token]);
      const rows = await this.db.getAllAsync<TrackRow>(
        `SELECT * FROM tracks WHERE ${VISIBLE_TRACK} AND ${clauses.join(' AND ')} ORDER BY title COLLATE NOCASE LIMIT ?`,
        [...params, limit],
      );
      return rows.map(rowToTrack);
    }

    const match = toPrefixMatchQuery(term);
    if (!match) {
      return [];
    }
    const rows = await this.db.getAllAsync<TrackRow>(
      `SELECT t.*
       FROM tracks_fts
       JOIN tracks t ON t.rowid = tracks_fts.rowid
       WHERE tracks_fts MATCH ? AND ${VISIBLE_TRACK}
       ORDER BY tracks_fts.rank
       LIMIT ?`,
      [match, limit],
    );
    return rows.map(rowToTrack);
  }

  async setFavorite(trackId: string, favorite: boolean): Promise<void> {
    const result = await this.db.runAsync('UPDATE tracks SET favorite = ? WHERE id = ?', [
      favorite ? 1 : 0,
      trackId,
    ]);
    if (result.changes > 0) {
      this.changes.emit({ scope: 'tracks', trackIds: [trackId] });
    }
  }

  async cacheCatalogTrack(track: CatalogTrack, save = false): Promise<string> {
    const id = `audius:${track.providerId}`;
    const artistId = `artist:${track.artist.trim().toLowerCase().replace(/\s+/g, ' ')}`;
    await this.db.runAsync('INSERT INTO artists(id, name) VALUES (?, ?) ON CONFLICT(id) DO NOTHING', [artistId, track.artist]);
    await this.db.runAsync(`INSERT INTO tracks
      (id, source_kind, provider_id, title, artist, duration_ms, format, artwork_uri, added_at, downloadable, catalog_saved, artist_id)
      VALUES (?, 'stream', ?, ?, ?, ?, 'mp3', ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET title = excluded.title, artist = excluded.artist,
      duration_ms = excluded.duration_ms, artwork_uri = excluded.artwork_uri,
      downloadable = excluded.downloadable, artist_id = excluded.artist_id, catalog_saved = MAX(tracks.catalog_saved, excluded.catalog_saved)`,
      [id, track.providerId, track.title, track.artist, track.durationMs, track.artworkUri,
        Date.now(), track.downloadable ? 1 : 0, save ? 1 : 0, artistId]);
    if (save) { this.changes.emit({ scope: 'tracks', trackIds: [id] }); this.changes.emit({ scope: 'artists' }); }
    return id;
  }

  async setOfflineUri(trackId: string, uri: string | null): Promise<void> {
    const previous = await this.getTrack(trackId);
    const result = await this.db.runAsync(
      "UPDATE tracks SET offline_uri = ?, catalog_saved = 1 WHERE id = ? AND source_kind = 'stream'",
      [uri, trackId]);
    if (!result.changes) throw new Error('This song is no longer in your library.');
    if (previous?.source.kind === 'stream' && previous.source.offlineUri && previous.source.offlineUri !== uri) {
      await this.files.delete(previous.source.offlineUri).catch(() => undefined);
    }
    this.changes.emit({ scope: 'tracks', trackIds: [trackId] });
  }

  async removeFolderTracks(root: string, remainingRoots: string[]): Promise<void> {
    // Roots and stored reference URIs are normalized by the desktop bridge.
    const contains = (uri: string, directory: string) => uri.startsWith(directory.replace(/\/$/, '') + '/');
    const rows = await this.db.getAllAsync<{ id: string; content_uri: string }>(
      "SELECT id, content_uri FROM tracks WHERE source_kind = 'mediaStore'");
    const removed = rows.filter((row) => contains(row.content_uri, root) &&
      !remainingRoots.some((remaining) => contains(row.content_uri, remaining)));
    await this.db.withTransactionAsync(async () => {
      for (const row of removed) await this.db.runAsync('DELETE FROM tracks WHERE id = ?', [row.id]);
      await this.db.execAsync(`DELETE FROM albums WHERE id NOT IN (SELECT album_id FROM tracks WHERE album_id IS NOT NULL);
        DELETE FROM artists WHERE id NOT IN (SELECT artist_id FROM tracks WHERE artist_id IS NOT NULL);`);
    });
    this.changes.emit({ scope: 'all' });
  }

  async recordPlay(trackId: string, playedAt: number): Promise<void> {
    const result = await this.db.runAsync(
      'UPDATE tracks SET play_count = play_count + 1, last_played_at = ? WHERE id = ?',
      [playedAt, trackId],
    );
    if (result.changes > 0) {
      this.changes.emit({ scope: 'tracks', trackIds: [trackId] });
    }
  }

  async removeTrack(trackId: string): Promise<void> {
    const row = await this.db.getFirstAsync<TrackRow>('SELECT * FROM tracks WHERE id = ?', [
      trackId,
    ]);
    if (!row) {
      return;
    }

    let entriesRemoved = 0;
    await this.db.withTransactionAsync(async () => {
      const entries = await this.db.runAsync(
        'DELETE FROM playlist_entries WHERE track_id = ?',
        [trackId],
      );
      entriesRemoved = entries.changes;
      await this.db.runAsync('DELETE FROM waveforms WHERE track_id = ?', [trackId]);
      await this.db.runAsync('DELETE FROM tracks WHERE id = ?', [trackId]);
      // Aggregation rows are derived from tracks; drop the ones now orphaned.
      await this.db.runAsync(
        'DELETE FROM albums WHERE id NOT IN (SELECT DISTINCT album_id FROM tracks WHERE album_id IS NOT NULL)',
      );
      await this.db.runAsync(
        'DELETE FROM artists WHERE id NOT IN (SELECT DISTINCT artist_id FROM tracks WHERE artist_id IS NOT NULL)',
      );
    });

    // Delete the app-owned copy only after the database transaction commits.
    // If SQL fails, the library row must keep pointing at a playable file.
    // Artwork is deduplicated and intentionally left in place; MediaStore
    // content is device-owned and must never be removed here.
    if (row.source_kind === 'managed' && row.file_uri) {
      try {
        await this.files.delete(row.file_uri);
      } catch {
        // A leftover managed copy is safer than losing user audio.
      }
    }
    if (row.source_kind === 'stream' && row.offline_uri) {
      await this.files.delete(row.offline_uri).catch(() => undefined);
    }

    this.changes.emit({ scope: 'tracks', trackIds: [trackId] });
    if (row.album_id) {
      this.changes.emit({ scope: 'albums' });
    }
    if (row.artist_id) {
      this.changes.emit({ scope: 'artists' });
    }
    if (entriesRemoved > 0) {
      this.changes.emit({ scope: 'playlists', playlistId: null });
    }
  }

  subscribe(listener: (change: LibraryChange) => void): Unsubscribe {
    return this.changes.subscribe(listener);
  }
}

function rowToTrack(row: TrackRow): Track {
  return {
    id: row.id,
    source: rowToSource(row),
    title: row.title,
    artist: row.artist,
    album: row.album,
    albumId: row.album_id,
    artistId: row.artist_id,
    trackNumber: row.track_number,
    discNumber: row.disc_number,
    year: row.year,
    durationMs: row.duration_ms,
    format: toAudioFormat(row.format),
    artworkUri: row.artwork_uri,
    hasWaveform: row.has_waveform === 1,
    favorite: row.favorite === 1,
    addedAt: row.added_at,
    playCount: row.play_count,
    lastPlayedAt: row.last_played_at,
  };
}

function rowToSource(row: TrackRow): TrackSource {
  if (row.source_kind === 'stream') {
    return { kind: 'stream', provider: 'audius', providerId: row.provider_id ?? '',
      downloadable: row.downloadable === 1, offlineUri: row.offline_uri };
  }
  if (row.source_kind === 'mediaStore') {
    return {
      kind: 'mediaStore',
      contentUri: row.content_uri ?? '',
      mediaStoreId: row.media_store_id ?? '',
      sizeBytes: row.size_bytes ?? 0,
      modifiedAt: row.modified_at ?? 0,
    };
  }
  return { kind: 'managed', fileUri: row.file_uri ?? '', contentKey: row.content_key };
}

function rowToAlbum(row: AlbumRow): Album {
  return {
    id: row.id,
    title: row.title,
    artistId: row.artist_id,
    artistName: row.artist_name,
    artworkUri: row.artwork_uri,
    trackCount: row.track_count,
    year: row.year,
  };
}

function rowToArtist(row: ArtistRow): Artist {
  return {
    id: row.id,
    name: row.name,
    trackCount: row.track_count,
    albumCount: row.album_count,
  };
}

function toAudioFormat(value: string): AudioFormat {
  return AUDIO_FORMATS.includes(value) ? (value as AudioFormat) : 'unknown';
}

/**
 * Builds an FTS5 MATCH expression with every token quoted (so user input can
 * never inject FTS syntax) and prefix-starred for search-as-you-type.
 */
function toPrefixMatchQuery(term: string): string | null {
  const tokens = searchTokens(term);
  if (tokens.length === 0) {
    return null;
  }
  return tokens.map((token) => `"${token}"*`).join(' ');
}

function searchTokens(term: string): string[] {
  return term
    .split(/\s+/)
    .map((token) => token.replace(/"/g, '').trim())
    .filter((token) => token.length > 0)
    .map((token) => token.toLowerCase());
}
