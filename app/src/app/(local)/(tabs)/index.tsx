import { useEffect, useRef, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import { Link } from 'expo-router';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Album, Artist, Track } from '@/core/types';
import type { TrackSort } from '@/core/contracts';
import { hitSlop } from '@/ui/tokens';
import { useNotices, useTheme } from '@/ui';
import { LIST_MAX_WIDTH } from '@/ui/components/screen';
import { useServices } from '@/services/services-context';
import { useFirePlayerCommand, usePlayerSnapshot } from '@/features/player/hooks';
import { TrackRow } from '@/features/library/track-row';
import { Artwork } from '@/ui/components/artwork';
import {
  useIngestProgress,
  useLibraryGroups,
  useLibraryTracks,
} from '@/features/library/use-library';
import { useDesktopLibrary } from '@/features/library/use-desktop-library';
import { registerPickedFile } from '@/platform/web/file-store';
import { HomeDiscovery } from '@/features/catalog/home-discovery';

type LibrarySection = 'songs' | 'favorites' | 'albums' | 'artists';

export default function LibraryScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const notices = useNotices();
  const { ingestor, library, player } = useServices();
  const [sort, setSort] = useState<TrackSort>('addedAt');
  const { tracks, loading, error, refresh } = useLibraryTracks(sort);
  const groups = useLibraryGroups();
  const progress = useIngestProgress();
  const snapshot = usePlayerSnapshot();
  const fire = useFirePlayerCommand();
  const activeBatchId = useRef<string | null>(null);
  const desktop = useDesktopLibrary();
  const [section, setSection] = useState<LibrarySection>('songs');
  const visibleTracks = section === 'favorites' ? tracks.filter((track) => track.favorite) : tracks;
  const listData: (Track | Album | Artist)[] =
    section === 'albums' ? groups.albums : section === 'artists' ? groups.artists : visibleTracks;
  const listLoading = section === 'albums' || section === 'artists' ? groups.loading : loading;
  const listError = section === 'albums' || section === 'artists' ? groups.error : error;
  const sortLabel =
    sort === 'addedAt'
      ? 'Added'
      : sort === 'lastPlayedAt'
        ? 'Played'
        : sort === 'title'
          ? 'Title'
          : 'Artist';

  // Announce import completion as a notice — failures previously vanished when
  // the progress card disappeared.
  const summary = progress.summary;
  useEffect(() => {
    if (!summary) return;
    if (summary.cancelled) {
      notices.info(`Import cancelled. ${summary.persisted} added.`);
    } else if (summary.failed > 0) {
      notices.error(
        `Imported ${summary.persisted}, ${summary.failed} failed (unsupported or unreadable files).`,
      );
    } else if (summary.persisted > 0) {
      notices.success(`Added ${summary.persisted} ${summary.persisted === 1 ? 'track' : 'tracks'}.`);
    }
  }, [summary, notices]);

  const importFiles = async () => {
    // Desktop uses the OS file dialog: it yields real paths the Node-backed
    // gateway can copy, where the web DocumentPicker only yields blob handles.
    if (desktop.available) {
      const error = await desktop.importFiles();
      if (error) notices.error(error);
      return;
    }
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'audio/*',
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled || result.assets.length === 0) return;
      if (Platform.OS === 'web') {
        for (const asset of result.assets) {
          if (asset.file) registerPickedFile(asset.uri, asset.file, asset.name);
        }
      }
      const { batchId } = await ingestor.start({
        kind: 'pickedFiles',
        uris: result.assets.map((a) => a.uri),
      });
      activeBatchId.current = batchId;
    } catch (error) {
      notices.error(error instanceof Error ? error.message : 'Import could not start.');
    }
  };

  const scanDevice = async () => {
    try {
      const { batchId } = await ingestor.start({ kind: 'mediaStoreScan' });
      activeBatchId.current = batchId;
    } catch (error) {
      notices.error(error instanceof Error ? error.message : 'Scan could not start.');
    }
  };

  const addMusicFolder = async () => {
    const error = await desktop.addFolder();
    if (error) notices.error(error);
  };

  const rescanFolders = async () => {
    const error = await desktop.rescan();
    if (error) notices.error(error);
  };

  const cancelImport = () => {
    const batchId = progress.batchId ?? activeBatchId.current;
    if (!batchId) return;
    ingestor.cancel(batchId).catch((error) => {
      notices.error(error instanceof Error ? error.message : 'Import could not be cancelled.');
    });
  };

  const playFrom = (index: number, list: Track[]) => {
    fire(
      player.loadQueue(
        {
          entries: list.map((t, i) => ({ queueEntryId: `lib-${i}-${t.id}`, trackId: t.id })),
          currentIndex: index,
          shuffle: false,
          repeat: 'off',
          unshuffledEntryIds: null,
        },
        { autoplay: true },
      ),
    );
  };

  const playGroup = async (kind: 'album' | 'artist', id: string, label: string) => {
    try {
      const groupTracks = await library.getTracks(
        kind === 'album'
          ? { albumId: id }
          : { artistId: id, sort: 'album', descending: false },
      );
      if (groupTracks.length === 0) {
        notices.info(`No playable tracks in ${label}.`);
        return;
      }
      playFrom(0, groupTracks);
    } catch (groupError) {
      notices.error(groupError instanceof Error ? groupError.message : `Could not play ${label}.`);
    }
  };

  const toggleFavorite = async (track: Track) => {
    try {
      await library.setFavorite(track.id, !track.favorite);
    } catch (error) {
      notices.error(error instanceof Error ? error.message : 'Could not update favorites.');
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.bg }]}>
      <FlatList
        data={listData}
        key={section}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{
          paddingTop: insets.top + theme.space.x3l,
          paddingHorizontal: theme.space.md,
          paddingBottom: theme.space.x5l,
          width: '100%',
          maxWidth: LIST_MAX_WIDTH,
          alignSelf: 'center',
        }}
        ListHeaderComponent={
          <View style={{ paddingHorizontal: theme.space.xs }}>
            <Text style={[theme.type.micro, { color: theme.colors.accent, letterSpacing: 2, marginBottom: 12 }]}>YOUR MUSIC, TOGETHER</Text>
            <View style={[styles.titleRow, { marginBottom: theme.space.lg }]}>
              <Text
                accessibilityRole="header"
                style={[theme.type.display, { color: theme.colors.text }]}>
                Home
              </Text>
              {/* One primary action. Everything else that adds music is a
                  quiet secondary so the eye lands on Import first. */}
              <ActionButton
                icon="add"
                label="Import files"
                onPress={importFiles}
                primary
                disabled={progress.active}
              />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 20 }}>
              <Text style={[theme.type.sub, { flex: 1, color: theme.colors.textSecondary }]}>Start with something new, then come back to the music you love.</Text>
              <Link href="/search" asChild><Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}>
                <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}>Discover music</Text>
              </Pressable></Link>
            </View>
            <HomeDiscovery />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text accessibilityRole="header" style={[theme.type.heading, { color: theme.colors.text }]}>Your library</Text>
              <Text style={[theme.type.caption, { color: theme.colors.textTertiary }]}>{tracks.length} {tracks.length === 1 ? 'song' : 'songs'}</Text>
            </View>
            {Platform.OS === 'android' || desktop.available ? (
              <View style={[styles.secondaryActions, { marginBottom: theme.space.lg }]}>
                {Platform.OS === 'android' ? (
                  <ActionButton
                    icon="scan"
                    label="Scan device"
                    onPress={scanDevice}
                    disabled={progress.active}
                  />
                ) : null}
                {desktop.available ? (
                  <>
                    <ActionButton
                      icon="folder-open-outline"
                      label="Add music folder"
                      onPress={addMusicFolder}
                      disabled={progress.active}
                    />
                    {desktop.roots.length > 0 ? (
                      <ActionButton
                        icon="refresh"
                        label="Rescan folders"
                        onPress={rescanFolders}
                        disabled={progress.active}
                      />
                    ) : null}
                  </>
                ) : null}
              </View>
            ) : null}
            {/* Filters are navigation between views of the same library, not
                actions, so they read as tabs rather than another row of pills. */}
            <View style={[styles.filterRow, { marginBottom: theme.space.md }]}>
              <View accessibilityRole="tablist" style={styles.tabs}>
                <SectionTab
                  label="Songs"
                  active={section === 'songs'}
                  onPress={() => setSection('songs')}
                />
                <SectionTab
                  label="Favorites"
                  active={section === 'favorites'}
                  onPress={() => setSection('favorites')}
                />
                <SectionTab
                  label="Albums"
                  active={section === 'albums'}
                  onPress={() => setSection('albums')}
                />
                <SectionTab
                  label="Artists"
                  active={section === 'artists'}
                  onPress={() => setSection('artists')}
                />
              </View>
              {section === 'songs' || section === 'favorites' ? (
                <ActionButton
                  icon="swap-vertical"
                  label={`Sort: ${sortLabel}`}
                  onPress={() =>
                    setSort((current) =>
                      current === 'addedAt'
                        ? 'lastPlayedAt'
                        : current === 'lastPlayedAt'
                          ? 'title'
                          : current === 'title'
                            ? 'artist'
                            : 'addedAt',
                    )
                  }
                />
              ) : null}
            </View>
            {progress.active ? (
              <ImportProgressCard progress={progress} onCancel={cancelImport} />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          listLoading ? (
            <View
              accessibilityLiveRegion="polite"
              style={{ alignItems: 'center', marginTop: theme.space.x3l }}>
              <ActivityIndicator
                accessibilityLabel="Loading your library"
                color={theme.colors.textSecondary}
              />
            </View>
          ) : listError ? (
            <EmptyState icon="alert-circle-outline" title={listError} tone="danger">
              <ActionButton
                icon="refresh"
                label="Try again"
                onPress={section === 'albums' || section === 'artists' ? groups.refresh : refresh}
              />
            </EmptyState>
          ) : section === 'favorites' && tracks.length > 0 ? (
            <EmptyState
              icon="heart-outline"
              title="No favorites yet"
              body="Use the heart beside a track to keep it here."
            />
          ) : (section === 'albums' || section === 'artists') && tracks.length > 0 ? (
            <EmptyState
              icon={section === 'albums' ? 'albums-outline' : 'people-outline'}
              title={`No ${section} found`}
              body="Add artist and album tags to your audio files to organize them here."
            />
          ) : (
            <EmptyState
              icon="musical-notes-outline"
              title="Your library is empty"
              body={`Import audio files to get started${
                desktop.available
                  ? ', add a music folder, or drop files onto this window.'
                  : Platform.OS === 'ios'
                    ? ', or drop them into the app via the Files app.'
                    : ', or scan your device library.'
              }`}>
              {__DEV__ ? (
                <Link href="/spike">
                  <Text style={[theme.type.caption, { color: theme.colors.accent }]}>
                    Playback diagnostics
                  </Text>
                </Link>
              ) : null}
            </EmptyState>
          )
        }
        renderItem={({ item, index }) => {
          if (section === 'albums') {
            const album = item as Album;
            return <AlbumRow album={album} onPress={() => playGroup('album', album.id, album.title)} />;
          }
          if (section === 'artists') {
            const artist = item as Artist;
            return <ArtistRow artist={artist} onPress={() => playGroup('artist', artist.id, artist.name)} />;
          }
          const track = item as Track;
          return (
            <TrackRow
              track={track}
              active={track.id === snapshot.trackId}
              onPress={() => playFrom(index, visibleTracks)}
              onToggleFavorite={() => toggleFavorite(track)}
            />
          );
        }}
      />
    </View>
  );
}

