import type { AssetMetadata } from 'expo-media-library';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import type {
  AudioMetadataExtractor,
  Ingestor,
  Unsubscribe,
  WaveformRepository,
} from '@/core/contracts';
import type { AudioFormat, IngestEvent, IngestRequest } from '@/core/types';

import { newId } from '../db';
import type { LibraryChangeEmitter } from '../events';
import { insertOrUpdateTrack, type NewTrack, type TrackUpsertResult } from '../track-upsert';
import type { ArtworkStore } from './artwork-store';
import { identityForFileMetadata, type ManagedContentIdentity } from './content-identity';
import { safeFilename, type FileGateway } from './file-gateway';
import type { WaveformSource } from './waveform-generator';

export interface DefaultIngestorDependencies {
  db: SQLiteDatabase;
  changes: LibraryChangeEmitter;
  waveforms: WaveformRepository;
  extractor: AudioMetadataExtractor;
  artwork: ArtworkStore;
  waveformGenerator: WaveformSource;
  files: FileGateway;
}

interface ActiveBatch {
  id: string;
  cancelRequested: boolean;
}

// Hash normal song-sized imports for collision-safe identity without forcing a
// synchronous full read of unusually large recordings on the JS call path.
const MAX_IDENTITY_HASH_BYTES = 128 * 1024 * 1024;

interface BatchResult {
  persisted: number;
  failed: number;
}

type ItemStage = 'copying' | 'extracting' | 'persisting';

/**
 * One audio file referenced where it already lives, rather than copied into the
 * app's own storage. Android MediaStore assets and desktop library folders both
 * take this shape so a single scan implementation serves both.
 */
interface ReferencedAsset {
  contentUri: string;
  referenceId: string;
  filename: string | null;
  /** null asks the gateway for the size; providers that already know it pass it. */
  sizeBytes: number | null;
  modifiedAt: number;
  durationMs: number | null;
}

interface ReferencedScan {
  assets: ReferencedAsset[];
  /**
   * Whether this scan is authoritative for a stored reference id. Rows outside
   * the covered set survive reconciliation, so a library folder that could not
   * be read this time never causes its tracks to be dropped.
   */
  covers(referenceId: string): boolean;
  /** MediaStore scans deliberately skip waveform decoding; desktop folders do not. */
  generateWaveforms: boolean;
}

/** Default managed-file, MediaStore, and desktop-folder ingestion implementation. */
export class DefaultIngestor implements Ingestor {
  private readonly listeners = new Set<(event: IngestEvent) => void>();
  private activeBatch: ActiveBatch | null = null;
  private waveformTail: Promise<void> = Promise.resolve();

  constructor(private readonly dependencies: DefaultIngestorDependencies) {}

  async start(request: IngestRequest): Promise<{ batchId: string }> {
    if (this.activeBatch) {
      throw new Error(`Ingest batch ${this.activeBatch.id} is already running.`);
    }

    const batch: ActiveBatch = { id: newId(), cancelRequested: false };
    this.activeBatch = batch;
    void Promise.resolve().then(() => this.runBatch(batch, request));
    return { batchId: batch.id };
  }

  async cancel(batchId: string): Promise<void> {
    if (this.activeBatch?.id === batchId) {
      this.activeBatch.cancelRequested = true;
    }
  }

