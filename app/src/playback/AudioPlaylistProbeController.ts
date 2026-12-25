/**
 * P1 gapless-probe harness — spike-only, deliberately NOT an implementation
 * of the core PlayerController contract.
 *
 * PlayerControllerImpl owns the system-control spike with a single
 * long-lived AudioPlayer because SDK 57 exposes lock-screen/now-playing APIs
 * only on AudioPlayer. This class exercises the other candidate —
 * AudioPlaylist, expo-audio's native queue with gapless playback support —
 * to answer exactly one question on real devices (S1): does track-to-track
 * advancement play without an audible seam? It therefore stays tiny: no
 * queue model, no shuffle/repeat/rate, no lock screen (AudioPlaylist has
 * none in SDK 57).
 */
import { createAudioPlaylist, setAudioModeAsync } from 'expo-audio';
import type { AudioPlaylist, AudioPlaylistStatus } from 'expo-audio';

import type { Unsubscribe } from '@/core/contracts';

// Matches PlayerControllerImpl's cadence; status only drives the spike
// screen readout — the gapless verdict itself is made by ear on device.
const PROGRESS_INTERVAL_MS = 250;

type NativeSubscription = { remove(): void };

export class AudioPlaylistProbeController {
  private playlist: AudioPlaylist | null = null;
  private subscriptions: NativeSubscription[] = [];
  private readonly changeListeners = new Set<() => void>();

  private status: AudioPlaylistStatus | null = null;
  /** Wall-clock log of the most recent auto/manual track transition. */
  private lastTransition: string | null = null;
  private lastError: string | null = null;
  private audioModeSetup: Promise<void> | null = null;
  private disposed = false;
  /** Bumped per load(); a superseded load must not install (or leak) its playlist. */
  private loadToken = 0;

  async load(sources: (string | number)[]): Promise<void> {
    this.assertUsable();
    const token = ++this.loadToken;
    this.releasePlaylist();
    this.status = null;
    this.lastTransition = null;
    this.lastError = null;

    try {
      await this.ensureAudioModeConfigured();
      // dispose() or a newer load() may have run while awaiting; creating a
      // playlist now would leak an undisposed native object.
      if (this.disposed || token !== this.loadToken) {
        return;
      }

      // All sources are handed over at construction so the native queue can
      // pre-buffer upcoming items — the exact behaviour S1 measures.
      const playlist = createAudioPlaylist({
        sources,
        updateInterval: PROGRESS_INTERVAL_MS,
        loop: 'none',
      });
      if (this.disposed || token !== this.loadToken) {
        playlist.destroy();
        return;
      }
      this.subscriptions.push(
        playlist.addListener('playlistStatusUpdate', this.handleStatusUpdate),
        playlist.addListener('trackChanged', this.handleTrackChanged),
      );
      this.playlist = playlist;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      this.emitChange();
    }
  }

  play(): void {
    this.assertUsable();
    this.playlist?.play();
    this.emitChange();
  }

  pause(): void {
    this.assertUsable();
    this.playlist?.pause();
    this.emitChange();
  }

  next(): void {
    this.assertUsable();
    // With loop 'none' the native side ignores next() at the last track.
    this.playlist?.next();
    this.emitChange();
  }

  previous(): void {
    this.assertUsable();
    this.playlist?.previous();
    this.emitChange();
  }

  getStateLabel(): string {
    if (this.disposed) {
      return 'disposed';
    }
    if (this.lastError) {
      return `error · ${this.lastError}`;
    }
    if (!this.playlist) {
      return 'idle · no playlist loaded';
    }

    const status = this.status;
    if (!status) {
      return `loading ${this.playlist.trackCount} track(s)…`;
    }

    const parts = [
      `track ${status.currentIndex + 1}/${status.trackCount}`,
      status.playing ? 'playing' : status.didJustFinish ? 'ended' : 'paused',
      `${formatSeconds(status.currentTime)}/${formatSeconds(status.duration)}`,
    ];
    if (status.isBuffering) {
      parts.push('buffering');
    }
    if (!status.isLoaded) {
      parts.push('not loaded');
    }
    if (this.lastTransition) {
      parts.push(`last change ${this.lastTransition}`);
    }

    return parts.join(' · ');
  }

  onChange(listener: () => void): Unsubscribe {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.releasePlaylist();
    this.changeListeners.clear();
  }

  private ensureAudioModeConfigured(): Promise<void> {
    if (!this.audioModeSetup) {
      // Same session config as PlayerControllerImpl so the probe behaves
      // identically with the silent switch, screen off, and other apps.
      this.audioModeSetup = setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: true,
        interruptionMode: 'doNotMix',
      });
    }

    return this.audioModeSetup;
  }

  private releasePlaylist(): void {
    this.subscriptions.forEach((subscription) => subscription.remove());
    this.subscriptions = [];

    if (this.playlist) {
      this.playlist.pause();
      this.playlist.destroy();
      this.playlist = null;
    }
  }

  private handleStatusUpdate = (status: AudioPlaylistStatus): void => {
    if (this.disposed) {
      return;
    }

    this.status = status;
    this.emitChange();
  };

  private handleTrackChanged = (data: {
    previousIndex: number;
    currentIndex: number;
  }): void => {
    if (this.disposed) {
      return;
    }

    // Timestamped so a tester can correlate what they heard at the seam
    // with when the native queue actually advanced.
    this.lastTransition = `${data.previousIndex + 1}→${data.currentIndex + 1} at ${formatClock(new Date())}`;
    this.emitChange();
  };

  private emitChange(): void {
    this.changeListeners.forEach((listener) => listener());
  }

  private assertUsable(): void {
    if (this.disposed) {
      throw new Error('AudioPlaylistProbeController has already been disposed.');
    }
  }
}

function formatSeconds(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  return `${safe.toFixed(1)}s`;
}

function formatClock(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}