function AlbumRow({ album, onPress }: { album: Album; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Play album ${album.title}, ${album.trackCount} ${album.trackCount === 1 ? 'track' : 'tracks'}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.groupRow,
        {
          backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent',
          borderRadius: theme.radius.sm,
          paddingHorizontal: theme.space.sm,
        },
      ]}>
      <Artwork
        uri={album.artworkUri}
        recyclingKey={album.id}
        size={52}
        borderRadius={theme.radius.xs}
      />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={[theme.type.bodyStrong, { color: theme.colors.text }]}>
          {album.title}
        </Text>
        <Text numberOfLines={1} style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
          {album.artistName ?? 'Unknown artist'} · {album.trackCount}{' '}
          {album.trackCount === 1 ? 'track' : 'tracks'}
        </Text>
      </View>
      <Ionicons name="play" size={18} color={theme.colors.textTertiary} />
    </Pressable>
  );
}

function ArtistRow({ artist, onPress }: { artist: Artist; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Play artist ${artist.name}, ${artist.trackCount} ${artist.trackCount === 1 ? 'track' : 'tracks'}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.groupRow,
        {
          backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent',
          borderRadius: theme.radius.sm,
          paddingHorizontal: theme.space.sm,
        },
      ]}>
      <View
        style={[
          styles.artistIcon,
          { backgroundColor: theme.colors.surfaceActive, borderRadius: theme.radius.pill },
        ]}>
        <Ionicons name="person" size={22} color={theme.colors.textSecondary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={[theme.type.bodyStrong, { color: theme.colors.text }]}>
          {artist.name}
        </Text>
        <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
          {artist.trackCount} {artist.trackCount === 1 ? 'track' : 'tracks'} · {artist.albumCount}{' '}
          {artist.albumCount === 1 ? 'album' : 'albums'}
        </Text>
      </View>
      <Ionicons name="play" size={18} color={theme.colors.textTertiary} />
    </Pressable>
  );
}

