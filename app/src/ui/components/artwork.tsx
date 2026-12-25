import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { toPlayableUrl } from '@/platform';
import { resolvePlayableUri } from '@/platform/playable-uri';

import { useTheme } from '../theme-context';

interface ArtworkProps {
  uri: string | null | undefined;
  size: number;
  borderRadius: number;
  recyclingKey?: string;
  transition?: number;
}

/** Consistent artwork surface with a real fallback instead of an empty box. */
export function Artwork({
  uri,
  size,
  borderRadius,
  recyclingKey,
  transition,
}: ArtworkProps) {
  const theme = useTheme();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  // Single choke point for artwork URIs: on desktop the stored file:// path is
  // served through the shell's loopback route instead.
  const [resolved, setResolved] = useState<{ uri: string; url: string } | null>(null);
  useEffect(() => {
    if (!uri?.startsWith('cadence-file:')) return;
    let stale = false;
    void resolvePlayableUri(uri).then((url) => { if (!stale) setResolved({ uri, url }); }).catch(() => undefined);
    return () => { stale = true; };
  }, [uri]);
  const source = uri?.startsWith('cadence-file:')
    ? resolved?.uri === uri ? resolved.url : null : toPlayableUrl(uri);
  const showImage = Boolean(source && failedUri !== source);

  return (
    <View
      accessible={false}
      style={{
        width: size,
        height: size,
        borderRadius,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.surfaceActive,
      }}>
      {showImage ? (
        <Image
          source={source}
          recyclingKey={recyclingKey}
          contentFit="cover"
          transition={transition}
          onError={() => setFailedUri(source)}
          style={{ width: size, height: size }}
        />
      ) : (
        <Ionicons
          name="musical-note"
          size={Math.max(18, Math.round(size * 0.36))}
          color={theme.colors.textTertiary}
        />
      )}
    </View>
  );
}
