import test from 'node:test';
import assert from 'node:assert/strict';
import { AudiusCatalog, catalogAudioUrl, normalizeAudiusTrack } from './audius.ts';

const publicTrack = { id: 'Ab123', title: 'A song', duration: 120, is_streamable: true,
  is_downloadable: true, user: { name: 'Artist' }, access: { stream: true, download: true } };

test('public catalog preserves separate stream and download permissions', () => {
  assert.equal(normalizeAudiusTrack(publicTrack)?.downloadable, true);
  assert.equal(normalizeAudiusTrack({ ...publicTrack, is_downloadable: false })?.downloadable, false);
  assert.equal(normalizeAudiusTrack({ ...publicTrack, is_download_gated: true })?.downloadable, false);
  assert.equal(normalizeAudiusTrack({ ...publicTrack, access: { stream: true, download: false } })?.downloadable, false);
  assert.equal(normalizeAudiusTrack({ ...publicTrack, download_conditions: { follow: true } })?.downloadable, false);
});

test('private, unavailable, gated and restricted tracks cannot enter public playback', () => {
  for (const restriction of [{ is_stream_gated: true }, { is_streamable: false }, { is_available: false },
    { is_delete: true }, { is_unlisted: true }, { access: { stream: false } },
    { allowed_api_keys: ['restricted'] }, { stream_conditions: { purchase: true } }]) {
    assert.equal(normalizeAudiusTrack({ ...publicTrack, ...restriction }), null);
  }
  assert.equal(normalizeAudiusTrack({ ...publicTrack, id: '../secrets' }), null);
  assert.throws(() => catalogAudioUrl('../secrets'));
});

test('original files keep their actual extension and unsupported formats are stream only', () => {
  assert.equal(normalizeAudiusTrack({ ...publicTrack, is_original_available: true, orig_filename: 'Master.WAV' })?.downloadExtension, 'wav');
  assert.equal(normalizeAudiusTrack({ ...publicTrack, is_original_available: true, orig_filename: 'Master.exe' })?.downloadable, false);
  assert.equal(normalizeAudiusTrack({ ...publicTrack, artwork: { '480x480': 'javascript:bad' } })?.artworkUri, null);
});

test('search uses encoded input, filters restricted results, caches and paginates', async () => {
  const calls: string[] = [];
  const request: typeof fetch = async (input) => {
    calls.push(String(input));
    return new Response(JSON.stringify({ data: [publicTrack, { ...publicTrack, id: 'Hidden', is_unlisted: true }] }));
  };
  const catalog = new AudiusCatalog(request);
  const page = await catalog.browse('a & b', 'Jazz', 0);
  assert.equal(page.tracks.length, 1);
  assert.equal(new URL(calls[0]).searchParams.get('query'), 'a & b');
  assert.equal(new URL(calls[0]).searchParams.get('genre'), 'Jazz');
  await catalog.browse('a & b', 'Jazz', 0);
  assert.equal(calls.length, 1);
  await catalog.browse('a & b', 'Jazz', 24);
  assert.equal(new URL(calls[1]).searchParams.get('offset'), '24');
});

test('provider failures are surfaced with actionable messages', async () => {
  const catalog = new AudiusCatalog(async () => new Response('', { status: 429 }));
  await assert.rejects(catalog.browse('', 'All music'), /busy/);
});

test('malformed provider rows are skipped and missing track responses are explained', async () => {
  const catalog = new AudiusCatalog(async () => new Response(JSON.stringify({ data: [null, 3, publicTrack] })));
  assert.equal((await catalog.browse('', 'All music')).tracks.length, 1);
  const missing = new AudiusCatalog(async () => new Response(JSON.stringify({ data: null })));
  await assert.rejects(missing.getTrack('Ab123'), /no longer available/);
});