function ImportProgressCard({
  progress,
  onCancel,
}: {
  progress: ReturnType<typeof useIngestProgress>;
  onCancel: () => void;
}) {
  const theme = useTheme();
  const handled = progress.done + progress.failed;
  const fraction = progress.total > 0 ? handled / progress.total : 0;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: progress.total, now: handled }}
      style={[
        styles.progressCard,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.md,
          borderCurve: 'continuous',
          padding: theme.space.md,
          marginBottom: theme.space.lg,
        },
      ]}>
      <View style={styles.progressHeader}>
        <Text
          accessibilityLiveRegion="polite"
          style={[theme.type.subStrong, { color: theme.colors.text }]}>
          Importing {handled}/{progress.total}
          {progress.failed ? ` · ${progress.failed} failed` : ''}
        </Text>
        <Pressable accessibilityRole="button" onPress={onCancel} hitSlop={hitSlop}>
          <Text style={[theme.type.caption, { color: theme.colors.accent }]}>Cancel</Text>
        </Pressable>
      </View>
      <View
        style={[
          styles.progressTrack,
          { backgroundColor: theme.colors.surfaceActive, borderRadius: theme.radius.pill },
        ]}>
        <View
          style={[
            styles.progressFill,
            {
              backgroundColor: theme.colors.accent,
              borderRadius: theme.radius.pill,
              width: `${Math.round(fraction * 100)}%`,
            },
          ]}
        />
      </View>
      {progress.stageLabel ? (
        <Text
          numberOfLines={1}
          style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
          {progress.stageLabel}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Filter tabs. These switch between views of the same library rather than
 * doing anything, so they are labelled tabs with an accent underline instead
 * of another row of bordered pills competing with the real actions.
 */
function SectionTab({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      hitSlop={hitSlop}
      onPress={onPress}
      style={styles.tab}>
      <Text
        style={[
          theme.type.subStrong,
          { color: active ? theme.colors.text : theme.colors.textSecondary },
        ]}>
        {label}
      </Text>
      <View
        style={[
          styles.tabRule,
          { backgroundColor: active ? theme.colors.accent : 'transparent' },
        ]}
      />
    </Pressable>
  );
}

/** Centred icon, headline, and optional body. No card: the surrounding space
 *  already separates it from the list. */
function EmptyState({
  icon,
  title,
  body,
  tone = 'default',
  children,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  body?: string;
  tone?: 'default' | 'danger';
  children?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.empty, { marginTop: theme.space.x4l }]}>
      <Ionicons
        name={icon}
        size={36}
        color={tone === 'danger' ? theme.colors.danger : theme.colors.textTertiary}
      />
      <Text
        style={[
          theme.type.bodyStrong,
          { color: theme.colors.text, textAlign: 'center' },
        ]}>
        {title}
      </Text>
      {body ? (
        <Text
          style={[
            theme.type.sub,
            { color: theme.colors.textSecondary, textAlign: 'center' },
          ]}>
          {body}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

function ActionButton({
  icon,
  label,
  onPress,
  primary,
  disabled,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={hitSlop}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        {
          opacity: disabled ? 0.55 : 1,
          // Only the primary action carries a filled shape; secondaries are
          // text plus icon, so a screen has one obvious next step.
          backgroundColor: primary
            ? pressed
              ? theme.colors.accentPressed
              : theme.colors.accent
            : pressed
              ? theme.colors.surfaceActive
              : 'transparent',
          borderRadius: theme.radius.pill,
          borderCurve: 'continuous',
          paddingHorizontal: primary ? theme.space.xl : theme.space.md,
        },
      ]}>
      <Ionicons
        name={icon}
        size={18}
        color={
          disabled
            ? theme.colors.textTertiary
            : primary
              ? theme.colors.onAccent
              : theme.colors.textSecondary
        }
      />
      <Text
        style={[
          theme.type.subStrong,
          {
            color: disabled
              ? theme.colors.textTertiary
              : primary
                ? theme.colors.onAccent
                : theme.colors.text,
          },
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  secondaryActions: { flexDirection: 'row', gap: 4, flexWrap: 'wrap' },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  tabs: { flexDirection: 'row', gap: 4, flexShrink: 1, flexWrap: 'wrap' },
  tab: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
  },
  tabRule: { height: 2, width: '100%', borderRadius: 1 },
  action: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  progressCard: { borderWidth: StyleSheet.hairlineWidth, gap: 8 },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressTrack: { height: 6, overflow: 'hidden' },
  progressFill: { height: 6 },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  artistIcon: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  empty: {
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 24,
  },
});
