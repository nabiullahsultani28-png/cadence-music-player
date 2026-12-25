import { useEffect, useState, useSyncExternalStore } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { ActivityIndicator, FlatList, Platform, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Track } from '@/core/types';
import { useServices } from '@/services/services-context';
import type { CatalogDownload } from '@/services/catalog/download-manager';
import { useIsWide, useNotices, useTheme } from '@/ui';
import { isDesktop } from '@/platform';
import { TrackRow } from '@/features/library/track-row';
import { useFirePlayerCommand, usePlayerSnapshot } from '@/features/player/hooks';

export function DownloadsScreen() {
  const theme = useTheme(); const insets = useSafeAreaInsets(); const wide = useIsWide();
  const router = useRouter(); const notices = useNotices();
  const { downloads, library, player } = useServices();
  const jobs = useSyncExternalStore(downloads.subscribe, downloads.getSnapshot, downloads.getSnapshot);
  const [tracks, setTracks] = useState<Track[]>([]); const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null); const [revision, setRevision] = useState(0);
  const snapshot = usePlayerSnapshot(); const fire = useFirePlayerCommand();
  useEffect(() => {
    let stale = false; let generation = 0;
    const refresh = () => { const current = ++generation; void library.getTracks({ offlineOnly: true, sort: 'addedAt', descending: true }).then((rows) => {
      if (!stale && generation === current) { setTracks(rows.filter((row) => row.source.kind === 'stream')); setError(null); setLoading(false); }
    }).catch(() => { if (!stale) { setError('Could not load your offline music.'); setLoading(false); } }); };
    refresh(); const stop = library.subscribe(refresh); return () => { stale = true; stop(); };
  }, [library, revision]);
  const play = async (index: number) => player.loadQueue({ entries: tracks.map((track, i) => ({ trackId: track.id, queueEntryId: `offline-${Date.now()}-${i}` })),
    currentIndex: index, shuffle: false, repeat: 'off', unshuffledEntryIds: null }, { autoplay: true });
  const remove = async (track: Track) => {
    try {
      if (snapshot.trackId === track.id) await player.pause();
      await library.setOfflineUri(track.id, null);
      notices.info('Offline copy removed. The song is still saved in your library.');
    } catch (reason) { notices.error(reason instanceof Error ? reason.message : 'Could not remove the offline copy.'); }
  };
  const button = { padding: 12, minHeight: 44, borderRadius: 14, justifyContent: 'center' as const };
  const unfinished = jobs.filter((job) => job.phase !== 'saved');
  return <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
    <FlatList data={tracks} keyExtractor={(track) => track.id}
      contentContainerStyle={{ paddingTop: insets.top + (wide ? 40 : 24), paddingHorizontal: wide ? 40 : 16,
        paddingBottom: 40, maxWidth: 1060, width: '100%', alignSelf: 'center' }}
      ListHeaderComponent={<View style={{ gap: 20, paddingBottom: 20 }}>
        <Text style={[theme.type.micro, { color: theme.colors.accent, letterSpacing: 2 }]}>TAKE IT WITH YOU</Text>
        <Text accessibilityRole="header" style={[theme.type.display, { color: theme.colors.text }]}>Downloads</Text>
        <Text style={[theme.type.sub, { color: theme.colors.textSecondary, lineHeight: 23 }]}>
          Save artist-approved music for offline listening. Your queue keeps moving while you explore the app.</Text>
        <View style={{ backgroundColor: theme.colors.surface, borderRadius: 20, padding: 22,
          flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Ionicons name="cloud-done-outline" size={34} color={theme.colors.accent} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[theme.type.heading, { color: theme.colors.text }]}>{tracks.length} {tracks.length === 1 ? 'song' : 'songs'} offline</Text>
            <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>Available on this {Platform.OS === 'web' && !isDesktop() ? 'browser' : 'device'}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Find music" onPress={() => router.navigate('/search')} style={button}>
            <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}>Find music</Text></Pressable>
        </View>
        {unfinished.length > 0 ? <View style={{ gap: 10 }}>
          <Text accessibilityRole="header" style={[theme.type.heading, { color: theme.colors.text }]}>Download queue</Text>
          {unfinished.map((job) => <DownloadJob key={job.id} job={job} onCancel={() => downloads.cancel(job.id)} onRetry={() => {
            try { downloads.add(job.track); } catch (reason) { notices.error(reason instanceof Error ? reason.message : 'Could not retry.'); }
          }} />)}
        </View> : null}
        <Text style={[theme.type.caption, { color: theme.colors.textSecondary, lineHeight: 20 }]}>
          Keep Cadence open until downloads finish. Up to 150 MB per track.
          {Platform.OS === 'web' && !isDesktop() ? ' Open Cadence while connected before listening offline. Browser storage can be cleared or reclaimed; keep a separate backup of personal imports.' : ''}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text accessibilityRole="header" style={[theme.type.heading, { color: theme.colors.text }]}>Available offline</Text>
        </View>
      </View>}
      renderItem={({ item, index }) => <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, minWidth: 0 }}><TrackRow track={item} active={snapshot.trackId === item.id}
          onPress={() => fire(play(index))} onToggleFavorite={() => fire(library.setFavorite(item.id, !item.favorite))} /></View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove offline copy of ${item.title}`} onPress={() => void remove(item)} style={button}>
          <Ionicons name="close-circle-outline" size={22} color={theme.colors.textTertiary} /></Pressable>
      </View>}
      ListEmptyComponent={<View style={{ paddingVertical: 24, alignItems: 'center', gap: 14 }}>
        {loading ? <ActivityIndicator color={theme.colors.accent} accessibilityLabel="Loading offline music" /> : <>
          <Text style={[theme.type.sub, { color: theme.colors.textSecondary, textAlign: 'center' }]}>{error ?? 'Your downloaded songs will appear here. Look for the download icon in Discover.'}</Text>
          {error ? <Pressable accessibilityRole="button" onPress={() => setRevision((value) => value + 1)} style={button}>
            <Text style={{ color: theme.colors.accent }}>Try again</Text></Pressable> : null}
        </>}
      </View>} />
  </View>;
}

function DownloadJob({ job, onCancel, onRetry }: { job: CatalogDownload; onCancel: () => void; onRetry: () => void }) {
  const theme = useTheme(); const active = ['queued', 'checking', 'downloading'].includes(job.phase);
  const percent = job.total ? Math.min(100, Math.round(job.bytes / job.total * 100)) : null;
  const label = job.phase === 'queued' ? 'Waiting in queue' : job.phase === 'checking' ? 'Checking availability' :
    job.phase === 'downloading' ? percent === null ? `${(job.bytes / 1048576).toFixed(1)} MB downloaded` : `${percent}% downloaded` :
      job.phase === 'cancelled' ? 'Cancelled' : job.error ?? 'Download failed';
  return <View style={{ borderRadius: 16, backgroundColor: theme.colors.surface, padding: 16, gap: 12 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <Text numberOfLines={1} style={[theme.type.subStrong, { color: theme.colors.text }]}>{job.track.title}</Text>
        <Text style={[theme.type.caption, { color: job.phase === 'failed' ? theme.colors.accent : theme.colors.textSecondary }]}>{label}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`${active ? 'Cancel' : 'Retry'} download of ${job.track.title}`}
        onPress={active ? onCancel : onRetry} style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={active ? 'close-outline' : 'refresh-outline'} size={24} color={theme.colors.textSecondary} /></Pressable>
    </View>
    {job.phase === 'downloading' ? <View accessibilityRole="progressbar" accessibilityLabel={`Downloading ${job.track.title}`}
      accessibilityValue={{ min: 0, max: 100, now: percent ?? undefined, text: label }}
      style={{ height: 4, borderRadius: 2, backgroundColor: theme.colors.surfaceActive, overflow: 'hidden' }}>
      <View style={{ height: 4, width: `${percent ?? 8}%`, backgroundColor: theme.colors.accent }} />
    </View> : null}
  </View>;
}
