import type { CatalogTrack } from '../../core/types';
import type { LibraryRepository } from '../../core/contracts';
import type { AudiusCatalog } from './audius';

export type DownloadPhase = 'queued' | 'checking' | 'downloading' | 'saved' | 'failed' | 'cancelled';
export interface CatalogDownload {
  id: string; track: CatalogTrack; phase: DownloadPhase; bytes: number; total: number | null; error: string | null;
}
export type SaveAudio = (track: CatalogTrack, signal: AbortSignal,
  progress: (bytes: number, total: number | null) => void) => Promise<string>;

/** Owned by application services, so navigation never cancels a transfer. */
export class CatalogDownloadManager {
  private jobs: CatalogDownload[] = [];
  private readonly listeners = new Set<() => void>();
  private active: { id: string; controller: AbortController } | null = null;
  private disposed = false;
  private readonly revisions = new Map<string, number>();
  private readonly catalog: AudiusCatalog;
  private readonly library: LibraryRepository;
  private readonly saveAudio: SaveAudio;
  private readonly deleteFile: (uri: string) => Promise<void>;
  constructor(catalog: AudiusCatalog, library: LibraryRepository, saveAudio: SaveAudio, deleteFile: (uri: string) => Promise<void>) {
    this.catalog = catalog; this.library = library; this.saveAudio = saveAudio; this.deleteFile = deleteFile;
  }

  getSnapshot = (): CatalogDownload[] => this.jobs;
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };

  add(track: CatalogTrack): void {
    if (this.disposed) throw new Error('Downloads are no longer available in this session.');
    if (!track.downloadable) throw new Error('The artist has not enabled a public download for this track.');
    const id = `audius:${track.providerId}`;
    if (this.jobs.some((job) => job.id === id && ['queued', 'checking', 'downloading'].includes(job.phase))) return;
    if (this.jobs.filter((job) => job.phase === 'queued').length >= 20) throw new Error('Your download queue is full. Let a few songs finish first.');
    this.revisions.set(id, (this.revisions.get(id) ?? 0) + 1);
    this.jobs = [{ id, track, phase: 'queued' as const, bytes: 0, total: null, error: null }, ...this.jobs.filter((job) => job.id !== id)].slice(0, 100);
    this.emit(); void this.pump();
  }
  cancel(id: string): void {
    const job = this.jobs.find((entry) => entry.id === id);
    if (!job || !['queued', 'checking', 'downloading'].includes(job.phase)) return;
    if (this.active?.id === id) this.active.controller.abort();
    this.patch(id, { phase: 'cancelled', error: null });
  }
  dispose(): void { this.disposed = true; this.active?.controller.abort(); this.listeners.clear(); }
  private patch(id: string, patch: Partial<CatalogDownload>): void {
    this.jobs = this.jobs.map((job) => job.id === id ? { ...job, ...patch } : job); this.emit();
  }
  private emit(): void { for (const listener of this.listeners) listener(); }
  private async pump(): Promise<void> {
    if (this.active || this.disposed) return;
    const job = [...this.jobs].reverse().find((entry) => entry.phase === 'queued');
    if (!job) return;
    const revision = this.revisions.get(job.id);
    const patch = (changes: Partial<CatalogDownload>) => {
      if (this.revisions.get(job.id) === revision) this.patch(job.id, changes);
    };
    const controller = new AbortController();
    this.active = { id: job.id, controller };
    let savedUri: string | null = null;
    let timedOut = false;
    const expire = () => { timedOut = true; controller.abort(); };
    // Original artist files can be large. Allow progress beyond five minutes,
    // but release a stalled queue instead of waiting for the overall deadline.
    const timeout = setTimeout(expire, 30 * 60_000);
    let stalled = setTimeout(expire, 90_000);
    let receivedBytes = 0;
    try {
      patch({ phase: 'checking' });
      // Recheck current permissions, even if search results came from a cache.
      const track = await this.catalog.getTrack(job.track.providerId, controller.signal);
      if (!track.downloadable) throw new Error('The artist no longer offers this track for public download.');
      if (controller.signal.aborted) throw new Error('Cancelled');
      await this.library.cacheCatalogTrack(track, true);
      if (controller.signal.aborted) throw new Error('Cancelled');
      patch({ phase: 'downloading' });
      savedUri = await this.saveAudio(track, controller.signal, (bytes, total) => {
        if (bytes > receivedBytes && !controller.signal.aborted) {
          receivedBytes = bytes;
          clearTimeout(stalled);
          stalled = setTimeout(expire, 90_000);
        }
        if (!controller.signal.aborted) patch({ bytes, total });
      });
      if (controller.signal.aborted) throw new Error('Cancelled');
      await this.library.setOfflineUri(job.id, savedUri);
      savedUri = null;
      patch({ phase: 'saved' });
    } catch (error) {
      if (savedUri) await this.deleteFile(savedUri).catch(() => undefined);
      patch({ phase: controller.signal.aborted && !timedOut ? 'cancelled' : 'failed',
        error: timedOut ? 'The download timed out. Please retry on a stable connection.' :
          controller.signal.aborted ? null : error instanceof Error ? error.message : 'Download failed. Please retry.' });
    } finally {
      clearTimeout(timeout); clearTimeout(stalled); this.active = null; void this.pump();
    }
  }
}
