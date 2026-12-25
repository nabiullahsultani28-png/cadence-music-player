import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudioStatus } from 'expo-audio';
import type { QueueSnapshot } from '../core/types';
import type { AudioEngine } from './audio-engine';
import { PlaybackController } from './playback-controller.ts';
import { transportAvailability } from './queue.ts';

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function queue(index = 0, repeat: QueueSnapshot['repeat'] = 'off'): QueueSnapshot {
  return { entries: ['a', 'b', 'c'].map((trackId, i) => ({ trackId, queueEntryId: `entry-${i}` })), currentIndex: index,
    shuffle: false, repeat, unshuffledEntryIds: null };
}
function harness() {
  let listener: (status: AudioStatus) => void = () => {};
  const calls: string[] = [];
  let holdSeek: (() => Promise<void>) | null = null;
  let holdReady: (() => Promise<void>) | null = null;
  let position = 0;
  const player: AudioEngine['player'] = {
    duration: 120, playing: false, volume: 1, muted: false, loop: false, shouldCorrectPitch: true,
    play() { this.playing = true; status(); }, pause() { this.playing = false; status(); },
    replace(source) { position = 0; calls.push(`replace:${source}`); },
    async seekTo(seconds) { calls.push(`seek:${seconds}`); await holdSeek?.(); position = seconds; status(); },
    setPlaybackRate(rate) { calls.push(`rate:${rate}`); },
    addListener(_event, callback) { listener = callback; return { remove() { listener = () => {}; } }; },
    setActiveForLockScreen() {}, updateLockScreenMetadata() {}, clearLockScreenControls() {}, remove() {},
  };
  function status(patch: Partial<AudioStatus> = {}) {
    listener({ isLoaded: true, playing: player.playing, isBuffering: false, duration: player.duration,
      currentTime: position, mute: player.muted, playbackRate: 1, didJustFinish: false, ...patch } as AudioStatus);
  }
  let revision = 1;
  const controller = new PlaybackController(id => ({ id, title: id, source: `${id}-${revision}` }), {
    player, configure: async () => {}, ready: async () => { await holdReady?.(); status(); },
  });
  return { controller, player, calls, status, sourceChanged: () => revision++,
    holdSeek: (fn: (() => Promise<void>) | null) => { holdSeek = fn; }, holdReady: (fn: (() => Promise<void>) | null) => { holdReady = fn; } };
}