  subscribe(listener: (event: IngestEvent) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async runBatch(batch: ActiveBatch, request: IngestRequest): Promise<void> {
    let result: BatchResult = { persisted: 0, failed: 0 };
    try {
      if (request.kind === 'pickedFiles') {
        result = await this.ingestPickedFiles(batch, request.uris);
      } else if (request.kind === 'folderScan') {
        result = await this.ingestReferenced(batch, () =>
          this.scanFolders(request.roots),
        );
      } else {
        result = await this.ingestReferenced(batch, () => this.scanMediaStore());
      }
    } catch (error) {
      result.failed += 1;
      this.emit({
        type: 'failed',
        batchId: batch.id,
        index: 0,
        uri: failedBatchUri(request),
        reason: reasonFor(error, 'persisting'),
        message: errorMessage(error),
      });
    }

    if (this.activeBatch === batch) {
      this.activeBatch = null;
    }
    if (request.kind === 'pickedFiles') {
      for (const uri of request.uris) this.dependencies.files.release?.(uri);
    }

    if (batch.cancelRequested) {
      this.emit({ type: 'cancelled', batchId: batch.id });
    } else {
      this.emit({
        type: 'completed',
        batchId: batch.id,
        persisted: result.persisted,
        failed: result.failed,
      });
    }

    // insertOrUpdateTrack intentionally does not emit. Invalidate once per batch.
    try {
      this.dependencies.changes.emit({ scope: 'all' });
    } catch {
      // A library observer must not turn a completed batch into an unhandled rejection.
    }
  }

  private async ingestPickedFiles(batch: ActiveBatch, uris: string[]): Promise<BatchResult> {
    const { files } = this.dependencies;
    const result: BatchResult = { persisted: 0, failed: 0 };
    this.emit({ type: 'queued', batchId: batch.id, total: uris.length });

    for (let index = 0; index < uris.length; index += 1) {
      if (batch.cancelRequested) {
        break;
      }

      const uri = uris[index]!;
      let stage: ItemStage = 'copying';
      let copiedUri: string | null = null;
      let persisted = false;

      try {
        this.emit({ type: 'copying', batchId: batch.id, index, uri });

        // Re-importing a known file must reuse its managed copy BEFORE copying,
        // otherwise the collision-suffixed destination defeats file identity.
        // Prefer a content hash; retain the old name+size key as a migration
        // lookup so existing libraries upgrade without duplicating tracks.
        const identity = await this.managedContentIdentity(uri, index);
        const contentKey = identity.contentKey;
        const existing = contentKey
          ? (
              await this.dependencies.db.getFirstAsync<{
                file_uri: string | null;
                content_key: string | null;
              }>(
                `SELECT file_uri, content_key FROM tracks
                 WHERE source_kind = 'managed'
                   AND (content_key = ? OR (? IS NOT NULL AND content_key = ?))
                 ORDER BY CASE WHEN content_key = ? THEN 0 ELSE 1 END
                 LIMIT 1`,
                [contentKey, identity.legacyKey, identity.legacyKey, contentKey],
              )
            ) ?? null
          : null;
        let existingUri = existing?.file_uri ?? null;
        // A legacy name+size match is only a candidate. Verify its bytes when
        // a hash is available so equal-sized, same-named files cannot collapse.
        if (
          existingUri &&
          identity.legacyKey &&
          existing?.content_key === identity.legacyKey &&
          (!identity.hash || !(await this.fileHasHash(existingUri, identity.hash)))
        ) {
          existingUri = null;
        }
        // The user can delete managed copies through Files/Finder — a re-import
        // of the original must repair the copy, not fail at extraction.
        if (existingUri && !(await files.exists(existingUri))) {
          existingUri = null;
        }

        if (!existingUri) {
          copiedUri = await files.copyIntoLibrary(uri, `track-${index + 1}`);
        }
        const audioUri = existingUri ?? copiedUri!;

        stage = 'extracting';
        this.emit({ type: 'extracting', batchId: batch.id, index, uri });
        const metadata = await this.dependencies.extractor.extract(audioUri);
        const artworkUri = await this.saveArtworkBestEffort(metadata.artwork);

        stage = 'persisting';
        const upsert = await this.persistTrack({
          source: { kind: 'managed', fileUri: audioUri, contentKey },
          title: metadata.title,
          artist: metadata.artist,
          album: metadata.album,
          albumArtist: metadata.albumArtist,
          trackNumber: metadata.trackNumber,
          discNumber: metadata.discNumber,
          year: metadata.year,
          durationMs: metadata.durationMs,
          format: metadata.format,
          artworkUri,
        });
        persisted = true;
        result.persisted += 1;
        this.emit({
          type: 'persisted',
          batchId: batch.id,
          index,
          trackId: upsert.trackId,
        });

        this.emit({
          type: 'waveform',
          batchId: batch.id,
          index,
          trackId: upsert.trackId,
        });
        this.scheduleWaveform(
          upsert.trackId,
          audioUri,
          metadata.durationMs ?? undefined,
        );
      } catch (error) {
        result.failed += 1;
        if (!persisted && copiedUri) {
          try {
            await files.delete(copiedUri);
          } catch {
            // Orphan cleanup must not mask the original per-file failure.
          }
        }
        this.emit({
          type: 'failed',
          batchId: batch.id,
          index,
          uri,
          reason: reasonFor(error, stage),
          message: errorMessage(error),
        });
      }
    }
    return result;
  }

  /**
   * Shared scan-in-place ingestion. The provider decides WHAT is referenced
   * (Android MediaStore or desktop library folders); everything after that —
   * deletion reconciliation, change diffing, progress accounting, per-item
   * failure isolation — is identical for both.
   */
  private async ingestReferenced(
    batch: ActiveBatch,
    scan: () => Promise<ReferencedScan | null>,
  ): Promise<BatchResult> {
    const result: BatchResult = { persisted: 0, failed: 0 };
    const scanned = await scan();
    if (!scanned) {
      this.emit({ type: 'queued', batchId: batch.id, total: 0 });
      return result;
    }

    const existingRows = await this.dependencies.db.getAllAsync<{
      media_store_id: string;
      modified_at: number | null;
    }>(
      `SELECT media_store_id, modified_at
       FROM tracks
       WHERE source_kind = 'mediaStore' AND media_store_id IS NOT NULL`,
    );
    const existingModifiedAt = new Map(
      existingRows.map((row) => [row.media_store_id, row.modified_at ?? 0]),
    );

    // Reconcile deletions: rows whose source no longer exists would otherwise
    // linger forever and produce unplayable queue entries. Row-only removal —
    // never touches the user's files.
    const liveIds = new Set(scanned.assets.map((asset) => asset.referenceId));
    const deletedIds = [...existingModifiedAt.keys()].filter(
      (id) => !liveIds.has(id) && scanned.covers(id),
    );
    if (deletedIds.length > 0) {
      await this.dependencies.db.withTransactionAsync(async () => {
        for (const chunk of chunked(deletedIds, DELETE_CHUNK_SIZE)) {
          const placeholders = chunk.map(() => '?').join(',');
          await this.dependencies.db.runAsync(
            `DELETE FROM tracks WHERE source_kind = 'mediaStore' AND media_store_id IN (${placeholders})`,
            chunk,
          );
        }
        await this.dependencies.db.runAsync(
          'DELETE FROM albums WHERE id NOT IN (SELECT DISTINCT album_id FROM tracks WHERE album_id IS NOT NULL)',
        );
        await this.dependencies.db.runAsync(
          'DELETE FROM artists WHERE id NOT IN (SELECT DISTINCT artist_id FROM tracks WHERE artist_id IS NOT NULL)',
        );
      });
    }

    // Diff BEFORE announcing the total so progress counts only rows that will
    // actually emit item events — unchanged tracks would otherwise leave the
    // progress stuck at 0/N until completion.
    const changed = scanned.assets.filter(
      (asset) => existingModifiedAt.get(asset.referenceId) !== asset.modifiedAt,
    );
    this.emit({ type: 'queued', batchId: batch.id, total: changed.length });

    for (let index = 0; index < changed.length; index += 1) {
      if (batch.cancelRequested) {
        break;
      }

      const asset = changed[index]!;
      const contentUri = asset.contentUri;

      let stage: ItemStage = 'extracting';
      try {
        this.emit({ type: 'extracting', batchId: batch.id, index, uri: contentUri });
        const metadata = await this.dependencies.extractor.extract(contentUri);
        const artworkUri = await this.saveArtworkBestEffort(metadata.artwork);
        const filenameTitle = titleFromFilename(asset.filename);
        const contentUriTitle = titleFromFilename(contentUri.split('/').pop() ?? null);

        stage = 'persisting';
        const upsert = await this.persistTrack({
          source: {
            kind: 'mediaStore',
            contentUri,
            mediaStoreId: asset.referenceId,
            sizeBytes: asset.sizeBytes ?? (await this.sizeOf(contentUri)),
            modifiedAt: asset.modifiedAt,
          },
          // A metadata reader that fell back to the URI segment produces a bare
          // id as the "title"; the real filename is the better answer.
          title: metadata.title === contentUriTitle
            ? filenameTitle
            : (metadata.title ?? filenameTitle),
          artist: metadata.artist,
          album: metadata.album,
          albumArtist: metadata.albumArtist,
          trackNumber: metadata.trackNumber,
          discNumber: metadata.discNumber,
          year: metadata.year,
          durationMs: asset.durationMs ?? metadata.durationMs,
          format: metadata.format === 'unknown'
            ? audioFormatFromFilename(asset.filename)
            : metadata.format,
          artworkUri,
        });
        result.persisted += 1;
        this.emit({ type: 'persisted', batchId: batch.id, index, trackId: upsert.trackId });

        if (scanned.generateWaveforms) {
          this.emit({ type: 'waveform', batchId: batch.id, index, trackId: upsert.trackId });
          this.scheduleWaveform(
            upsert.trackId,
            contentUri,
            (asset.durationMs ?? metadata.durationMs) ?? undefined,
          );
        }
      } catch (error) {
        result.failed += 1;
        this.emit({
          type: 'failed',
          batchId: batch.id,
          index,
          uri: contentUri,
          reason: reasonFor(error, stage),
          message: errorMessage(error),
        });
      }
    }
    return result;
  }

  /** Android MediaStore provider. Returns null when audio access is denied. */
  private async scanMediaStore(): Promise<ReferencedScan | null> {
    if (Platform.OS !== 'android') {
      return null;
    }

    // expo-media-library's SDK 57 runtime module cannot be evaluated by
    // Expo Router's Node static renderer. Load it only inside the Android-only
    // path so web exports can render without importing native MediaLibrary.
    const {
      AssetField,
      MediaType,
      Query,
      getPermissionsAsync,
      requestPermissionsAsync,
    } = await import('expo-media-library');

    let permission = await getPermissionsAsync(false, ['audio']);
    if (!permission.granted) {
      permission = await requestPermissionsAsync(false, ['audio']);
    }
    if (!permission.granted) {
      return null;
    }

    const assets = await new Query()
      .eq(AssetField.MEDIA_TYPE, MediaType.AUDIO)
      .exeForMetadata();

    return {
      assets: assets.map((asset) => ({
        contentUri: asset.id,
        referenceId: mediaStoreIdFromUri(asset.id),
        filename: asset.filename,
        // Resolved per changed item, as before — describing every asset up
        // front would touch files the diff is about to skip.
        sizeBytes: null,
        modifiedAt: validTimestamp(asset.modificationTime),
        durationMs: validDuration(asset),
      })),
      covers: () => true,
      generateWaveforms: false,
    };
  }

  /** Desktop library-folder provider. */
  private async scanFolders(roots: string[]): Promise<ReferencedScan | null> {
    const scan = await this.dependencies.files.scanAudioFolders(roots);
    return {
      assets: scan.files.map((file) => ({
        contentUri: file.uri,
        referenceId: file.referenceId,
        filename: file.filename,
        sizeBytes: file.sizeBytes,
        modifiedAt: file.modifiedAt,
        durationMs: null,
      })),
      covers: (referenceId) => scan.covers(referenceId),
      generateWaveforms: true,
    };
  }

  /**
   * Content identity for picker imports. A file hash survives picker cache names
   * and prevents equal-name/equal-size collisions. Runtimes that cannot hash a
   * URI fall back to the legacy name+size key.
   */
  private async managedContentIdentity(
    uri: string,
    index: number,
  ): Promise<ManagedContentIdentity> {
    try {
      const description = await this.dependencies.files.describe(uri);
      if (!description) {
        return { contentKey: null, legacyKey: null, hash: null };
      }
      const name = safeFilename(description.name, `track-${index + 1}`);
      const size = description.size;
      const hash =
        size > 0 && size <= MAX_IDENTITY_HASH_BYTES
          ? await this.dependencies.files.md5(uri)
          : null;
      return identityForFileMetadata(name, size, hash);
    } catch {
      return { contentKey: null, legacyKey: null, hash: null };
    }
  }

  private async fileHasHash(uri: string, expectedHash: string): Promise<boolean> {
    try {
      const actual = await this.dependencies.files.md5(uri);
      return Boolean(actual && actual.toLowerCase() === expectedHash);
    } catch {
      return false;
    }
  }

  private async sizeOf(uri: string): Promise<number> {
    try {
      const description = await this.dependencies.files.describe(uri);
      return description ? description.size : 0;
    } catch {
      return 0;
    }
  }

  private async persistTrack(input: NewTrack): Promise<TrackUpsertResult> {
    let result: TrackUpsertResult | null = null;
    await this.dependencies.db.withTransactionAsync(async () => {
      result = await insertOrUpdateTrack(this.dependencies.db, input);
    });
    if (!result) {
      throw new Error('Track transaction completed without an upsert result.');
    }
    return result;
  }

  private async saveArtworkBestEffort(
    artwork: Parameters<ArtworkStore['save']>[0],
  ): Promise<string | null> {
    try {
      return await this.dependencies.artwork.save(artwork);
    } catch {
      return null;
    }
  }

  private async generateWaveformBestEffort(
    trackId: string,
    uri: string,
    durationMsHint?: number,
  ): Promise<void> {
    try {
      const envelope = await this.dependencies.waveformGenerator.generate(
        trackId,
        uri,
        durationMsHint,
      );
      if (envelope) {
        await this.dependencies.waveforms.save(envelope);
      }
    } catch {
      // Waveform decoding/persistence is deliberately outside import success.
    }
  }

  private scheduleWaveform(trackId: string, uri: string, durationMsHint?: number): void {
    // Keep full-file decoding off the import critical path while preserving a
    // single decoder at a time so large batches cannot spike memory in parallel.
    this.waveformTail = this.waveformTail
      .catch(() => undefined)
      .then(() => this.generateWaveformBestEffort(trackId, uri, durationMsHint));
  }

  private emit(event: IngestEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch {
        // A progress observer cannot be allowed to abort the ingest batch.
      }
    }
  }
}

