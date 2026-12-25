import type { AudioStatus } from 'expo-audio';
import type { PlayerSnapshot, QueueSnapshot, RepeatMode } from '../core/types';
import type { AudioEngine } from './audio-engine';
import type { P1PlayerController, PlaybackTrackResolver, ResolvedPlaybackTrack } from './types';
import { cloneQueue, createEmptyQueue, nextIndex, normalizeQueue, previousIndex, trackIdAt, withShuffle } from './queue.ts';
import { DEFAULT_VOLUME, requireMuted, requireVolume } from './volume.ts';

/** One serialized lane owns native seeks and source replacement. */
export class PlaybackController implements P1PlayerController {
  private readonly engine: AudioEngine;
  private readonly resolveTrack: PlaybackTrackResolver;
  private readonly subscription: { remove(): void };
  private readonly listeners = new Set<(snapshot: PlayerSnapshot) => void>();
  private readonly queueListeners = new Set<(queue: QueueSnapshot) => void>();
  private queue = createEmptyQueue();
  private snapshot: PlayerSnapshot = { trackId: null, state: 'idle', positionMs: 0, durationMs: null,
    rate: 1, volume: DEFAULT_VOLUME, muted: false, updatedAt: Date.now() };
  private current: ResolvedPlaybackTrack | null = null;
  private tail: Promise<void> = Promise.resolve();
  private generation = 0;
  private sourceGeneration = 0;
  private seekRevision = 0;
  private pendingSeek: number | null = null;
  private switching = false;
  private seeking = false;
  private advancing = false;
  private queueEntrySequence = 0;
  private wantsPlayback = false;
  private disposed = false;
  private configured: Promise<void> | null = null;
  private lastError: string | null = null;

