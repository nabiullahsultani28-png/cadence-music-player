import { createDataSystem } from '@/data';
import type { Track } from '@/core/types';
import { createIngestPlatform } from '@/platform';
import { PlayerControllerImpl } from '@/playback/PlayerControllerImpl';
import type { ResolvedPlaybackTrack } from '@/playback/types';
import {
  persistSession,
  restorePlaybackPreferences,
  restoreSession,
} from './session-persistence';
import type { Services } from './services-context';
import { fetch as expoFetch } from 'expo/fetch';
import { AudiusCatalog, catalogAudioUrl } from './catalog/audius';
import { CatalogDownloadManager } from './catalog/download-manager';
import { saveCatalogAudio } from '@/platform/catalog-download';
import { resolvePlayableUri } from '@/platform/playable-uri';

/**
 * The one place concrete implementations meet: data system (SQLite + ingest)
 * plus the playback controller, bridged by a resolver that maps library
 * tracks to playable sources. Everything downstream sees contract types only.
 * `dispose` releases the native audio player — the boot gate must call it on
 * unmount or Fast Refresh remounts leak player instances.
 */
export async function createServices(): Promise<{
  services: Services;
  dispose: () => void;
}> {
  const platform = createIngestPlatform();
  const data = await createDataSystem(platform);
  const catalog = new AudiusCatalog(expoFetch as typeof fetch);
  const downloads = new CatalogDownloadManager(catalog, data.library, saveCatalogAudio,
    (uri) => platform.files!.delete(uri));

  const toResolvedTrack = async (track: Track): Promise<ResolvedPlaybackTrack> => {
    const storedUri =
      track.source.kind === 'managed'
        ? track.source.fileUri
        : track.source.kind === 'mediaStore' ? track.source.contentUri
        : track.source.offlineUri && await platform.files!.exists(track.source.offlineUri)
          ? track.source.offlineUri : catalogAudioUrl(track.source.providerId);
    return {
      id: track.id,
      // Desktop stores real file:// paths, which Chromium refuses to load from
      // an http origin; toPlayableUrl routes them through the shell's loopback
      // media server. Native URIs pass through unchanged.
      source: await resolvePlayableUri(storedUri),
      title: track.title,
      artist: track.artist,
      album: track.album,
      artworkUri: track.artworkUri ? await resolvePlayableUri(track.artworkUri).catch(() => null) : null,
    };
  };

  let player: PlayerControllerImpl | null = null;
  try {
    player = new PlayerControllerImpl(
      async (trackId): Promise<ResolvedPlaybackTrack | null> => {
        const track = await data.library.getTrack(trackId);
        return track ? toResolvedTrack(track) : null;
      },
      async (trackIds) => {
        const tracks = await data.library.getTracksByIds(trackIds);
        return new Map(await Promise.all(tracks.map(async (track) => [track.id, await toResolvedTrack(track)] as const)));
      },
    );

    // Restore independent output preferences first, then the previous
    // queue/position (paused). Neither best-effort restore may block boot.
    try {
      restorePlaybackPreferences(player);
    } catch {
      // Preference restore is best-effort by design.
    }
    try {
      await restoreSession(player, async (trackIds) => {
        const available = await data.library.getTracksByIds(trackIds);
        return new Set(available.map((track) => track.id));
      });
    } catch {
      // Session restore is best-effort by design.
    }
    const stopPersisting = persistSession(player);
    let currentQueueEntryId: string | null = null;
    let lastRecordedPlayKey: string | null = null;
    const stopTrackingHistoryQueue = player.subscribeQueue((queue) => {
      currentQueueEntryId = queue.entries[queue.currentIndex]?.queueEntryId ?? null;
    });
    const stopRecordingHistory = player.subscribe((snapshot) => {
      if (!snapshot.trackId) {
        lastRecordedPlayKey = null;
        return;
      }
      const playKey = `${snapshot.trackId}:${currentQueueEntryId ?? ''}`;
      if (snapshot.state !== 'playing' || playKey === lastRecordedPlayKey) return;
      lastRecordedPlayKey = playKey;
      void data.library.recordPlay(snapshot.trackId, Date.now()).catch(() => {
        // Listening history is useful metadata, never a reason to stop audio.
      });
    });

    return {
      services: {
        catalog,
        downloads,
        library: data.library,
        playlists: data.playlists,
        waveforms: data.waveforms,
        ingestor: data.ingestor,
        player,
      },
      dispose: () => {
        downloads.dispose();
        stopPersisting();
        stopRecordingHistory();
        stopTrackingHistoryQueue();
        player?.dispose();
        void data.dispose().catch(() => {
          // Disposal runs during unmount/Fast Refresh; a close failure must not
          // become an unhandled rejection while the tree is already leaving.
        });
      },
    };
  } catch (error) {
    player?.dispose();
    await data.dispose().catch(() => undefined);
    throw error;
  }
}
