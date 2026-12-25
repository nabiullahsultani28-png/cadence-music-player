import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, Text, View } from 'react-native';
import type { CatalogTrack } from '@/core/types';
import { useTheme } from '@/ui';
import { Artwork } from '@/ui/components/artwork';
import { useDownloadSupport } from '@/platform/use-download-support';

export function CatalogRow({ track, active, saved, offline, canQueue = false, onPlay, onSave, onDownload, onQueue }: {
  track: CatalogTrack; active: boolean; saved: boolean; offline: boolean;
  canQueue?: boolean; onPlay: () => void; onSave: () => void; onDownload: () => void; onQueue?: () => void;
}) {
  const theme = useTheme();
  const downloads = useDownloadSupport();
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 8,
    paddingHorizontal: 8, borderRadius: 12, backgroundColor: active ? theme.colors.surfaceActive : 'transparent' }}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Play ${track.title} by ${track.artist}`}
      onPress={onPlay} style={{ flex: 1, minWidth: 0, flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 56 }}>
      <Artwork uri={track.artworkUri} size={52} borderRadius={8} recyclingKey={track.providerId} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text numberOfLines={1} style={[theme.type.subStrong, { color: active ? theme.colors.accent : theme.colors.text }]}>{track.title}</Text>
        <Text numberOfLines={1} style={[theme.type.caption, { color: theme.colors.textSecondary }]}>{track.artist}</Text>
        <Text numberOfLines={1} style={[theme.type.micro, { color: theme.colors.textTertiary }]}>
          {offline ? 'Available offline' : track.genre || 'Audius'} · {Math.floor(track.durationMs / 60000)}:{String(Math.floor(track.durationMs / 1000) % 60).padStart(2, '0')}
        </Text>
      </View>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={saved ? `${track.title} saved in library` : `Save ${track.title} to library`}
      accessibilityState={{ disabled: saved }} disabled={saved} onPress={onSave}
      style={{ width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={saved ? 'checkmark-circle' : 'add-circle-outline'} size={23} color={saved ? theme.colors.accent : theme.colors.textSecondary} />
    </Pressable>
    {downloads ? <Pressable accessibilityRole="button" accessibilityLabel={offline ? `${track.title} is available offline` :
      track.downloadable ? `Download ${track.title} for offline listening` : `Download unavailable for ${track.title}`}
      accessibilityState={{ disabled: !track.downloadable || offline }} disabled={!track.downloadable || offline} onPress={onDownload}
      style={{ width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={offline ? 'cloud-done-outline' : track.downloadable ? 'download-outline' : 'cloud-outline'} size={22}
        color={offline ? theme.colors.accent : track.downloadable ? theme.colors.textSecondary : theme.colors.textTertiary} />
    </Pressable> : null}
    {canQueue && onQueue ? <Pressable accessibilityRole="button" accessibilityLabel={`Play ${track.title} next`}
      accessibilityHint="Adds this song immediately after the current song in Up next."
      onPress={onQueue} style={{ width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="play-skip-forward-outline" size={21} color={theme.colors.textSecondary} />
    </Pressable> : null}
  </View>;
}