  constructor(resolveTrack: PlaybackTrackResolver, engine: AudioEngine) {
    this.resolveTrack = resolveTrack; this.engine = engine;
    this.subscription = engine.player.addListener('playbackStatusUpdate', this.onStatus);
  }
  loadQueue(queue: QueueSnapshot, options: { autoplay?: boolean; startPositionMs?: number } = {}): Promise<void> {
    this.assertUsable();
    const normalized = normalizeQueue(queue);
    const generation = ++this.generation;
    this.seekRevision++; this.pendingSeek = null;
    this.wantsPlayback = options.autoplay ?? false;
    return this.run(async () => {
      this.queue = normalized; this.emitQueue();
      if (!normalized.entries.length) {
        this.engine.player.pause(); this.engine.player.clearLockScreenControls(); this.current = null;
        this.update({ trackId: null, state: 'idle', durationMs: null, positionMs: 0, buffering: false }); return;
      }
      await this.replace(generation, options.startPositionMs ?? 0);
    }, generation);
  }
  play(): Promise<void> {
    this.wantsPlayback = true;
    return this.run(async () => {
      if (this.queue.currentIndex < 0) return;
      if (this.snapshot.state === 'error' || this.lastError) { this.seekRevision++; await this.replace(this.generation, this.snapshot.positionMs); return; }
      if (this.snapshot.state === 'ended') await this.seekNow(0, this.generation);
      this.lockScreen(); this.engine.player.play(); this.update({ state: 'playing' });
    });
  }
  pause(): Promise<void> {
    this.assertUsable(); this.wantsPlayback = false; this.engine.player.pause();
    if (this.snapshot.trackId) this.update({ state: 'paused' }); return Promise.resolve();
  }
  toggle(): Promise<void> { return this.wantsPlayback && this.snapshot.state !== 'error' ? this.pause() : this.play(); }
  next(): Promise<void> { return this.run(async () => { const index = nextIndex(this.queue); if (index !== null) await this.switchTo(index); }); }
  previous(): Promise<void> {
    return this.run(async () => {
      const index = previousIndex(this.queue);
      if (this.snapshot.positionMs > 3000 || index === null) await this.seekNow(0, this.generation);
      else await this.switchTo(index);
    });
  }
  skipTo(index: number): Promise<void> {
    return this.run(async () => {
      if (!Number.isInteger(index) || index < 0 || index >= this.queue.entries.length) throw new RangeError('That queue entry is unavailable.');
      await this.switchTo(index);
    });
  }
  enqueueNext(trackId: string): Promise<void> {
    this.assertUsable();
    if (!trackId.trim()) return Promise.reject(new Error('That song is unavailable.'));
    if (this.queue.currentIndex < 0 || this.queue.entries.length === 0) {
      return Promise.reject(new Error('Start a song before adding another one to Up next.'));
    }
    return this.run(async () => {
      const active = this.queue.entries[this.queue.currentIndex];
      if (!active) return;
      const entry = { trackId, queueEntryId: `queued-${Date.now()}-${++this.queueEntrySequence}` };
      const entries = [...this.queue.entries];
      entries.splice(this.queue.currentIndex + 1, 0, entry);
      const original = this.queue.unshuffledEntryIds;
      const activeOriginalIndex = original?.indexOf(active.queueEntryId) ?? -1;
      const unshuffledEntryIds = original
        ? [...original.slice(0, activeOriginalIndex + 1), entry.queueEntryId, ...original.slice(activeOriginalIndex + 1)]
        : null;
      this.queue = { ...this.queue, entries, unshuffledEntryIds };
      this.emitQueue();
    });
  }
  seekBy(deltaMs: number): Promise<void> {
    if (!Number.isFinite(deltaMs)) return Promise.reject(new RangeError('Seek amount must be finite.'));
    return this.seekTo((this.pendingSeek ?? this.snapshot.positionMs) + deltaMs);
  }
  seekTo(positionMs: number): Promise<void> {
    this.assertUsable();
    if (!Number.isFinite(positionMs)) return Promise.reject(new RangeError('Seek position must be finite.'));
    const duration = this.snapshot.durationMs;
    if (!duration || this.switching || this.snapshot.state === 'error') return Promise.resolve();
    const target = Math.min(duration, Math.max(0, positionMs));
    const generation = this.generation, revision = ++this.seekRevision;
    this.pendingSeek = target;
    return this.run(async () => {
      if (revision !== this.seekRevision) return;
      try { await this.seekNow(target, generation, revision); }
      finally { if (revision === this.seekRevision) this.pendingSeek = null; }
    }, generation);
  }
  private async seekNow(target: number, generation: number, revision?: number): Promise<void> {
    const duration = this.snapshot.durationMs;
    if (!duration || generation !== this.generation) return;
    const position = Math.max(0, Math.min(duration, target)); this.seeking = true;
    try {
      await this.engine.player.seekTo(position / 1000);
      if (generation !== this.generation || (revision !== undefined && revision !== this.seekRevision)) return;
      this.update({ positionMs: position, state: this.wantsPlayback ? 'playing' : 'paused' });
      if (position >= duration && this.wantsPlayback && !this.engine.player.loop) this.scheduleAdvance();
    } finally { this.seeking = false; }
  }
  setRate(rate: number): Promise<void> {
    this.assertUsable();
    if (!Number.isFinite(rate) || rate < 0.5 || rate > 2) return Promise.reject(new RangeError('Playback rate must be between 0.5× and 2×.'));
    this.engine.player.shouldCorrectPitch = true; this.engine.player.setPlaybackRate(rate, this.engine.pitchQuality);
    this.update({ rate }); return Promise.resolve();
  }
  setVolume(volume: number): void { this.assertUsable(); const safe = requireVolume(volume); this.engine.player.volume = safe; this.update({ volume: safe }); }
  setMuted(muted: boolean): void { this.assertUsable(); const safe = requireMuted(muted); this.engine.player.muted = safe; this.update({ muted: safe }); }
  setRepeat(repeat: RepeatMode): Promise<void> {
    this.assertUsable(); this.queue = { ...this.queue, repeat }; this.engine.player.loop = repeat === 'one'; this.emitQueue(); return Promise.resolve();
  }
  setShuffle(enabled: boolean): Promise<void> { this.assertUsable(); this.queue = withShuffle(this.queue, enabled); this.emitQueue(); return Promise.resolve(); }
  getSnapshot(): PlayerSnapshot { return { ...this.snapshot }; }
  getQueue(): QueueSnapshot { return cloneQueue(this.queue); }
  getLastError(): string | null { return this.lastError; }
  subscribe(listener: (snapshot: PlayerSnapshot) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  subscribeQueue(listener: (queue: QueueSnapshot) => void): () => void { this.queueListeners.add(listener); return () => this.queueListeners.delete(listener); }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.generation++; this.subscription.remove();
    this.engine.player.pause(); this.engine.player.clearLockScreenControls(); this.engine.player.remove();
    this.listeners.clear(); this.queueListeners.clear();
  }
  private async switchTo(index: number): Promise<void> {
    this.seekRevision++; this.pendingSeek = null;
    this.queue = { ...this.queue, currentIndex: index }; this.emitQueue();
    await this.replace(this.generation, 0);
  }
  private async replace(generation: number, start: number): Promise<void> {
    const id = trackIdAt(this.queue);
    this.switching = true; this.lastError = null; this.engine.player.pause();
    this.update({ trackId: id, state: 'loading', positionMs: 0, durationMs: null, buffering: false });
    try {
      this.configured ??= this.engine.configure().catch(error => { this.configured = null; throw error; });
      await this.configured;
      if (generation !== this.generation) return;
      const track = id ? await this.resolveTrack(id) : null;
      if (generation !== this.generation) return;
      if (!track) throw new Error('This song is no longer available. Choose another song.');
      this.current = track; this.sourceGeneration = generation; this.engine.player.replace(track.source);
      this.engine.player.volume = this.snapshot.volume; this.engine.player.muted = this.snapshot.muted;
      this.engine.player.loop = this.queue.repeat === 'one';
      await this.engine.ready();
      if (generation !== this.generation) return;
      this.lastError = null;
      if (Number.isFinite(this.engine.player.duration) && this.engine.player.duration > 0) this.update({ durationMs: this.engine.player.duration * 1000 });
      this.engine.player.shouldCorrectPitch = true; this.engine.player.setPlaybackRate(this.snapshot.rate, this.engine.pitchQuality);
      if (start > 0) await this.seekNow(start, generation);
      if (generation !== this.generation) return;
      this.lockScreen(); if (this.wantsPlayback) this.engine.player.play();
      this.update({ state: this.wantsPlayback ? 'playing' : 'paused' });
    } finally { this.switching = false; }
  }
  private run(operation: () => Promise<void>, generation = this.generation): Promise<void> {
    this.assertUsable();
    const result = this.tail.catch(() => undefined).then(async () => {
      if (this.disposed || generation !== this.generation) return;
      try { await operation(); }
      catch (error) {
        if (this.disposed || generation !== this.generation) return;
        this.lastError = error instanceof Error ? error.message : 'Playback failed.'; this.update({ state: 'error', buffering: false }); throw error;
      }
    });
    this.tail = result.catch(() => undefined); return result;
  }
  private lockScreen(): void {
    if (!this.current) return;
    this.engine.player.setActiveForLockScreen(true, { title: this.current.title, artist: this.current.artist ?? undefined,
      albumTitle: this.current.album ?? undefined, artworkUrl: this.current.artworkUri ?? undefined },
    { showSeekBackward: true, showSeekForward: true });
  }
  private onStatus = (status: AudioStatus): void => {
    if (this.disposed || !this.snapshot.trackId || this.sourceGeneration !== this.generation) return;
    if (status.error) this.lastError = 'Playback failed. Check your connection or retry this song.';
    const duration = Number.isFinite(status.duration) && status.duration > 0 ? status.duration * 1000 : null;
    if (this.switching) { if (status.isLoaded && duration) this.update({ durationMs: duration }); return; }
    if (this.seeking) return;
    if (this.lastError) { this.update({ state: 'error', buffering: false }); return; }
    const ended = status.didJustFinish && !this.engine.player.loop;
    const buffering = status.isLoaded && status.isBuffering;
    this.update({ durationMs: duration, buffering, positionMs: Math.max(0, status.currentTime * 1000 || 0),
      muted: status.mute, state: !status.isLoaded || buffering ? 'loading' : status.playing ? 'playing' : ended && this.wantsPlayback ? 'ended' : 'paused' });
    if (!buffering && status.isLoaded && !ended) this.wantsPlayback = status.playing;
    // HTML media reports `ended` after a paused seek to duration as well.
    // Only a playing session is allowed to advance the queue.
    if (ended && this.wantsPlayback) this.scheduleAdvance();
  };
  private scheduleAdvance(): void {
    if (!this.advancing) {
      this.advancing = true;
      const finishedEntry = this.queue.entries[this.queue.currentIndex]?.queueEntryId;
      void this.run(async () => {
        if (this.queue.entries[this.queue.currentIndex]?.queueEntryId !== finishedEntry) return;
        const index = nextIndex(this.queue);
        if (index === null) { this.wantsPlayback = false; this.engine.player.clearLockScreenControls(); this.update({ state: 'ended' }); }
        else { this.wantsPlayback = true; await this.switchTo(index); }
      }).catch(() => undefined).finally(() => { this.advancing = false; });
    }
  }
  private update(update: Partial<PlayerSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...update, updatedAt: Date.now() };
    for (const listener of this.listeners) listener(this.getSnapshot());
  }
  private emitQueue(): void { for (const listener of this.queueListeners) listener(this.getQueue()); }
  private assertUsable(): void { if (this.disposed) throw new Error('The player has been closed.'); }
}
