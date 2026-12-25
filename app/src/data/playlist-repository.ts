import type { SQLiteDatabase } from 'expo-sqlite';

import type { PlaylistRepository, Unsubscribe } from '@/core/contracts';
import type { LibraryChange, Playlist, PlaylistEntry } from '@/core/types';

import { newId } from './db';
import type { LibraryChangeEmitter } from './events';

interface PlaylistRow {
  id: string;
  name: string;
  created_at: number;
  updated_at: number;
  entry_count: number;
  artwork_uri: string | null;
}

interface EntryRow {
  id: string;
  playlist_id: string;
  track_id: string;
  position: number;
}

const PLAYLIST_SELECT = `
  SELECT p.id, p.name, p.created_at, p.updated_at,
         (SELECT COUNT(*) FROM playlist_entries e WHERE e.playlist_id = p.id) AS entry_count,
         (SELECT t.artwork_uri
            FROM playlist_entries e
            JOIN tracks t ON t.id = e.track_id
           WHERE e.playlist_id = p.id AND t.artwork_uri IS NOT NULL
           ORDER BY e.position
           LIMIT 1) AS artwork_uri
  FROM playlists p
`;

export class SqlitePlaylistRepository implements PlaylistRepository {
  constructor(
    private readonly db: SQLiteDatabase,
    private readonly changes: LibraryChangeEmitter,
  ) {}

  async list(): Promise<Playlist[]> {
    const rows = await this.db.getAllAsync<PlaylistRow>(
      `${PLAYLIST_SELECT} ORDER BY p.updated_at DESC`,
    );
    return rows.map(rowToPlaylist);
  }

  async get(id: string): Promise<{ playlist: Playlist; entries: PlaylistEntry[] } | null> {
    const row = await this.db.getFirstAsync<PlaylistRow>(`${PLAYLIST_SELECT} WHERE p.id = ?`, [
      id,
    ]);
    if (!row) {
      return null;
    }
    const entryRows = await this.db.getAllAsync<EntryRow>(
      'SELECT id, playlist_id, track_id, position FROM playlist_entries WHERE playlist_id = ? ORDER BY position, id',
      [id],
    );
    return { playlist: rowToPlaylist(row), entries: entryRows.map(rowToEntry) };
  }

  async create(name: string): Promise<Playlist> {
    const normalizedName = normalizePlaylistName(name);
    const now = Date.now();
    const playlist: Playlist = {
      id: newId(),
      name: normalizedName,
      createdAt: now,
      updatedAt: now,
      entryCount: 0,
      artworkUri: null,
    };
    await this.db.runAsync(
      'INSERT INTO playlists (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
      [playlist.id, playlist.name, playlist.createdAt, playlist.updatedAt],
    );
    this.changes.emit({ scope: 'playlists', playlistId: playlist.id });
    return playlist;
  }

  async rename(id: string, name: string): Promise<void> {
    const normalizedName = normalizePlaylistName(name);
    const result = await this.db.runAsync(
      'UPDATE playlists SET name = ?, updated_at = ? WHERE id = ?',
      [normalizedName, Date.now(), id],
    );
    if (result.changes > 0) {
      this.changes.emit({ scope: 'playlists', playlistId: id });
    }
  }

