import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CatalogTrack, Track } from '@/core/types';
import { useIsWide, useNotices, useTheme } from '@/ui';
import { useServices } from '@/services/services-context';
import { CATALOG_GENRES, CATALOG_PAGE_SIZE } from '@/services/catalog/audius';
import { CatalogRow } from '@/features/catalog/catalog-row';
import { TrackRow } from '@/features/library/track-row';
import { useFirePlayerCommand, usePlayerSnapshot } from '@/features/player/hooks';
import { Artwork } from '@/ui/components/artwork';
import { useDownloadSupport } from '@/platform/use-download-support';

type SearchOutcome = { key: string; tracks: CatalogTrack[]; local: Track[]; hasMore: boolean; error: string | null; offset: number };

export default function SearchScreen() {
  const theme = useTheme(); const wide = useIsWide(); const insets = useSafeAreaInsets();
  const notices = useNotices(); const router = useRouter();
  const downloadSupport = useDownloadSupport();
  const { catalog, library, player, downloads } = useServices();
  const snapshot = usePlayerSnapshot(); const fire = useFirePlayerCommand();
  const jobs = useSyncExternalStore(downloads.subscribe, downloads.getSnapshot, downloads.getSnapshot);
  const [term, setTerm] = useState('');
  const [mode, setMode] = useState<'online' | 'library'>('online');
  const [genre, setGenre] = useState('All music');
  const [revision, setRevision] = useState(0);
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null);
  const [more, setMore] = useState(false);
  const [saved, setSaved] = useState<Record<string, { offline: boolean }>>({});
  const generation = useRef(0); const playIntent = useRef(0);
  const query = term.trim(); const key = `${mode}:${query}:${genre}:${revision}`;
  const settled = outcome?.key === key;
  const tracks = settled ? outcome.tracks : [];
  const local = settled ? outcome.local : [];
  const error = settled ? outcome.error : null;
  const queued = jobs.filter((job) => ['queued', 'checking', 'downloading'].includes(job.phase)).length;

  useEffect(() => {
    let stale = false;
    const refresh = () => { void library.getTracks().then((rows) => {
      if (!stale) setSaved(Object.fromEntries(rows.filter((row) => row.source.kind === 'stream').map((row) =>
        [row.id, { offline: row.source.kind === 'stream' && !!row.source.offlineUri }])));
    }).catch(() => undefined); };
    refresh(); const unsubscribe = library.subscribe(refresh);
    return () => { stale = true; unsubscribe(); };
  }, [library]);

  useEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const request = mode === 'online'
        ? catalog.browse(query, genre, 0, controller.signal).then((page) => ({ ...page, local: [] as Track[] }))
        : (query ? library.search(query, 100) : library.getTracks({ sort: 'lastPlayedAt', descending: true, limit: 40 }))
          .then((rows) => ({ local: rows, tracks: [] as CatalogTrack[], hasMore: false }));
      void request.then((page) => {
        if (current === generation.current && !controller.signal.aborted) setOutcome({ key, ...page, error: null, offset: 0 });
      }).catch((reason) => {
        if (current === generation.current && !controller.signal.aborted) setOutcome({ key, tracks: [], local: [], hasMore: false,
          offset: 0, error: reason instanceof Error ? reason.message : 'Search could not load. Please retry.' });
      });
    }, query ? 300 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [catalog, library, mode, query, genre, key]);

  const play = async (index: number) => {
    const intent = ++playIntent.current;
    const ids = mode === 'online' ? await Promise.all(tracks.map((track) => library.cacheCatalogTrack(track))) : local.map((track) => track.id);
    if (intent !== playIntent.current || !ids.length) return;
    await player.loadQueue({ entries: ids.map((id, i) => ({ trackId: id, queueEntryId: `discover-${Date.now()}-${i}-${id}` })),
      currentIndex: index, shuffle: false, repeat: 'off', unshuffledEntryIds: null }, { autoplay: true });
  };
  const shuffle = async () => {
    const ids = await Promise.all(tracks.map((track) => library.cacheCatalogTrack(track)));
    const originalEntries = ids.map((trackId, index) => ({ trackId, queueEntryId: `discover-shuffle-${Date.now()}-${index}-${trackId}` }));
    const entries = [...originalEntries];
    for (let index = entries.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [entries[index], entries[swap]] = [entries[swap]!, entries[index]!];
    }
    await player.loadQueue({ entries, currentIndex: 0, shuffle: true, repeat: 'off',
      unshuffledEntryIds: originalEntries.map((entry) => entry.queueEntryId) }, { autoplay: true });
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
  const loadMore = async () => {
    if (!outcome || !settled || more || !outcome.hasMore) return;
    const current = generation.current; setMore(true);
    try {
      const offset = outcome.offset + CATALOG_PAGE_SIZE;
      const page = await catalog.browse(query, genre, offset);
      if (current === generation.current) setOutcome((previous) => previous?.key === key ? { ...previous, offset, hasMore: page.hasMore,
        tracks: [...previous.tracks, ...page.tracks.filter((track) => !previous.tracks.some((existing) => existing.providerId === track.providerId))] } : previous);
    } catch (reason) { notices.error(reason instanceof Error ? reason.message : 'Could not load more songs.'); }
    finally { setMore(false); }
  };
  const button = { minHeight: 44, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 22, justifyContent: 'center' as const, alignItems: 'center' as const };
  const header = <View style={{ gap: 24, paddingBottom: 16 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 20 }}>
      <View style={{ flex: 1, gap: 12 }}>
        <Text style={[theme.type.micro, { color: theme.colors.accent, letterSpacing: 2 }]}>{mode === 'online' ? 'DISCOVER · AUDIUS' : 'YOUR COLLECTION'}</Text>
        <Text accessibilityRole="header" style={{ color: theme.colors.text, fontSize: wide ? 48 : 34, lineHeight: wide ? 54 : 40,
          fontWeight: '700', letterSpacing: -1.7 }}>{mode === 'online' ? 'Find your next\non repeat.' : 'A song for\nevery moment.'}</Text>
        <Text style={[theme.type.sub, { color: theme.colors.textSecondary, maxWidth: 410, lineHeight: 23 }]}>
          {mode === 'online' ? (downloadSupport ? 'Explore independent music. Listen instantly, save your favorites, and take permitted tracks offline.' : 'Explore independent music. Listen instantly and save your favorites to your library.') : 'Search the music you own and the songs you’ve saved.'}
        </Text>
      </View>
      {wide && mode === 'online' && tracks[0] ? <Pressable accessibilityRole="button" accessibilityLabel={`Play featured track ${tracks[0].title}`}
        onPress={() => fire(play(0))} style={{ gap: 10, width: 170 }}>
        <Artwork uri={tracks[0].artworkUri} size={170} borderRadius={20} />
        <Text numberOfLines={1} style={[theme.type.caption, { color: theme.colors.textSecondary }]}>Trending · {tracks[0].artist}</Text>
      </Pressable> : null}
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.surface,
        borderWidth: 1, borderColor: theme.colors.border, borderRadius: 16, paddingHorizontal: 14 }}>
        <Ionicons name="search-outline" size={21} color={theme.colors.textSecondary} />
        <TextInput value={term} onChangeText={setTerm} placeholder={mode === 'online' ? 'Search songs or artists' : 'Search your library'}
          placeholderTextColor={theme.colors.textTertiary} autoCorrect={false} autoCapitalize="none" returnKeyType="search"
          accessibilityLabel={mode === 'online' ? 'Search music online' : 'Search your library'}
          style={[theme.type.body, { flex: 1, minWidth: 0, height: 54, paddingHorizontal: 12, color: theme.colors.text }]} />
        {term ? <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setTerm('')} style={{ padding: 12 }}>
          <Ionicons name="close-circle" size={20} color={theme.colors.textSecondary} /></Pressable> : null}
      </View>
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {(['online', 'library'] as const).map((item) => <Pressable key={item} accessibilityRole="tab"
        accessibilityState={{ selected: item === mode }} aria-selected={item === mode} onPress={() => setMode(item)}
        style={[button, { backgroundColor: item === mode ? theme.colors.text : theme.colors.surface }]}>
        <Text style={[theme.type.subStrong, { color: item === mode ? theme.colors.bg : theme.colors.textSecondary }]}>{item === 'online' ? 'Discover' : 'Your library'}</Text>
      </Pressable>)}
        {downloadSupport && queued > 0 ? <Pressable accessibilityRole="button" onPress={() => router.navigate('/downloads')} style={[button, { marginLeft: 'auto' }]}>
        <Text style={[theme.type.caption, { color: theme.colors.accent }]}>{queued} downloading</Text></Pressable> : null}
    </View>
    {mode === 'online' ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {CATALOG_GENRES.map((item) => <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: genre === item }}
        aria-pressed={genre === item} onPress={() => setGenre(item)} style={[button, { borderWidth: 1,
          borderColor: genre === item ? theme.colors.accent : theme.colors.border, backgroundColor: genre === item ? theme.colors.surfaceActive : 'transparent' }]}>
        <Text style={[theme.type.caption, { color: genre === item ? theme.colors.accent : theme.colors.textSecondary }]}>{item === 'Hip-Hop/Rap' ? 'Hip-hop' : item}</Text>
      </Pressable>)}
    </ScrollView> : null}
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      <Text accessibilityRole="header" style={[theme.type.heading, { color: theme.colors.text }]}>{query ? 'Search results' : mode === 'online' ? 'Trending now' : 'Recently played'}</Text>
      {tracks.length > 0 ? <View style={{ flexDirection: 'row', gap: 4 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Shuffle these songs" onPress={() => fire(shuffle())} style={button}>
          <Ionicons name="shuffle" size={18} color={theme.colors.textSecondary} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Play these songs" onPress={() => fire(play(0))} style={button}>
          <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}>Play all</Text></Pressable>
      </View> : null}
    </View>
  </View>;
  const empty = <View style={{ paddingVertical: 28, gap: 16, alignItems: 'center' }}>
    {!settled ? <ActivityIndicator accessibilityLabel="Loading music" color={theme.colors.accent} /> : <>
      <Ionicons name={error ? 'cloud-offline-outline' : 'musical-notes-outline'} size={32} color={theme.colors.textTertiary} />
      <Text accessibilityLiveRegion="polite" style={[theme.type.sub, { color: theme.colors.textSecondary, textAlign: 'center' }]}>
        {error ?? (mode === 'online' ? 'No playable matches. Try another artist or genre.' : 'No songs found. Add music or save a song from Discover.')}</Text>
      {error ? <Pressable accessibilityRole="button" onPress={() => setRevision((value) => value + 1)} style={[button, { backgroundColor: theme.colors.surface }]}>
        <Text style={{ color: theme.colors.text }}>Try again</Text></Pressable> : null}
    </>}
  </View>;
  return <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
    <FlatList<CatalogTrack | Track> data={mode === 'online' ? tracks : local} keyExtractor={(item) => 'providerId' in item ? item.providerId : item.id}
      keyboardShouldPersistTaps="handled" ListHeaderComponent={header} ListEmptyComponent={empty}
      contentContainerStyle={{ paddingTop: insets.top + (wide ? 40 : 24), paddingHorizontal: wide ? 40 : 16,
        paddingBottom: 32, width: '100%', maxWidth: 1060, alignSelf: 'center' }}
      renderItem={({ item, index }) => 'providerId' in item ? <CatalogRow track={item} active={snapshot.trackId === `audius:${item.providerId}`}
        saved={!!saved[`audius:${item.providerId}`]} offline={!!saved[`audius:${item.providerId}`]?.offline}
        canQueue={snapshot.trackId !== null} onPlay={() => fire(play(index))} onSave={() => void save(item)} onDownload={() => download(item)} onQueue={() => void queueNext(item)} /> :
        <TrackRow track={item} active={snapshot.trackId === item.id} onPress={() => fire(play(index))}
          onToggleFavorite={() => fire(library.setFavorite(item.id, !item.favorite).then(() => setRevision((value) => value + 1)))} />}
      ListFooterComponent={<View style={{ paddingTop: 24, gap: 16, alignItems: 'center' }}>
        {settled && outcome.hasMore ? <Pressable accessibilityRole="button" disabled={more} onPress={() => void loadMore()}
          style={[button, { backgroundColor: theme.colors.surface }]}><Text style={{ color: theme.colors.text }}>{more ? 'Loading…' : 'Load more music'}</Text></Pressable> : null}
      {mode === 'online' ? <Text style={[theme.type.micro, { color: theme.colors.textTertiary, textAlign: 'center' }]}>Music from Audius. {downloadSupport ? 'Downloads depend on artist permissions. ' : ''}Streaming uses your internet connection.</Text> : null}
      </View>} />
  </View>;
}
