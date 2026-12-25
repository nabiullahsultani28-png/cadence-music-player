import { createMMKV } from 'react-native-mmkv';

import type { PlayerController } from '@/core/contracts';
import type { QueueSnapshot } from '@/core/types';
import { withAvailableTracks } from '@/playback/queue';
import { parsePlaybackPreferences } from './playback-preferences';

/**
 * Persists the playback session (queue + position) so the app resumes where
 * the user left off after process death — Android can kill the process at
 * any time, and nothing survived that before.
 *
 * Writes are throttled: queue changes save immediately (rare), position
 * saves at most once per POSITION_SAVE_INTERVAL_MS (snapshots arrive ~4/s).
 * Restore never autoplays — blasting audio on app launch is hostile.
 */
const storage = createMMKV({ id: 'playback-session' });

const QUEUE_KEY = 'queue.v1';
const POSITION_KEY = 'position.v1';
const PLAYBACK_PREFERENCES_KEY = 'preferences.v1';
const POSITION_SAVE_INTERVAL_MS = 5_000;
const PREFERENCES_SAVE_INTERVAL_MS = 250;

interface PersistedPosition {
  trackId: string | null;
  positionMs: number;
}

export function persistSession(player: PlayerController): () => void {
  let lastPositionSave = 0;
  let lastPreferences = storage.getString(PLAYBACK_PREFERENCES_KEY) ?? null;
  let lastMuted = parsePlaybackPreferences(lastPreferences).muted;
  let pendingPreferences: string | null = null;
  let preferencesTimer: ReturnType<typeof setTimeout> | null = null;

  const flushPreferences = () => {
    if (pendingPreferences === null) return;
    if (pendingPreferences === lastPreferences) {
      pendingPreferences = null;
      return;
    }
    const nextPreferences = pendingPreferences;
    pendingPreferences = null;
    lastPreferences = nextPreferences;
    storage.set(PLAYBACK_PREFERENCES_KEY, lastPreferences);
  };

  const unsubQueue = player.subscribeQueue((queue) => {
    if (queue.entries.length === 0) {
      storage.remove(QUEUE_KEY);
      storage.remove(POSITION_KEY);
      return;
    }
    storage.set(QUEUE_KEY, JSON.stringify(queue));
  });

  const unsubSnapshot = player.subscribe((snapshot) => {
    const preferences = JSON.stringify({
      volume: snapshot.volume,
      muted: snapshot.muted,
    });
    if (preferences !== lastPreferences) {
      pendingPreferences = preferences;
      // Mute is a discrete safety control, not a drag stream. Save it
      // synchronously so closing or reloading immediately after muting cannot
      // restore audible playback. The write also captures the latest volume.
      if (snapshot.muted !== lastMuted) {
        if (preferencesTimer !== null) clearTimeout(preferencesTimer);
        preferencesTimer = null;
        lastMuted = snapshot.muted;
        flushPreferences();
      } else if (preferencesTimer === null) {
        preferencesTimer = setTimeout(() => {
          preferencesTimer = null;
          flushPreferences();
        }, PREFERENCES_SAVE_INTERVAL_MS);
      }
    } else {
      pendingPreferences = null;
    }

    if (!snapshot.trackId) return;
    const now = Date.now();
    // Always capture pause/end immediately so the resume point is exact;
    // throttle the steady stream of playing-position updates.
    const important = snapshot.state === 'paused' || snapshot.state === 'ended';
    if (!important && now - lastPositionSave < POSITION_SAVE_INTERVAL_MS) return;
    lastPositionSave = now;
    const position: PersistedPosition = {
      trackId: snapshot.trackId,
      positionMs: snapshot.positionMs,
    };
    storage.set(POSITION_KEY, JSON.stringify(position));
  });

  return () => {
    if (preferencesTimer !== null) clearTimeout(preferencesTimer);
    flushPreferences();
    unsubQueue();
    unsubSnapshot();
  };
}

/** Restores output preferences even when there is no persisted queue. */
export function restorePlaybackPreferences(player: PlayerController): void {
  const preferences = parsePlaybackPreferences(storage.getString(PLAYBACK_PREFERENCES_KEY));
  player.setVolume(preferences.volume);
  player.setMuted(preferences.muted);
  storage.set(PLAYBACK_PREFERENCES_KEY, JSON.stringify(preferences));
}

export async function restoreSession(
  player: PlayerController,
  availableTracks?: (trackIds: string[]) => Promise<ReadonlySet<string>>,
): Promise<boolean> {
  const rawQueue = storage.getString(QUEUE_KEY);
  if (!rawQueue) return false;

  try {
    let queue = JSON.parse(rawQueue) as QueueSnapshot;
    if (!Array.isArray(queue.entries) || queue.entries.length === 0) return false;

    if (availableTracks) {
      const trackIds = [...new Set(queue.entries.map((entry) => entry.trackId))];
      queue = withAvailableTracks(queue, await availableTracks(trackIds));
      if (queue.entries.length === 0) {
        storage.remove(QUEUE_KEY);
        storage.remove(POSITION_KEY);
        return false;
      }
    }

    const rawPosition = storage.getString(POSITION_KEY);
    const position: PersistedPosition | null = rawPosition
      ? (JSON.parse(rawPosition) as PersistedPosition)
      : null;

    // Re-anchor the index to the persisted current track when they disagree
    // (position saves are throttled, so it can be one track ahead of queue).
    if (position?.trackId) {
      const index = queue.entries.findIndex((e) => e.trackId === position.trackId);
      if (index >= 0) queue.currentIndex = index;
    }

    await player.loadQueue(queue, {
      autoplay: false,
      startPositionMs:
        position && position.trackId === queue.entries[queue.currentIndex]?.trackId
          ? Math.max(0, position.positionMs)
          : 0,
    });
    // Persist the reconciled shape immediately. Queue subscriptions only emit
    // on subsequent changes, so without this a removed track could poison the
    // next cold start again when the user closes the app without interacting.
    storage.set(QUEUE_KEY, JSON.stringify(queue));
    if (position?.trackId !== queue.entries[queue.currentIndex]?.trackId) {
      storage.remove(POSITION_KEY);
    }
    return true;
  } catch {
    // A corrupt session must never block boot — drop it and start clean.
    storage.remove(QUEUE_KEY);
    storage.remove(POSITION_KEY);
    return false;
  }
}

/** Snapshot accessor for UIs that want to know a resume exists (optional). */
export function hasPersistedSession(): boolean {
  return storage.contains(QUEUE_KEY);
}