test('seek clamps to bounds, coalesces rapid requests and preserves pause', async () => {
  const h = harness(); await h.controller.loadQueue(queue());
  await Promise.all([h.controller.seekTo(1000), h.controller.seekTo(2000), h.controller.seekTo(3000)]);
  assert.deepEqual(h.calls.filter(call => call.startsWith('seek:')), ['seek:3']);
  assert.equal(h.controller.getSnapshot().state, 'paused');
  await h.controller.seekTo(-1000); assert.equal(h.controller.getSnapshot().positionMs, 0);
  await h.controller.seekTo(200000); assert.equal(h.controller.getSnapshot().positionMs, 120000);
  await assert.rejects(h.controller.seekTo(NaN), /finite/);
});
test('relative jumps accumulate while queued and cannot seek unknown duration', async () => {
  const h = harness(); await h.controller.seekBy(10000); assert.equal(h.calls.length, 0);
  await h.controller.loadQueue(queue()); await Promise.all([h.controller.seekBy(10000), h.controller.seekBy(10000)]);
  assert.equal(h.controller.getSnapshot().positionMs, 20000);
  h.status({ duration: 0 }); await h.controller.seekBy(10000);
  assert.equal(h.calls.filter(call => call.startsWith('seek:')).length, 1);
});
test('a pending native seek completes before a new source loads, without publishing stale position', async () => {
  const h = harness(); await h.controller.loadQueue(queue());
  let release!: () => void; h.holdSeek(() => new Promise<void>(resolve => { release = resolve; }));
  const seek = h.controller.seekTo(45000); await tick();
  const next = h.controller.loadQueue(queue(1), { autoplay: true });
  release(); await Promise.all([seek, next]);
  assert.equal(h.controller.getSnapshot().trackId, 'b'); assert.equal(h.controller.getSnapshot().positionMs, 0);
  assert.equal(h.controller.getSnapshot().state, 'playing');
  assert.ok(h.calls.indexOf('seek:45') < h.calls.indexOf('replace:b-1'));
});
test('rapid next taps preserve playback and final Next does not stop the song', async () => {
  const h = harness(); await h.controller.loadQueue(queue(), { autoplay: true });
  await Promise.all([h.controller.next(), h.controller.next(), h.controller.next()]);
  assert.equal(h.controller.getQueue().currentIndex, 2); assert.equal(h.player.playing, true);
  assert.equal(transportAvailability(h.controller.getQueue()).next, false);
});
test('Previous restarts after three seconds, goes back before that, and restarts the first song', async () => {
  const h = harness(); await h.controller.loadQueue(queue(1)); await h.controller.seekTo(4000);
  await h.controller.previous(); assert.equal(h.controller.getQueue().currentIndex, 1); assert.equal(h.controller.getSnapshot().positionMs, 0);
  await h.controller.previous(); assert.equal(h.controller.getQueue().currentIndex, 0);
  await h.controller.previous(); assert.equal(h.controller.getQueue().currentIndex, 0);
});
test('repeat all wraps both directions; manual Next skips repeat one', async () => {
  const h = harness(); await h.controller.loadQueue(queue(2, 'all')); await h.controller.next();
  assert.equal(h.controller.getQueue().currentIndex, 0); await h.controller.previous(); assert.equal(h.controller.getQueue().currentIndex, 2);
  await h.controller.loadQueue(queue(0, 'one')); await h.controller.next(); assert.equal(h.controller.getQueue().currentIndex, 1);
  h.status({ didJustFinish: true }); await tick(); assert.equal(h.controller.getQueue().currentIndex, 1);
});
test('natural completion advances once and stops at the queue end', async () => {
  const h = harness(); await h.controller.loadQueue(queue(), { autoplay: true });
  h.player.playing = false; h.status({ didJustFinish: true }); await tick();
  assert.equal(h.controller.getQueue().currentIndex, 1); assert.equal(h.player.playing, true);
  await h.controller.skipTo(2); h.player.playing = false; h.status({ didJustFinish: true }); await tick();
  assert.equal(h.controller.getSnapshot().state, 'ended');
});
test('queued manual Next and completion event cannot skip two songs', async () => {
  const h = harness(); await h.controller.loadQueue(queue(), { autoplay: true });
  const manual = h.controller.next(); h.status({ didJustFinish: true }); await manual; await tick();
  assert.equal(h.controller.getQueue().currentIndex, 1);
});
test('retry resolves the source again, clears the error and retains preferences', async () => {
  const h = harness(); await h.controller.loadQueue(queue()); h.controller.setVolume(0.3); h.controller.setMuted(true); await h.controller.setRate(1.5);
  h.status({ error: 'network' }); assert.equal(h.controller.getSnapshot().state, 'error'); h.sourceChanged();
  await h.controller.play(); assert.ok(h.calls.includes('replace:a-2')); assert.equal(h.controller.getLastError(), null);
  assert.equal(h.player.volume, 0.3); assert.equal(h.player.muted, true); assert.ok(h.calls.includes('rate:1.5'));
});
test('source resolution is fresh after download changes, without losing shuffled entries', async () => {
  const h = harness(); await h.controller.loadQueue(queue()); await h.controller.setShuffle(true);
  const before = h.controller.getQueue().entries.map(entry => entry.queueEntryId).sort(); h.sourceChanged(); await h.controller.next();
  assert.ok(h.calls.some(call => /replace:.-2/.test(call)));
  assert.deepEqual(h.controller.getQueue().entries.map(entry => entry.queueEntryId).sort(), before);
});
test('duplicate songs retain independent queue positions', async () => {
  const h = harness(); const q = queue(); q.entries[1].trackId = 'a'; await h.controller.loadQueue(q);
  await h.controller.next(); assert.equal(h.controller.getQueue().currentIndex, 1); assert.equal(h.controller.getSnapshot().trackId, 'a');
});
test('enqueue next preserves current playback and restores a sensible order after shuffle', async () => {
  const h = harness(); await h.controller.loadQueue(queue(), { autoplay: true }); await h.controller.seekTo(4000);
  const replaces = h.calls.filter(call => call.startsWith('replace:')).length;
  await h.controller.enqueueNext('next');
  assert.deepEqual(h.controller.getQueue().entries.map(entry => entry.trackId), ['a', 'next', 'b', 'c']);
  assert.equal(h.controller.getSnapshot().trackId, 'a'); assert.equal(h.controller.getSnapshot().positionMs, 4000);
  assert.equal(h.calls.filter(call => call.startsWith('replace:')).length, replaces);
  await h.controller.next(); assert.equal(h.controller.getSnapshot().trackId, 'next');

  await h.controller.setShuffle(true); await h.controller.enqueueNext('shuffled-next');
  assert.equal(h.controller.getQueue().entries[1]?.trackId, 'shuffled-next');
  await h.controller.setShuffle(false);
  assert.ok(h.controller.getQueue().entries.some(entry => entry.trackId === 'shuffled-next'));
});
test('pause while a slow track loads prevents later autoplay', async () => {
  const h = harness(); let release!: () => void; h.holdReady(() => new Promise<void>(resolve => { release = resolve; }));
  const loading = h.controller.loadQueue(queue(), { autoplay: true }); await tick();
  await h.controller.pause(); release(); await loading; assert.equal(h.player.playing, false);
});
test('buffering is distinguishable from initial loading and does not lose playback intent', async () => {
  const h = harness(); await h.controller.loadQueue(queue(), { autoplay: true });
  h.status({ isBuffering: true, playing: false }); assert.equal(h.controller.getSnapshot().buffering, true);
  await h.controller.next(); assert.equal(h.player.playing, true);
});

test('seeking to the end while playing advances; a paused end seek stays paused', async () => {
  const h = harness(); await h.controller.loadQueue(queue(), { autoplay: true });
  await h.controller.seekTo(120000); await tick(); assert.equal(h.controller.getQueue().currentIndex, 1);
  await h.controller.pause(); await h.controller.seekTo(120000); await tick(); assert.equal(h.controller.getQueue().currentIndex, 1);
  h.status({ didJustFinish: true, playing: false }); await tick(); assert.equal(h.controller.getQueue().currentIndex, 1);
  assert.equal(h.controller.getSnapshot().state, 'paused');
});
test('failed reload remains retryable and does not poison subsequent queue commands', async () => {
  const h = harness(); await h.controller.loadQueue(queue()); h.status({ error: 'network' });
  h.holdReady(async () => { throw Error('Unavailable network'); });
  await assert.rejects(h.controller.play(), /Unavailable/); assert.equal(h.controller.getSnapshot().state, 'error');
  h.holdReady(null); await h.controller.next(); assert.equal(h.controller.getSnapshot().trackId, 'b');
});
