import type { SQLiteDatabase } from 'expo-sqlite';

import type { WaveformRepository } from '@/core/contracts';
import type { WaveformEnvelope } from '@/core/types';

import type { LibraryChangeEmitter } from './events';

interface WaveformRow {
  track_id: string;
  version: number;
  duration_ms: number;
  peaks: string;
  rms: string | null;
}

export class SqliteWaveformRepository implements WaveformRepository {
  constructor(
    private readonly db: SQLiteDatabase,
    private readonly changes: LibraryChangeEmitter,
  ) {}

  async get(trackId: string): Promise<WaveformEnvelope | null> {
    const row = await this.db.getFirstAsync<WaveformRow>(
      'SELECT track_id, version, duration_ms, peaks, rms FROM waveforms WHERE track_id = ?',
      [trackId],
    );
    if (!row) {
      return null;
    }
    const peaks = parseNumberArray(row.peaks);
    if (!peaks) {
      // Corrupt payload — treat as missing; callers render the fallback bar.
      return null;
    }
    return {
      trackId: row.track_id,
      version: row.version,
      durationMs: row.duration_ms,
      peaks,
      rms: row.rms === null ? null : parseNumberArray(row.rms),
    };
  }

  async save(envelope: WaveformEnvelope): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO waveforms (track_id, version, duration_ms, peaks, rms)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(track_id) DO UPDATE SET
         version = excluded.version,
         duration_ms = excluded.duration_ms,
         peaks = excluded.peaks,
         rms = excluded.rms`,
      [
        envelope.trackId,
        envelope.version,
        envelope.durationMs,
        JSON.stringify(envelope.peaks),
        envelope.rms === null ? null : JSON.stringify(envelope.rms),
      ],
    );
    const result = await this.db.runAsync(
      'UPDATE tracks SET has_waveform = 1 WHERE id = ? AND has_waveform = 0',
      [envelope.trackId],
    );
    if (result.changes > 0) {
      this.changes.emit({ scope: 'tracks', trackIds: [envelope.trackId] });
    }
  }

  async remove(trackId: string): Promise<void> {
    await this.db.runAsync('DELETE FROM waveforms WHERE track_id = ?', [trackId]);
    const result = await this.db.runAsync(
      'UPDATE tracks SET has_waveform = 0 WHERE id = ? AND has_waveform = 1',
      [trackId],
    );
    if (result.changes > 0) {
      this.changes.emit({ scope: 'tracks', trackIds: [trackId] });
    }
  }
}

function parseNumberArray(json: string): number[] | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (Array.isArray(parsed) && parsed.every((value) => typeof value === 'number')) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}
