import { memo } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Track } from '@/core/types';
import { useTheme } from '@/ui';
import { Artwork } from '@/ui/components/artwork';

interface TrackRowProps {
  track: Track;
  active: boolean;
  onPress: () => void;
  onToggleFavorite?: () => void;
}

export const TrackRow = memo(function TrackRow({
  track,
  active,
  onPress,
  onToggleFavorite,
}: TrackRowProps) {
  const theme = useTheme();

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Play ${track.title}`}
        accessibilityState={{ selected: active }}
        onPress={onPress}
        style={({ pressed }) => [
          styles.row,
          {
            backgroundColor: pressed
              ? theme.colors.surfaceActive
              : active
                ? theme.colors.surface
                : 'transparent',
            borderRadius: theme.radius.sm,
            paddingLeft: theme.space.sm,
          },
        ]}>
        <Artwork
          uri={track.artworkUri}
          size={48}
          borderRadius={theme.radius.xs}
          recyclingKey={track.id}
        />
        <View style={styles.titles}>
          <Text
            numberOfLines={1}
            style={[
              theme.type.bodyStrong,
              { color: active ? theme.colors.accent : theme.colors.text },
            ]}>
            {track.title}
          </Text>
          <Text
            numberOfLines={1}
            style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
            {track.artist ?? 'Unknown artist'}
            {track.album ? ` · ${track.album}` : ''}
            {track.source.kind === 'stream' ? track.source.offlineUri ? ' · Offline' : ' · Audius' : ''}
          </Text>
        </View>
        {track.durationMs ? (
          <Text style={[theme.type.caption, { color: theme.colors.textTertiary }]}>
            {formatDuration(track.durationMs)}
          </Text>
        ) : null}
      </Pressable>
      {onToggleFavorite ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${track.favorite ? 'Remove' : 'Add'} ${track.title} ${track.favorite ? 'from' : 'to'} favorites`}
          accessibilityState={{ selected: track.favorite }}
          onPress={onToggleFavorite}
          style={({ pressed }) => [
            styles.favorite,
            { backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent' },
          ]}>
          <Ionicons
            name={track.favorite ? 'heart' : 'heart-outline'}
            size={20}
            color={track.favorite ? theme.colors.accent : theme.colors.textTertiary}
          />
        </Pressable>
      ) : null}
    </View>
  );
});

function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  container: { flexDirection: 'row', alignItems: 'center' },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  titles: { flex: 1, gap: 1 },
  favorite: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
