import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { transportAvailability } from '@/playback/queue';
import { WaveformSeekBar } from '@/ui/components/waveform-seekbar';
import { UpNext } from './up-next';
import { useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import { hitSlop } from '@/ui/tokens';
import { useIsWide, useMotion, useTheme } from '@/ui';
import { Artwork } from '@/ui/components/artwork';
import { VolumeControl } from '@/ui/components/volume-control';
import { useServices } from '@/services/services-context';
import { useCurrentTrack, useFirePlayerCommand, usePlayerSnapshot, usePlayerQueue } from './hooks';

/**
 * Docked mini-player — above the tab bar on phones, the only persistent chrome
 * on wide windows. On phone it stays a compact two-control strip; wide windows
 * have the room for a real utility bar, so it becomes three balanced zones:
 * identity, transport, output.
 */
export function MiniPlayer() {
  const theme = useTheme();
  const isWide = useIsWide();
  const { width } = useWindowDimensions();
  // The 768px shell breakpoint also adds a 264px sidebar. At that exact
  // breakpoint the content column is too narrow for three useful zones, so
  // keep the compact player until the window can fit every control unclipped.
  const showUtilityPlayer = isWide && width >= 900;
  const motion = useMotion();
  const router = useRouter();
  const { player } = useServices();
  const snapshot = usePlayerSnapshot();
  const queue = usePlayerQueue();
  const availability = transportAvailability(queue);
  const [seekWidth, setSeekWidth] = useState(280);
  const track = useCurrentTrack();
  const fire = useFirePlayerCommand();

  if (!snapshot.trackId) return null;

  const playing = snapshot.state === 'playing';
  const loading = snapshot.state === 'loading';
  const errored = snapshot.state === 'error';
  const progress =
    snapshot.durationMs && snapshot.durationMs > 0
      ? Math.min(1, snapshot.positionMs / snapshot.durationMs)
      : 0;

  const identity = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Now playing: ${track?.title ?? 'track'}. Open player.`}
      onPress={() => router.push('/player')}
      style={[styles.identity, showUtilityPlayer && styles.identityWide]}>
      <Artwork uri={track?.artworkUri} size={44} borderRadius={theme.radius.xs} />
      <View style={styles.titles}>
        <Text
          numberOfLines={1}
          style={[theme.type.subStrong, { color: theme.colors.text }]}>
          {track?.title ?? 'Unknown track'}
        </Text>
        <Text
          numberOfLines={1}
          style={[
            theme.type.caption,
            { color: errored ? theme.colors.danger : theme.colors.textSecondary },
          ]}>
          {errored ? 'Playback failed · Retry' : loading ? snapshot.buffering ? 'Buffering audio…' : 'Loading track…' : track?.artist ?? 'Unknown artist'}
        </Text>
      </View>
    </Pressable>
  );

  const playButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={errored ? 'Retry playback' : loading ? 'Loading track' : playing ? 'Pause' : 'Play'}
      accessibilityState={{ busy: loading, disabled: loading }}
      disabled={loading}
      hitSlop={hitSlop}
      onPress={() => fire(player.toggle())}
      style={({ pressed }) => [
        styles.control,
        {
          backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent',
          borderRadius: theme.radius.sm,
          borderCurve: 'continuous',
        },
      ]}>
      {loading ? (
        <ActivityIndicator size="small" color={theme.colors.textSecondary} />
      ) : (
        <Ionicons name={playing ? 'pause' : 'play'} size={26} color={theme.colors.text} />
      )}
    </Pressable>
  );

  const nextButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Next track"
      accessibilityState={{ disabled: !availability.next }}
      disabled={!availability.next}
      hitSlop={hitSlop}
      onPress={() => fire(player.next())}
      style={({ pressed }) => [
        styles.control,
        {
          backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent',
          borderRadius: theme.radius.sm,
          borderCurve: 'continuous',
        },
      ]}>
      <Ionicons name="play-skip-forward" size={22} color={availability.next ? theme.colors.text : theme.colors.textTertiary} />
    </Pressable>
  );

  return (
    <Animated.View
      entering={FadeInDown.duration(motion.duration.fast)}
      exiting={FadeOutDown.duration(motion.duration.fast)}
      style={[
        styles.bar,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.md,
          borderCurve: 'continuous',
          marginHorizontal: theme.space.sm,
          marginBottom: theme.space.xs,
          paddingHorizontal: showUtilityPlayer ? theme.space.md : 0,
          flexDirection: showUtilityPlayer ? 'column' : 'row',
        },
      ]}>
      {showUtilityPlayer ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', width: '100%', gap: 8 }}>
          <View style={styles.zone}>{identity}</View>
          <View style={styles.transport}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous track"
              accessibilityState={{ disabled: !availability.previous }}
              disabled={!availability.previous}
              hitSlop={hitSlop}
              onPress={() => fire(player.previous())}
              style={({ pressed }) => [
                styles.control,
                {
                  backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent',
                  borderRadius: theme.radius.sm,
                  borderCurve: 'continuous',
                },
              ]}>
              <Ionicons name="play-skip-back" size={22} color={theme.colors.text} />
            </Pressable>
            {playButton}
            {nextButton}
          </View>
          <View style={[styles.zone, styles.zoneEnd]}>
            <VolumeControl
              variant="bar"
              volume={snapshot.volume}
              muted={snapshot.muted}
              onVolumeChange={(value) => player.setVolume(value)}
              onMutedChange={(value) => player.setMuted(value)}
            />
          </View>
          </View>
          <View style={{ width: '100%', paddingBottom: 8 }} onLayout={event => setSeekWidth(event.nativeEvent.layout.width)}>
            <WaveformSeekBar compact trackId={queue.entries[queue.currentIndex]?.queueEntryId} enabled={!loading && !errored}
              width={seekWidth} peaks={null} progress={progress} durationMs={snapshot.durationMs ?? 0} positionMs={snapshot.positionMs}
              onSeek={fraction => fire(player.seekTo(fraction * (snapshot.durationMs ?? 0)))} />
            <UpNext queue={queue} onPress={() => router.push('/player?queue=1')} />
          </View>
        </>
      ) : (
        <>
          {identity}
          {playButton}
          {nextButton}
        </>
      )}

      {!showUtilityPlayer ? <View
        style={[
          styles.progress,
          {
            pointerEvents: 'none',
            backgroundColor: theme.colors.accent,
            width: `${progress * 100}%`,
            borderBottomLeftRadius: theme.radius.md,
          },
        ]}
      /> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    gap: 8,
  },
  // Equal flex on the outer zones is what keeps the transport optically
  // centred; letting identity take all the slack pushes it off-centre and
  // squeezes the volume control until it clips.
  zone: { flex: 1, minWidth: 0 },
  zoneEnd: { alignItems: 'flex-end' },
  identity: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 8,
    minHeight: 44,
  },
  // Fills its zone rather than shrinking to content: with flex:0 the inner
  // title column has no basis to expand into and the text collapses.
  identityWide: { paddingLeft: 0 },
  titles: { flex: 1, minWidth: 0, gap: 1 },
  transport: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  control: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progress: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    height: 2,
  },
});
