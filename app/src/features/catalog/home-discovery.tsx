import { useEffect, useRef, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';

import type { CatalogTrack } from '@/core/types';
import { Artwork } from '@/ui/components/artwork';
import { useNotices, useTheme } from '@/ui';
import { useServices } from '@/services/services-context';
import { useDownloadSupport } from '@/platform/use-download-support';
import { useCurrentTrack, useFirePlayerCommand, usePlayerQueue, usePlayerSnapshot } from '@/features/player/hooks';

/**
 * A small, independent discovery shelf for the Home tab. It deliberately keeps
 * its own request state so local library browsing never waits on the catalog.
 */
export function HomeDiscovery() {
  const theme = useTheme();
  const router = useRouter();
  const notices = useNotices();
  const downloadSupport = useDownloadSupport();
  const { catalog, downloads, library, player } = useServices();
  const snapshot = usePlayerSnapshot();
  const queue = usePlayerQueue();
  const currentTrack = useCurrentTrack();
  const fire = useFirePlayerCommand();
  const [tracks, setTracks] = useState<CatalogTrack[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [saved, setSaved] = useState<Record<string, { offline: boolean }>>({});
  const playIntent = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    void catalog.browse('', 'All music', 0, controller.signal)
      .then((page) => { if (!controller.signal.aborted) { setTracks(page.tracks.slice(0, 8)); setError(null); } })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load music right now.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [catalog, refreshKey]);

  const retry = () => {
    setLoading(true);
    setError(null);
    setRefreshKey((value) => value + 1);
  };

  useEffect(() => {
    let stale = false;
    const refresh = () => {
      void library.getTracks().then((rows) => {
        if (stale) return;
        setSaved(Object.fromEntries(rows.filter((row) => row.source.kind === 'stream').map((row) =>
          [row.id, { offline: row.source.kind === 'stream' && !!row.source.offlineUri }])));
      }).catch(() => undefined);
    };
    refresh();
    const unsubscribe = library.subscribe(refresh);
    return () => {
      stale = true;
      unsubscribe();
    };
  }, [library]);

  const play = async (index: number, shuffle = false) => {
    const intent = ++playIntent.current;
    try {
      const ids = await Promise.all(tracks.map((track) => library.cacheCatalogTrack(track)));
      if (intent !== playIntent.current || ids.length === 0) return;
      const originalEntries = ids.map((id, itemIndex) => ({
        trackId: id,
        queueEntryId: `home-${Date.now()}-${itemIndex}-${id}`,
      }));
      const entries = shuffle ? shuffleEntries(originalEntries) : originalEntries;
      await player.loadQueue({
        entries,
        currentIndex: shuffle ? 0 : index,
        shuffle,
        repeat: 'off',
        unshuffledEntryIds: shuffle ? originalEntries.map((entry) => entry.queueEntryId) : null,
      }, { autoplay: true });
    } catch (reason) {
      notices.error(reason instanceof Error ? reason.message : 'Could not start this song.');
    }
  };

  const save = async (track: CatalogTrack) => {
    try { await library.cacheCatalogTrack(track, true); notices.success('Saved to your library.'); }
    catch (reason) { notices.error(reason instanceof Error ? reason.message : 'Could not save this song.'); }
  };

  const download = (track: CatalogTrack) => {
    try { downloads.add(track); notices.info('Added to Downloads. You can keep listening.'); }
    catch (reason) { notices.error(reason instanceof Error ? reason.message : 'Could not start this download.'); }
  };

  const queueNext = async (track: CatalogTrack) => {
    try {
      const id = await library.cacheCatalogTrack(track);
      await player.enqueueNext(id);
      notices.success(`${track.title} will play next.`);
    } catch (reason) {
      notices.error(reason instanceof Error ? reason.message : 'Could not add this song to Up next.');
    }
  };

  return (
    <View style={{ marginBottom: 28, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[theme.type.micro, { color: theme.colors.accent, letterSpacing: 1.8 }]}>START HERE</Text>
          <Text accessibilityRole="header" style={[theme.type.heading, { color: theme.colors.text }]}>Fresh picks for you</Text>
        </View>
        <Text style={[theme.type.caption, { color: theme.colors.textTertiary }]}>Powered by Audius</Text>
      </View>
      {currentTrack ? <ContinueListening
        title={currentTrack.title}
        artist={currentTrack.artist}
        artworkUri={currentTrack.artworkUri}
        playing={snapshot.state === 'playing'}
        loading={snapshot.state === 'loading'}
        errored={snapshot.state === 'error'}
        progress={snapshot.durationMs && snapshot.durationMs > 0 ? snapshot.positionMs / snapshot.durationMs : 0}
        queueCount={queue.entries.length}
        onPress={() => fire(player.toggle())}
        onOpen={() => router.push('/player')}
      /> : null}
      {loading ? <View style={{ minHeight: 172, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator accessibilityLabel="Loading fresh music" color={theme.colors.accent} />
      </View> : error ? <View style={{ minHeight: 132, justifyContent: 'center', alignItems: 'flex-start', gap: 8, borderRadius: 18, padding: 18, backgroundColor: theme.colors.surface }}>
        <Text style={[theme.type.subStrong, { color: theme.colors.text }]}>Music discovery is taking a moment</Text>
        <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>{error}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Retry loading fresh music"
          onPress={retry}
          style={({ pressed }) => ({ minHeight: 44, marginTop: 4, paddingHorizontal: 14, borderRadius: 12,
            alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? theme.colors.surface : theme.colors.surfaceActive })}>
          <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}>Try again</Text>
        </Pressable>
      </View> : tracks.length === 0 ? <View style={{ minHeight: 132, justifyContent: 'center', gap: 6, borderRadius: 18, padding: 18, backgroundColor: theme.colors.surface }}>
        <Text style={[theme.type.subStrong, { color: theme.colors.text }]}>No fresh picks right now</Text>
        <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>Try Discover to search the full catalog.</Text>
      </View> : <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <HomeAction label="Play fresh picks" icon="play" primary onPress={() => fire(play(0))} />
          <HomeAction label="Shuffle fresh picks" icon="shuffle" onPress={() => fire(play(0, true))} />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 8 }}>
        {tracks.map((track, index) => <HomeTrackCard key={track.providerId} track={track}
          active={snapshot.trackId === `audius:${track.providerId}`} saved={!!saved[`audius:${track.providerId}`]}
          offline={!!saved[`audius:${track.providerId}`]?.offline} showDownload={downloadSupport === true}
          canQueue={snapshot.trackId !== null} onPlay={() => fire(play(index))} onSave={() => void save(track)}
          onDownload={() => download(track)} onQueue={() => void queueNext(track)} />)}
        </ScrollView>
      </>}
    </View>
  );
}

function ContinueListening({ title, artist, artworkUri, playing, loading, errored, progress, queueCount, onPress, onOpen }: {
  title: string;
  artist: string | null;
  artworkUri: string | null;
  playing: boolean;
  loading: boolean;
  errored: boolean;
  progress: number;
  queueCount: number;
  onPress: () => void;
  onOpen: () => void;
}) {
  const theme = useTheme();
  const safeProgress = Math.max(0, Math.min(1, progress));
  const label = errored ? `Retry ${title}` : loading ? `Loading ${title}` : playing ? `Pause ${title}` : `Resume ${title}`;
  return <View style={{ borderRadius: 18, overflow: 'hidden', backgroundColor: theme.colors.surfaceRaised, borderWidth: 1, borderColor: theme.colors.border }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10 }}>
      <Artwork uri={artworkUri} size={54} borderRadius={12} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={[theme.type.micro, { color: theme.colors.accent, letterSpacing: 1.3 }]}>CONTINUE LISTENING</Text>
        <Text numberOfLines={1} style={[theme.type.subStrong, { color: theme.colors.text }]}>{title}</Text>
        <Text numberOfLines={1} style={[theme.type.caption, { color: errored ? theme.colors.danger : theme.colors.textSecondary }]}>
          {errored ? 'Playback needs a retry' : `${artist ?? 'Unknown artist'} · ${queueCount > 1 ? `${queueCount - 1} ${queueCount === 2 ? 'song' : 'songs'} up next` : 'No songs up next'}`}
        </Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: loading, busy: loading }}
        disabled={loading} onPress={onPress}
        style={({ pressed }) => ({ width: 44, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
          opacity: loading ? 0.5 : pressed ? 0.72 : 1, backgroundColor: theme.colors.accent })}>
        {loading ? <ActivityIndicator size="small" color={theme.colors.onAccent} /> : <Ionicons name={errored ? 'refresh' : playing ? 'pause' : 'play'} size={19} color={theme.colors.onAccent} />}
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${title} in the full player`} onPress={onOpen}
        style={({ pressed }) => ({ width: 36, minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.68 : 1 })}>
        <Ionicons name="chevron-forward" size={20} color={theme.colors.textSecondary} />
      </Pressable>
    </View>
    <View style={{ height: 3, backgroundColor: theme.colors.surfaceActive }}>
      <View style={{ width: `${safeProgress * 100}%`, height: '100%', backgroundColor: theme.colors.accent }} />
    </View>
  </View>;
}

function HomeAction({ label, icon, primary = false, onPress }: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  primary?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 15,
      borderRadius: 22, opacity: pressed ? 0.76 : 1, backgroundColor: primary ? theme.colors.accent : theme.colors.surface })}>
    <Ionicons name={icon} size={17} color={primary ? theme.colors.onAccent : theme.colors.textSecondary} />
    <Text style={[theme.type.subStrong, { color: primary ? theme.colors.onAccent : theme.colors.text }]}>
      {primary ? 'Play all' : 'Shuffle'}
    </Text>
  </Pressable>;
}

function shuffleEntries<T>(items: readonly T[]): T[] {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex]!, shuffled[index]!];
  }
  return shuffled;
}

function HomeTrackCard({ track, active, saved, offline, showDownload, canQueue, onPlay, onSave, onDownload, onQueue }: {
  track: CatalogTrack; active: boolean; saved: boolean; offline: boolean; showDownload: boolean; canQueue: boolean;
  onPlay: () => void; onSave: () => void; onDownload: () => void; onQueue: () => void;
}) {
  const theme = useTheme();
  const available = track.downloadable && !offline;
  return <View style={{ width: 154, gap: 8 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Play ${track.title} by ${track.artist}`}
      onPress={onPlay} style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1 })}>
      <View>
        <Artwork uri={track.artworkUri} recyclingKey={track.providerId} size={154} borderRadius={16} />
        {active ? <View style={{ position: 'absolute', right: 9, bottom: 9, width: 34, height: 34, borderRadius: 17,
          alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.accent }}>
          <Ionicons name="volume-high" size={18} color={theme.colors.onAccent} />
        </View> : null}
      </View>
    </Pressable>
    <Text numberOfLines={1} style={[theme.type.subStrong, { color: active ? theme.colors.accent : theme.colors.text }]}>{track.title}</Text>
    <Text numberOfLines={1} style={[theme.type.caption, { color: theme.colors.textSecondary }]}>{track.artist}</Text>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <SmallAction label={saved ? `${track.title} saved in library` : `Save ${track.title} to library`} disabled={saved}
        icon={saved ? 'checkmark-circle' : 'add-circle-outline'} active={saved} onPress={onSave} />
      {showDownload ? <SmallAction label={offline ? `${track.title} is available offline` : available ? `Download ${track.title} for offline listening` : `Download unavailable for ${track.title}`}
        disabled={!available} icon={offline ? 'cloud-done-outline' : track.downloadable ? 'download-outline' : 'cloud-outline'} active={offline} onPress={onDownload} /> : null}
      {canQueue ? <SmallAction label={`Play ${track.title} next`} hint="Adds this song immediately after the current song in Up next." disabled={false} icon="play-skip-forward-outline" active={false} onPress={onQueue} /> :
        <Text numberOfLines={1} style={[theme.type.micro, { marginLeft: 3, color: theme.colors.textTertiary }]}>{track.genre || 'Audius'}</Text>}
    </View>
  </View>;
}

function SmallAction({ label, hint, disabled, icon, active, onPress }: { label: string; hint?: string; disabled: boolean; icon: React.ComponentProps<typeof Ionicons>['name']; active: boolean; onPress: () => void }) {
  const theme = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => ({ width: 40, minHeight: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
      opacity: disabled && !active ? 0.38 : pressed ? 0.72 : 1, backgroundColor: pressed ? theme.colors.surfaceActive : theme.colors.surface })}>
    <Ionicons name={icon} size={19} color={active ? theme.colors.accent : theme.colors.textSecondary} />
  </Pressable>;
}
