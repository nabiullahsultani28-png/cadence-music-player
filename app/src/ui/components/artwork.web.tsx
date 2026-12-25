import { useEffect, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { View } from 'react-native';
import { toPlayableUrl } from '@/platform/desktop/bridge';
import { resolvePlayableUri } from '@/platform/playable-uri';
import { useTheme } from '../theme-context';

/** CORS images remain usable under the SQLite cross-origin isolation policy. */
export function Artwork({ uri, size, borderRadius }: {
  uri: string | null | undefined; size: number; borderRadius: number; recyclingKey?: string; transition?: number;
}) {
  const theme = useTheme();
  const [resolved, setResolved] = useState<{ uri: string; url: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!uri?.startsWith('cadence-file:')) return;
    let stale = false;
    void resolvePlayableUri(uri).then((url) => { if (!stale) setResolved({ uri, url }); }).catch(() => undefined);
    return () => { stale = true; };
  }, [uri]);
  const source = uri?.startsWith('cadence-file:') ? resolved?.uri === uri ? resolved.url : null : toPlayableUrl(uri);
  return <View accessible={false} style={{ width: size, height: size, borderRadius, overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surfaceActive }}>
    {source && source !== failed ? <img alt="" src={source} crossOrigin="anonymous" onError={() => setFailed(source)}
      style={{ width: size, height: size, objectFit: 'cover', display: 'block' }} /> :
      <Ionicons name="musical-note" size={Math.max(18, Math.round(size * 0.36))} color={theme.colors.textTertiary} />}
  </View>;
}
