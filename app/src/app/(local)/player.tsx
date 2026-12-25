import { useEffect, useState, useSyncExternalStore } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { transportAvailability } from '@/playback/queue';
import { UpNext } from '@/features/player/up-next';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Playlist, Track, WaveformEnvelope } from '@/core/types';
import { hitSlop } from '@/ui/tokens';
import { useIsWide, useNotices, useReducedMotion, useTheme } from '@/ui';
import { WaveformSeekBar } from '@/ui/components/waveform-seekbar';
import { Artwork } from '@/ui/components/artwork';
import { VolumeControl } from '@/ui/components/volume-control';
import { useServices } from '@/services/services-context';
import { useDownloadSupport } from '@/platform/use-download-support';
import {
  useCurrentTrack,
  useFirePlayerCommand,
  usePlayerQueue,
  usePlayerSnapshot,
} from '@/features/player/hooks';

/** Fallback until the waveform container reports its measured width. */
const WAVE_FALLBACK_WIDTH = 280;

/**
 * Full now-playing screen (modal). Phone stacks artwork over the controls;
 * wide windows split into artwork and a control column so the transport stops
 * floating in the middle of a very tall empty screen.
 */
export default function PlayerScreen() {
  const theme = useTheme();
  const isWide = useIsWide();
  const reducedMotion = useReducedMotion();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const notices = useNotices();
  const { width, height } = useWindowDimensions();
  const { catalog, downloads, library, player, playlists, waveforms } = useServices();
  const downloadSupport = useDownloadSupport();
  const downloadJobs = useSyncExternalStore(downloads.subscribe, downloads.getSnapshot, downloads.getSnapshot);
  const snapshot = usePlayerSnapshot();
  const queue = usePlayerQueue();
  const track = useCurrentTrack();
  const fire = useFirePlayerCommand();
  // Keyed by track id so a track change derives to null instead of requiring
  // a synchronous reset in the effect.
  const [loadedEnv, setLoadedEnv] = useState<{
    forId: string;
    envelope: WaveformEnvelope | null;
  } | null>(null);
  const [playlistPickerOpen, setPlaylistPickerOpen] = useState(false);
  const [playlistItems, setPlaylistItems] = useState<Playlist[]>([]);
  const params = useLocalSearchParams<{ queue?: string }>();
  const [queueOpen, setQueueOpen] = useState(params.queue === '1');
  const [queueTracks, setQueueTracks] = useState<Map<string, Track>>(new Map());
  // Measured rather than derived from window width: the control column's width
  // depends on the artwork column, so the waveform can only size itself once
  // the row has laid out.
  const [waveWidth, setWaveWidth] = useState(0);

  useEffect(() => {
    if (!snapshot.trackId) return;
    const trackId = snapshot.trackId;
    let stale = false;
    waveforms
      .get(trackId)
      .then((envelope) => {
        if (!stale) setLoadedEnv({ forId: trackId, envelope });
      })
      .catch(() => {
        if (!stale) setLoadedEnv({ forId: trackId, envelope: null });
      });
    return () => {
      stale = true;
    };
  }, [waveforms, snapshot.trackId]);

  useEffect(() => {
    if (!playlistPickerOpen) return;
    let stale = false;
    const refresh = () => {
      playlists
        .list()
        .then((items) => {
          if (!stale) setPlaylistItems(items);
        })
        .catch(() => {
          if (!stale) notices.error('Could not load playlists.');
        });
    };
    refresh();
    const unsubscribe = playlists.subscribe((change) => {
      if (change.scope === 'all' || change.scope === 'playlists') refresh();
    });
    return () => {
      stale = true;
      unsubscribe();
    };
  }, [notices, playlistPickerOpen, playlists]);

  useEffect(() => {
    if (!queueOpen || queue.entries.length === 0) return;
    let stale = false;
    library
      .getTracksByIds(queue.entries.map((entry) => entry.trackId))
      .then((tracks) => {
        if (!stale) setQueueTracks(new Map(tracks.map((item) => [item.id, item])));
      })
      .catch((error) => {
        if (!stale) {
          setQueueTracks(new Map());
          notices.error(error instanceof Error ? error.message : 'Could not load the queue.');
        }
      });
    return () => {
      stale = true;
    };
  }, [library, notices, queue.entries, queueOpen]);

  const envelope =
    snapshot.trackId && loadedEnv?.forId === snapshot.trackId
      ? loadedEnv.envelope
      : null;

  const playing = snapshot.state === 'playing';
  const loading = snapshot.state === 'loading';
  const errored = snapshot.state === 'error';
  const hasTrack = Boolean(snapshot.trackId);
  const hasQueue = queue.entries.length > 0;
  const availability = transportAvailability(queue);
  const streamSource = track?.source.kind === 'stream' ? track.source : null;
  const offline = streamSource?.offlineUri != null;
  const currentDownload = streamSource
    ? downloadJobs.find((job) => job.id === `audius:${streamSource.providerId}`)
    : undefined;
  const downloadInProgress = currentDownload && ['queued', 'checking', 'downloading'].includes(currentDownload.phase);
  const canDownloadCurrent = Boolean(downloadSupport && streamSource?.downloadable && !offline && !downloadInProgress);
  const duration = snapshot.durationMs ?? 0;
  const progress = duration > 0 ? Math.min(1, snapshot.positionMs / duration) : 0;
  const artSize = isWide
    ? Math.max(180, Math.min(width * 0.34, height - 260, 420))
    : Math.max(148, Math.min(width - theme.space.x4l * 2, height - 620, 340));

  const mmss = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  const downloadCurrentTrack = async () => {
    if (!streamSource) return;
    try {
      // The current row may originate from an older search result, so check
      // the artist's permission again right before queueing the file.
      const freshTrack = await catalog.getTrack(streamSource.providerId);
      if (!freshTrack.downloadable) {
        notices.info('The artist has not enabled a public download for this song.');
        return;
      }
      downloads.add(freshTrack);
      notices.info('Added to Downloads. Keep listening while it saves.');
    } catch (error) {
      notices.error(error instanceof Error ? error.message : 'Could not start this download.');
    }
  };

  const artwork = (
    <Artwork
      uri={track?.artworkUri}
      size={artSize}
      borderRadius={theme.radius.xl}
      transition={200}
    />
  );

  const titles = (
    <View style={[styles.titles, isWide && styles.titlesWide]}>
      <Text
        numberOfLines={2}
        style={[theme.type.title, { color: theme.colors.text }]}>
        {track?.title ?? 'Nothing playing'}
      </Text>
      <Text
        numberOfLines={1}
        style={[theme.type.body, { color: theme.colors.textSecondary }]}>
        {hasTrack ? track?.artist ?? 'Unknown artist' : 'Choose a track from your library'}
        {track?.album ? ` · ${track.album}` : ''}
      </Text>
      {downloadSupport === true && streamSource ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            offline
              ? `${track?.title ?? 'This song'} is available offline`
              : downloadInProgress
                ? `Downloading ${track?.title ?? 'this song'}`
                : streamSource.downloadable
                  ? `Download ${track?.title ?? 'this song'} for offline listening`
                  : `Download unavailable for ${track?.title ?? 'this song'}`
          }
          accessibilityState={{ disabled: !canDownloadCurrent }}
          disabled={!canDownloadCurrent}
          onPress={() => void downloadCurrentTrack()}
          style={({ pressed }) => [
            styles.downloadAction,
            isWide && styles.downloadActionWide,
            {
              opacity: canDownloadCurrent || offline ? (pressed ? 0.72 : 1) : 0.48,
              backgroundColor: pressed ? theme.colors.surfaceActive : theme.colors.surface,
              borderColor: offline ? theme.colors.accent : theme.colors.border,
            },
          ]}>
          {downloadInProgress ? (
            <ActivityIndicator size="small" color={theme.colors.accent} />
          ) : (
            <Ionicons
              name={
                offline
                  ? 'cloud-done-outline'
                  : streamSource.downloadable
                    ? 'download-outline'
                    : 'cloud-outline'
              }
              size={18}
              color={offline ? theme.colors.accent : theme.colors.textSecondary}
            />
          )}
          <Text
            style={[
              theme.type.caption,
              { color: offline ? theme.colors.accent : theme.colors.textSecondary },
            ]}>
            {offline
              ? 'Available offline'
              : downloadInProgress
                ? 'Downloading…'
                : streamSource.downloadable
                  ? 'Download for offline'
                  : 'Download unavailable'}
          </Text>
        </Pressable>
      ) : null}

      {loading || errored ? (
        <View
          accessibilityLiveRegion="polite"
          accessibilityRole={errored ? 'alert' : undefined}
          style={styles.status}>
          {loading ? (
            <ActivityIndicator size="small" color={theme.colors.textSecondary} />
          ) : (
            <Ionicons name="alert-circle" size={16} color={theme.colors.danger} />
          )}
          <Text
            style={[
              theme.type.caption,
              { color: errored ? theme.colors.danger : theme.colors.textSecondary },
            ]}>
            {errored ? 'Playback failed.' : snapshot.buffering ? 'Buffering audio…' : 'Loading track…'}
          </Text>
          {errored ? <Pressable accessibilityRole="button" accessibilityLabel="Retry playback" onPress={() => fire(player.play())}
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}><Text style={{ color: theme.colors.accent }}>Retry</Text></Pressable> : null}
        </View>
      ) : null}
    </View>
  );

  const waveSection = (
    <View
      style={styles.waveWrap}
      onLayout={(event) => setWaveWidth(event.nativeEvent.layout.width)}>
      <WaveformSeekBar
        trackId={queue.entries[queue.currentIndex]?.queueEntryId ?? snapshot.trackId}
        enabled={hasTrack && !loading && !errored && duration > 0}
        peaks={envelope?.peaks ?? null}
        progress={progress}
        positionMs={snapshot.positionMs}
        durationMs={duration}
        width={waveWidth > 0 ? waveWidth : WAVE_FALLBACK_WIDTH}
        onSeek={(fraction) => {
          if (duration > 0) fire(player.seekTo(fraction * duration));
        }}
      />
      <View style={styles.times}>
        <Text style={[theme.type.caption, { color: theme.colors.textTertiary }]}>
          {mmss(snapshot.positionMs)}
        </Text>
        <Text style={[theme.type.caption, { color: theme.colors.textTertiary }]}>
          {duration > 0 ? mmss(duration) : '--:--'}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        {([-10, 10] as const).map(seconds => <Pressable key={seconds} accessibilityRole="button"
          accessibilityLabel={seconds < 0 ? 'Back 10 seconds' : 'Forward 10 seconds'}
          accessibilityState={{ disabled: loading || errored || duration <= 0 }} disabled={loading || errored || duration <= 0}
          onPress={() => fire(player.seekBy(seconds * 1000))}
          style={({ pressed }) => ({ minHeight: 44, minWidth: 88, borderRadius: 12, flexDirection: 'row', gap: 6,
            justifyContent: 'center', alignItems: 'center', opacity: loading || errored || duration <= 0 ? 0.35 : 1,
            backgroundColor: pressed ? theme.colors.surfaceActive : theme.colors.surface })}>
          <Ionicons name={seconds < 0 ? 'play-back-outline' : 'play-forward-outline'} size={18} color={theme.colors.textSecondary} />
          <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>{seconds < 0 ? '−10s' : '+10s'}</Text>
        </Pressable>)}
      </View>
    </View>
  );

  const transport = (
    <View style={styles.transport}>
      <IconBtn
        name={queue.shuffle ? 'shuffle' : 'shuffle-outline'}
        label="Shuffle"
        active={queue.shuffle}
        disabled={!hasQueue}
        size={22}
        onPress={() => fire(player.setShuffle(!queue.shuffle))}
      />
      <IconBtn
        name="play-skip-back"
        label="Previous"
        size={32}
        disabled={!availability.previous}
        onPress={() => fire(player.previous())}
      />
      <PlayPause
        playing={playing}
        loading={loading}
        disabled={!hasTrack}
        onPress={() => fire(player.toggle())}
      />
      <IconBtn
        name="play-skip-forward"
        label="Next"
        size={32}
        disabled={!availability.next}
        onPress={() => fire(player.next())}
      />
      <IconBtn
        name={queue.repeat === 'one' ? 'repeat' : 'repeat-outline'}
        label={`Repeat ${queue.repeat}`}
        active={queue.repeat !== 'off'}
        disabled={!hasQueue}
        size={22}
        onPress={() =>
          fire(
            player.setRepeat(
              queue.repeat === 'off' ? 'all' : queue.repeat === 'all' ? 'one' : 'off',
            ),
          )
        }
      />
    </View>
  );

  // Volume is an output preference, not track state, so it stays usable with
  // nothing loaded.
  const volume = (
    <VolumeControl
      volume={snapshot.volume}
      muted={snapshot.muted}
      onVolumeChange={(value) => player.setVolume(value)}
      onMutedChange={(value) => player.setMuted(value)}
    />
  );

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: theme.colors.bg },
      ]}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: (Platform.OS === 'ios' ? 0 : insets.top) + theme.space.lg,
            paddingBottom:
              (Platform.OS === 'ios' ? 0 : insets.bottom) + theme.space.xxl,
            paddingHorizontal: theme.space.xxl,
          },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close player"
          hitSlop={hitSlop}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={styles.topButton}>
          <Ionicons name="chevron-down" size={28} color={theme.colors.textSecondary} />
        </Pressable>
        <View style={styles.topActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open playback queue"
            accessibilityState={{ disabled: !hasQueue }}
            disabled={!hasQueue}
            hitSlop={hitSlop}
            onPress={() => setQueueOpen(true)}
            style={styles.topButton}>
            <Ionicons
              name="list"
              size={25}
              color={hasQueue ? theme.colors.textSecondary : theme.colors.textTertiary}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              track?.favorite
                ? 'Remove current track from favorites'
                : 'Add current track to favorites'
            }
            accessibilityState={{ disabled: !track, selected: track?.favorite ?? false }}
            disabled={!track}
            hitSlop={hitSlop}
            onPress={async () => {
              if (!track) return;
              try {
                await library.setFavorite(track.id, !track.favorite);
              } catch (error) {
                notices.error(
                  error instanceof Error ? error.message : 'Could not update favorites.',
                );
              }
            }}
            style={styles.topButton}>
            <Ionicons
              name={track?.favorite ? 'heart' : 'heart-outline'}
              size={24}
              color={track?.favorite ? theme.colors.accent : theme.colors.textSecondary}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add current track to playlist"
            accessibilityState={{ disabled: !track }}
            disabled={!track}
            hitSlop={hitSlop}
            onPress={() => setPlaylistPickerOpen(true)}
            style={styles.topButton}>
            <Ionicons
              name="add-circle-outline"
              size={26}
              color={track ? theme.colors.textSecondary : theme.colors.textTertiary}
            />
          </Pressable>
        </View>
        </View>

        {isWide ? (
          <View style={styles.wideRow}>
            <View style={styles.wideArtCol}>{artwork}</View>
            <View style={styles.wideMainCol}>
              {titles}
              {waveSection}
              {transport}
              {volume}
              <UpNext queue={queue} onPress={() => setQueueOpen(true)} />
            </View>
          </View>
        ) : (
          <>
            <View style={styles.artWrap}>{artwork}</View>
            {titles}
            {waveSection}
            {transport}
            <View style={styles.phoneVolume}>{volume}</View>
            <UpNext queue={queue} onPress={() => setQueueOpen(true)} />
          </>
        )}
      </ScrollView>

      <Modal
        visible={queueOpen}
        transparent
        animationType={reducedMotion ? 'none' : 'fade'}
        onRequestClose={() => setQueueOpen(false)}>
        <View
          accessibilityViewIsModal
          style={[styles.pickerScrim, { backgroundColor: theme.colors.scrim }]}>
          <View
            style={[
              styles.pickerCard,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: theme.radius.lg,
                borderCurve: 'continuous',
                padding: theme.space.xl,
              },
            ]}>
            <Text style={[theme.type.heading, { color: theme.colors.text }]}>Up next</Text>
            <FlatList
              data={queue.entries}
              keyExtractor={(entry) => entry.queueEntryId}
              style={styles.pickerList}
              renderItem={({ item, index }) => {
                const queuedTrack = queueTracks.get(item.trackId);
                const active = index === queue.currentIndex;
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${active ? 'Now playing' : 'Play'} ${queuedTrack?.title ?? 'queued track'}`}
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      fire(player.skipTo(index).then(() => player.play()));
                      setQueueOpen(false);
                    }}
                    style={({ pressed }) => [
                      styles.pickerRow,
                      {
                        backgroundColor:
                          pressed || active ? theme.colors.surfaceActive : 'transparent',
                        borderRadius: theme.radius.sm,
                        borderCurve: 'continuous',
                        padding: theme.space.sm,
                      },
                    ]}>
                    <Artwork
                      uri={queuedTrack?.artworkUri}
                      recyclingKey={item.queueEntryId}
                      size={42}
                      borderRadius={theme.radius.xs}
                    />
                    <View style={styles.pickerCopy}>
                      <Text
                        numberOfLines={1}
                        style={[
                          theme.type.bodyStrong,
                          { color: active ? theme.colors.accent : theme.colors.text },
                        ]}>
                        {queuedTrack?.title ?? 'Unknown track'}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
                        {queuedTrack?.artist ?? 'Unknown artist'}
                      </Text>
                    </View>
                  </Pressable>
                );
              }}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close queue"
              onPress={() => setQueueOpen(false)}
              style={[styles.pickerDone, { paddingHorizontal: theme.space.md }]}>
              <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={playlistPickerOpen}
        transparent
        animationType={reducedMotion ? 'none' : 'fade'}
        onRequestClose={() => setPlaylistPickerOpen(false)}>
        <View
          accessibilityViewIsModal
          style={[styles.pickerScrim, { backgroundColor: theme.colors.scrim }]}>
          <View
            style={[
              styles.pickerCard,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: theme.radius.lg,
                borderCurve: 'continuous',
                padding: theme.space.xl,
              },
            ]}>
            <Text style={[theme.type.heading, { color: theme.colors.text }]}>Add to playlist</Text>
            <FlatList
              data={playlistItems}
              keyExtractor={(item) => item.id}
              style={styles.pickerList}
              ListEmptyComponent={
                <Text style={[theme.type.sub, { color: theme.colors.textSecondary }]}>
                  Create a playlist from the Playlists tab first.
                </Text>
              }
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  onPress={async () => {
                    if (!track) return;
                    try {
                      await playlists.addTracks(item.id, [track.id]);
                      setPlaylistPickerOpen(false);
                      notices.success(`Added to "${item.name}".`);
                    } catch (error) {
                      notices.error(
                        error instanceof Error ? error.message : 'Could not update playlist.',
                      );
                    }
                  }}
                  style={({ pressed }) => [
                    styles.pickerRow,
                    {
                      backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent',
                      borderRadius: theme.radius.sm,
                      borderCurve: 'continuous',
                      padding: theme.space.md,
                    },
                  ]}>
                  <Ionicons name="musical-notes" size={20} color={theme.colors.accent} />
                  <View style={styles.pickerCopy}>
                    <Text style={[theme.type.bodyStrong, { color: theme.colors.text }]}>
                      {item.name}
                    </Text>
                    <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
                      {item.entryCount} {item.entryCount === 1 ? 'track' : 'tracks'}
                    </Text>
                  </View>
                </Pressable>
              )}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => setPlaylistPickerOpen(false)}
              style={[styles.pickerDone, { paddingHorizontal: theme.space.md }]}>
              <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function IconBtn({
  name,
  label,
  onPress,
  size,
  active,
  disabled,
}: {
  name: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  size: number;
  active?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      hitSlop={hitSlop}
      onPress={onPress}
      style={styles.iconButton}>
      <Ionicons
        name={name}
        size={size}
        color={
          disabled
            ? theme.colors.textTertiary
            : active
              ? theme.colors.accent
              : theme.colors.text
        }
      />
    </Pressable>
  );
}

function PlayPause({
  playing,
  loading,
  disabled,
  onPress,
}: {
  playing: boolean;
  loading: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  // Loading is not "off": the control stays put and swaps to a spinner so the
  // row does not resize under the user's finger mid-load.
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={loading ? 'Loading track' : playing ? 'Pause' : 'Play'}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.playPause,
        {
          backgroundColor: disabled
            ? theme.colors.surfaceActive
            : pressed
              ? theme.colors.accentPressed
              : theme.colors.accent,
        },
      ]}>
      {loading ? (
        <ActivityIndicator color={theme.colors.onAccent} />
      ) : (
        <Ionicons
          name={playing ? 'pause' : 'play'}
          size={34}
          color={disabled ? theme.colors.textTertiary : theme.colors.onAccent}
          style={playing ? undefined : styles.playGlyph}
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flexGrow: 1, gap: 16 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between' },
  topActions: { flexDirection: 'row', alignItems: 'center' },
  topButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  artWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  wideRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 40 },
  wideArtCol: { alignItems: 'center', justifyContent: 'center' },
  wideMainCol: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 24 },
  titles: { alignItems: 'center', gap: 4 },
  titlesWide: { alignItems: 'flex-start' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  downloadAction: {
    alignSelf: 'center',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  downloadActionWide: { alignSelf: 'flex-start' },
  waveWrap: { width: '100%', gap: 4 },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  transport: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  phoneVolume: { marginTop: 4 },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playPause: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playGlyph: { marginLeft: 3 },
  pickerScrim: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  pickerCard: { width: '100%', maxWidth: 440, maxHeight: '70%', gap: 16 },
  pickerList: { flexGrow: 0 },
  pickerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pickerCopy: { flex: 1, minWidth: 0 },
  pickerDone: { alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center' },
});
