import { Tabs, useRouter, useSegments } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { useIsWide, useReducedMotion, useTheme } from '@/ui';
import { BottomTabBar } from '@/ui/components/tab-bar';
import { Sidebar } from '@/ui/components/sidebar';
import { MiniPlayer } from '@/features/player/mini-player';
import { useDownloadSupport } from '@/platform/use-download-support';

/**
 * Adaptive shell: bottom tab bar on phones, persistent sidebar on iPad/Mac.
 * Navigation state lives in expo-router's Tabs either way — the two shells
 * are just different chrome around the same route group.
 */
export default function TabsLayout() {
  const theme = useTheme();
  const isWide = useIsWide();
  const reducedMotion = useReducedMotion();
  const router = useRouter();
  const segments = useSegments();
  const downloads = useDownloadSupport();

  // Last segment inside (tabs); the group itself means the index route.
  const last = segments[segments.length - 1];
  const activeRoute = !last || last === '(tabs)' ? 'index' : last;

  const navigate = (name: string) => {
    router.navigate(
      name === 'index' ? '/' : (`/${name}` as never),
    );
  };

  return (
    <View style={[styles.row, { backgroundColor: theme.colors.bg }]}>
      {isWide && <Sidebar activeRoute={activeRoute} onNavigate={navigate} />}
      <View style={styles.content}>
        <Tabs
          screenOptions={{ headerShown: false, animation: reducedMotion ? 'none' : 'shift' }}
          tabBar={() =>
            isWide ? (
              <MiniPlayer />
            ) : (
              <>
                <MiniPlayer />
                <BottomTabBar activeRoute={activeRoute} onNavigate={navigate} />
              </>
            )
          }>
          <Tabs.Screen name="index" />
          <Tabs.Screen name="search" />
          <Tabs.Screen name="downloads" options={{ href: downloads ? '/downloads' : null }} />
          <Tabs.Screen name="playlists" />
          <Tabs.Screen name="settings" />
        </Tabs>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row' },
  content: { flex: 1 },
});
