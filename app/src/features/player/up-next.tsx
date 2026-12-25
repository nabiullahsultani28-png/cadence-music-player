import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { QueueSnapshot } from '@/core/types';
import { nextIndex } from '@/playback/queue';
import { useServices } from '@/services/services-context';
import { useTheme } from '@/ui';

export function UpNext({ queue, onPress }: { queue: QueueSnapshot; onPress: () => void }) {
  const theme = useTheme(); const { library } = useServices();
  const next = nextIndex(queue), id = next === null ? null : queue.entries[next]?.trackId;
  const [loaded, setLoaded] = useState<{ id: string; title: string } | null>(null);
  useEffect(() => {
    if (!id) return;
    let stale = false, generation = 0;
    const refresh = () => {
      const current = ++generation;
      void library.getTrack(id).then(track => {
        if (!stale && current === generation) setLoaded({ id, title: track?.title ?? 'Unavailable song' });
      }).catch(() => { if (!stale && current === generation) setLoaded({ id, title: 'Queued song' }); });
    };
    refresh();
    const stop = library.subscribe(change => {
      if (change.scope === 'all' || (change.scope === 'tracks' && (change.trackIds === null || change.trackIds.includes(id)))) refresh();
    });
    return () => { stale = true; stop(); };
  }, [id, library]);
  if (!queue.entries.length) return null;
  const title = id ? loaded?.id === id ? loaded.title : 'Loading next song…' : 'End of queue';
  return <Pressable accessibilityRole="button" accessibilityLabel={`Open queue. ${id ? 'Up next: ' : ''}${title}. Song ${queue.currentIndex + 1} of ${queue.entries.length}`}
    onPress={onPress} style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12,
      flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: pressed ? theme.colors.surfaceActive : theme.colors.surface })}>
    <Ionicons name="list-outline" size={20} color={theme.colors.textSecondary} />
    <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
      {id ? `Up next · ${title}` : title}</Text></View>
    <Text style={[theme.type.micro, { color: theme.colors.textTertiary }]}>{queue.currentIndex + 1} / {queue.entries.length}</Text>
  </Pressable>;
}
