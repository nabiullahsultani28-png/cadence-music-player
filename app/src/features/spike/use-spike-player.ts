import { useEffect, useMemo, useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';

import type { PlayerSnapshot, QueueSnapshot } from '@/core/types';
import { PlayerControllerImpl } from '@/playback/PlayerControllerImpl';
import type { ResolvedPlaybackTrack } from '@/playback/types';

/**
 * Spike-only wiring: picked files become an in-memory track map + queue and
 * drive PlayerControllerImpl directly. Production wiring will resolve
 * tracks from LibraryRepository instead — nothing here is production code.
 */
export function useSpikePlayer() {
  // One instance pair for the component's lifetime; lazy useState initializers
  // are the React-Compiler-safe way to hold class instances.
  const [tracks] = useState(() => new Map<string, ResolvedPlaybackTrack>());
  const [controller] = useState(
    () => new PlayerControllerImpl((trackId) => tracks.get(trackId) ?? null),
  );

  const [snapshot, setSnapshot] = useState<PlayerSnapshot>(() => controller.getSnapshot());
  const [queue, setQueue] = useState<QueueSnapshot>(() => controller.getQueue());
  const [lastError, setLastError] = useState<string | null>(null);
  const [pickedUris, setPickedUris] = useState<string[]>([]);

  useEffect(() => {
    const unsubSnapshot = controller.subscribe((snap) => {
      setSnapshot(snap);
      setLastError(controller.getLastError());
    });
    const unsubQueue = controller.subscribeQueue(setQueue);
    return () => {
      unsubSnapshot();
      unsubQueue();
      controller.dispose();
    };
  }, [controller]);

  const trackTitle = useMemo(() => {
    if (!snapshot.trackId) return null;
    return tracks.get(snapshot.trackId)?.title ?? null;
  }, [tracks, snapshot.trackId]);

  async function pickAndLoad(): Promise<void> {
    const result = await DocumentPicker.getDocumentAsync({
      type: 'audio/*',
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled || result.assets.length === 0) return;

    setPickedUris(result.assets.map((a) => a.uri));
    tracks.clear();
    const entries = result.assets.map((asset, i) => {
      const id = `spike-${i}`;
      tracks.set(id, {
        id,
        source: asset.uri,
        title: asset.name ?? `Track ${i + 1}`,
        artist: 'Spike import',
        album: 'P1 Spike',
      });
      return { queueEntryId: `q-${i}`, trackId: id };
    });

    await controller.loadQueue(
      {
        entries,
        currentIndex: 0,
        shuffle: false,
        repeat: 'off',
        unshuffledEntryIds: null,
      },
      { autoplay: true },
    );
  }

  return { controller, snapshot, queue, trackTitle, lastError, pickAndLoad, pickedUris };
}