// SQLite's default parameter limit is 999; a desktop library can easily lose
// more rows than that in one rescan, so deletions are batched.
const DELETE_CHUNK_SIZE = 500;

function chunked<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

function failedBatchUri(request: IngestRequest): string {
  if (request.kind === 'pickedFiles') {
    return request.uris[0] ?? '';
  }
  return request.kind === 'folderScan'
    ? (request.roots[0] ?? 'folder://scan')
    : 'mediaStore://scan';
}

function mediaStoreIdFromUri(contentUri: string): string {
  return contentUri.split('/').filter(Boolean).pop() ?? contentUri;
}

function validTimestamp(value: number | null): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : 0;
}

function validDuration(asset: AssetMetadata): number | null {
  // expo-media-library reports duration in SECONDS; our schema stores ms.
  return typeof asset.duration === 'number' && Number.isFinite(asset.duration) && asset.duration >= 0
    ? Math.round(asset.duration * 1000)
    : null;
}

function titleFromFilename(filename: string | null): string {
  if (!filename) {
    return 'Unknown Title';
  }
  let decoded = filename;
  try {
    decoded = decodeURIComponent(filename);
  } catch {
    // Keep the raw filename.
  }
  return decoded.replace(/\.[^.]+$/, '').trim() || 'Unknown Title';
}

function audioFormatFromFilename(filename: string | null): AudioFormat {
  const extension = filename?.match(/\.([^.]+)$/)?.[1]?.toLowerCase();
  switch (extension) {
    case 'mp3':
    case 'flac':
    case 'wav':
    case 'ogg':
    case 'opus':
      return extension;
    case 'm4a':
    case 'mp4':
      return 'm4a';
    default:
      return 'unknown';
  }
}

function reasonFor(error: unknown, stage: ItemStage): IngestEvent & { type: 'failed' } extends {
  reason: infer TReason;
}
  ? TReason
  : never {
  if (stage === 'copying') {
    return 'copy-failed';
  }
  const message = errorMessage(error).toLowerCase();
  if (/unsupported|not supported|file type|extension/.test(message)) {
    return 'unsupported-format';
  }
  if (
    error instanceof Error &&
    (error.name === 'UnreadableAudioInputError' || /corrupt|invalid|decode|enoent/.test(message))
  ) {
    return 'corrupt';
  }
  return 'unknown';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