  async remove(id: string): Promise<void> {
    let removed = 0;
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM playlist_entries WHERE playlist_id = ?', [id]);
      const result = await this.db.runAsync('DELETE FROM playlists WHERE id = ?', [id]);
      removed = result.changes;
    });
    if (removed > 0) {
      this.changes.emit({ scope: 'playlists', playlistId: id });
    }
  }

  async addTracks(playlistId: string, trackIds: string[]): Promise<void> {
    if (trackIds.length === 0) {
      return;
    }

    // Drop unknown ids (the FK would reject them) but keep requested order,
    // including intentional duplicates of the same track.
    const placeholders = trackIds.map(() => '?').join(', ');
    const existingRows = await this.db.getAllAsync<{ id: string }>(
      `SELECT id FROM tracks WHERE id IN (${placeholders})`,
      trackIds,
    );
    const known = new Set(existingRows.map((row) => row.id));
    const toAdd = trackIds.filter((trackId) => known.has(trackId));
    if (toAdd.length === 0) {
      return;
    }

    const maxRow = await this.db.getFirstAsync<{ max_position: number | null }>(
      'SELECT MAX(position) AS max_position FROM playlist_entries WHERE playlist_id = ?',
      [playlistId],
    );
    let position = maxRow?.max_position ?? 0;

    await this.db.withTransactionAsync(async () => {
      for (const trackId of toAdd) {
        position += 1;
        await this.db.runAsync(
          'INSERT INTO playlist_entries (id, playlist_id, track_id, position) VALUES (?, ?, ?, ?)',
          [newId(), playlistId, trackId, position],
        );
      }
      await this.touch(playlistId);
    });
    this.changes.emit({ scope: 'playlists', playlistId });
  }

  async removeEntry(playlistId: string, entryId: string): Promise<void> {
    const result = await this.db.runAsync(
      'DELETE FROM playlist_entries WHERE id = ? AND playlist_id = ?',
      [entryId, playlistId],
    );
    if (result.changes > 0) {
      await this.touch(playlistId);
      this.changes.emit({ scope: 'playlists', playlistId });
    }
  }

  /**
   * Fractional-index reorder: `toPosition` is the zero-based target index in
   * the ordered entry list. The moved entry lands at the midpoint between its
   * new neighbours; when float precision is exhausted the playlist renumbers.
   */
  async moveEntry(playlistId: string, entryId: string, toPosition: number): Promise<void> {
    const entries = await this.db.getAllAsync<{ id: string; position: number }>(
      'SELECT id, position FROM playlist_entries WHERE playlist_id = ? ORDER BY position, id',
      [playlistId],
    );
    const moving = entries.find((entry) => entry.id === entryId);
    if (!moving) {
      return;
    }

    const rest = entries.filter((entry) => entry.id !== entryId);
    const index = Math.max(0, Math.min(Math.trunc(toPosition), rest.length));
    const before = rest[index - 1]?.position;
    const after = rest[index]?.position;

    let newPosition: number;
    if (before === undefined && after === undefined) {
      newPosition = 1;
    } else if (before === undefined) {
      newPosition = (after as number) - 1;
    } else if (after === undefined) {
      newPosition = before + 1;
    } else {
      newPosition = (before + after) / 2;
    }

    const collides =
      !Number.isFinite(newPosition) ||
      (before !== undefined && newPosition <= before) ||
      (after !== undefined && newPosition >= after);

    await this.db.withTransactionAsync(async () => {
      if (collides) {
        const reordered = [...rest];
        reordered.splice(index, 0, moving);
        for (let i = 0; i < reordered.length; i += 1) {
          await this.db.runAsync('UPDATE playlist_entries SET position = ? WHERE id = ?', [
            i + 1,
            reordered[i]!.id,
          ]);
        }
      } else {
        await this.db.runAsync('UPDATE playlist_entries SET position = ? WHERE id = ?', [
          newPosition,
          entryId,
        ]);
      }
      await this.touch(playlistId);
    });
    this.changes.emit({ scope: 'playlists', playlistId });
  }

  subscribe(listener: (change: LibraryChange) => void): Unsubscribe {
    return this.changes.subscribe(listener);
  }

  private async touch(playlistId: string): Promise<void> {
    await this.db.runAsync('UPDATE playlists SET updated_at = ? WHERE id = ?', [
      Date.now(),
      playlistId,
    ]);
  }
}

function normalizePlaylistName(value: string): string {
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Playlist name cannot be empty.');
  if (name.length > 80) throw new Error('Playlist name must be 80 characters or fewer.');
  return name;
}

function rowToPlaylist(row: PlaylistRow): Playlist {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    entryCount: row.entry_count,
    artworkUri: row.artwork_uri,
  };
}

function rowToEntry(row: EntryRow): PlaylistEntry {
  return {
    id: row.id,
    playlistId: row.playlist_id,
    trackId: row.track_id,
    position: row.position,
  };
}
