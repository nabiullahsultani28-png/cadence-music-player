import test from 'node:test';
import assert from 'node:assert/strict';
import { CatalogDownloadManager } from './download-manager.ts';
import type { LibraryRepository } from '../../core/contracts';
import type { CatalogTrack } from '../../core/types';
import type { AudiusCatalog } from './audius';

const track: CatalogTrack = { provider: 'audius', providerId: 'Ab123', title: 'Song', artist: 'Artist',
  genre: 'Jazz', durationMs: 120000, artworkUri: null, downloadable: true, downloadExtension: 'mp3', permalink: 'https://audius.co' };
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((resolve) => setImmediate(resolve)); };

test('a progressing download can finish after five minutes', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  let progress: (bytes: number, total: number) => void = () => {};
  let finish: (uri: string) => void = () => {};
  let signal: AbortSignal | undefined;
  const catalog = { getTrack: async () => track } as unknown as AudiusCatalog;
  const library = { cacheCatalogTrack: async () => '', setOfflineUri: async () => {} } as unknown as LibraryRepository;
  const manager = new CatalogDownloadManager(catalog, library, (_track, currentSignal, notify) => {
    signal = currentSignal; progress = notify;
    return new Promise(resolve => { finish = resolve; });
  }, async () => {});
  try {
    manager.add(track); await settle();
    for (let i = 1; i <= 8; i++) { context.mock.timers.tick(60_000); progress(i * 100, 800); }
    assert.equal(signal?.aborted, false);
    finish('file://large-original'); await settle();
    assert.equal(manager.getSnapshot()[0].phase, 'saved');
  } finally { manager.dispose(); }
});

test('a stalled download fails with a retryable timeout even if progress repeats', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  let progress: (bytes: number, total: number) => void = () => {};
  const catalog = { getTrack: async () => track } as unknown as AudiusCatalog;
  const library = { cacheCatalogTrack: async () => '' } as unknown as LibraryRepository;
  const manager = new CatalogDownloadManager(catalog, library, (_track, signal, notify) => {
    progress = notify;
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  }, async () => {});
  try {
    manager.add(track); await settle(); progress(100, 1000);
    context.mock.timers.tick(60_000); progress(100, 1000);
    context.mock.timers.tick(30_000); await settle();
    assert.equal(manager.getSnapshot()[0].phase, 'failed');
    assert.match(manager.getSnapshot()[0].error ?? '', /timed out/);
  } finally { manager.dispose(); }
});

test('retry immediately after cancellation survives the old transfer finishing', async () => {
  let finish: (uri: string) => void = () => {};
  let transfers = 0; const attached: string[] = [], removed: string[] = [];
  const catalog = { getTrack: async () => track } as unknown as AudiusCatalog;
  const library = { cacheCatalogTrack: async () => 'audius:Ab123', setOfflineUri: async (_id: string, uri: string) => { attached.push(uri); } } as unknown as LibraryRepository;
  const manager = new CatalogDownloadManager(catalog, library, async () => {
    if (++transfers === 1) return new Promise(resolve => { finish = resolve; });
    return 'file://retry';
  }, async uri => { removed.push(uri); });
  manager.add(track); await settle(); manager.cancel('audius:Ab123'); manager.add(track);
  finish('file://cancelled'); await settle();
  assert.equal(transfers, 2); assert.deepEqual(attached, ['file://retry']);
  assert.deepEqual(removed, ['file://cancelled']); assert.equal(manager.getSnapshot()[0].phase, 'saved');
  manager.dispose();
});

test('download rechecks permission before transfer and never saves a gated result', async () => {
  let transfers = 0;
  const catalog = { getTrack: async () => ({ ...track, downloadable: false }) } as unknown as AudiusCatalog;
  const manager = new CatalogDownloadManager(catalog, {} as LibraryRepository,
    async () => { transfers++; return 'file://copy'; }, async () => {});
  manager.add(track); await settle();
  assert.equal(transfers, 0); assert.equal(manager.getSnapshot()[0].phase, 'failed'); manager.dispose();
});

test('download status becomes saved only after persistent library attachment', async () => {
  const events: string[] = [];
  const catalog = { getTrack: async () => track } as unknown as AudiusCatalog;
  const library = { cacheCatalogTrack: async () => { events.push('catalog'); return 'audius:Ab123'; },
    setOfflineUri: async () => { events.push('attached'); } } as unknown as LibraryRepository;
  const manager = new CatalogDownloadManager(catalog, library,
    async (_track, _signal, progress) => { events.push('bytes'); progress(100, 100); return 'cadence-file:copy'; }, async () => {});
  manager.add(track); manager.add(track); await settle();
  assert.deepEqual(events, ['catalog', 'bytes', 'attached']);
  assert.equal(manager.getSnapshot()[0].phase, 'saved'); manager.dispose();
});

test('database failure cleans up the downloaded file and leaves a retryable job', async () => {
  const removed: string[] = [];
  const catalog = { getTrack: async () => track } as unknown as AudiusCatalog;
  const library = { cacheCatalogTrack: async () => 'audius:Ab123', setOfflineUri: async () => { throw new Error('storage full'); } } as unknown as LibraryRepository;
  const manager = new CatalogDownloadManager(catalog, library, async () => 'cadence-file:copy', async (uri) => { removed.push(uri); });
  manager.add(track); await settle();
  assert.deepEqual(removed, ['cadence-file:copy']); assert.equal(manager.getSnapshot()[0].phase, 'failed'); manager.dispose();
});

test('cancellation prevents attachment even when a transfer finishes at the same time', async () => {
  let finish: (uri: string) => void = () => {};
  let attached = false; const removed: string[] = [];
  const catalog = { getTrack: async () => track } as unknown as AudiusCatalog;
  const library = { cacheCatalogTrack: async () => 'audius:Ab123', setOfflineUri: async () => { attached = true; } } as unknown as LibraryRepository;
  const manager = new CatalogDownloadManager(catalog, library, () => new Promise((resolve) => { finish = resolve; }), async (uri) => { removed.push(uri); });
  manager.add(track); await settle(); manager.cancel('audius:Ab123'); finish('cadence-file:copy'); await settle();
  assert.equal(attached, false); assert.deepEqual(removed, ['cadence-file:copy']);
  assert.equal(manager.getSnapshot()[0].phase, 'cancelled'); manager.dispose();
});
