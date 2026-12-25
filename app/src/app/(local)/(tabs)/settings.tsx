import { useEffect, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import { Link, useRouter } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth';
import { Screen } from '@/ui/components/screen';
import { useNotices, useTheme } from '@/ui';
import { useServices } from '@/services/services-context';
import { useDesktopLibrary } from '@/features/library/use-desktop-library';
import { APP_NAME } from '@/core/branding';
import { hitSlop } from '@/ui/tokens';
import { desktopBridge } from '@/platform';

export default function SettingsScreen() {
  const theme = useTheme();
  const auth = useAuth();
  const router = useRouter();
  const notices = useNotices();
  const { library } = useServices();
  const desktop = useDesktopLibrary();
  const [trackCount, setTrackCount] = useState<number | null>(null);
  const [trackCountError, setTrackCountError] = useState(false);

  const openAccount = () => {
    if (Platform.OS === 'web') {
      const location = (
        globalThis as typeof globalThis & {
          location?: { assign?: (url: string) => void };
        }
      ).location;
      if (location?.assign) {
        // /account has popup-compatible document headers. Expo Router links
        // are client-side on web, so use a document navigation to apply them.
        location.assign('/account');
        return;
      }
    }
    router.push('/account' as never);
  };

  useEffect(() => {
    let stale = false;
    let generation = 0;
    const refresh = () => {
      const currentGeneration = ++generation;
      library
        .getTrackCount()
        .then((count) => {
          if (!stale && generation === currentGeneration) {
            setTrackCount(count);
            setTrackCountError(false);
          }
        })
        .catch(() => {
          if (!stale && generation === currentGeneration) {
            setTrackCount(null);
            setTrackCountError(true);
          }
        });
    };
    refresh();
    const unsubscribe = library.subscribe((change) => {
      if (change.scope === 'all' || change.scope === 'tracks') refresh();
    });
    return () => {
      stale = true;
      generation += 1;
      unsubscribe();
    };
  }, [library]);

  return (
    <Screen title="Settings" subtitle="Cadence keeps your library on this device.">
      <SettingsGroup theme={theme} title="Account">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open account settings"
          onPress={openAccount}
          style={({ pressed }) => [
            styles.accountRow,
            {
              backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent',
              paddingHorizontal: theme.space.lg,
              paddingVertical: theme.space.md,
            },
          ]}>
          <View
            style={[
              styles.accountIcon,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: theme.radius.pill,
                borderCurve: 'continuous',
              },
            ]}>
            <Ionicons
              name={auth.user ? 'person' : 'person-outline'}
              size={20}
              color={theme.colors.accent}
            />
          </View>
          <View style={styles.accountCopy}>
            <Text style={[theme.type.bodyStrong, { color: theme.colors.text }]}> 
              {auth.user ? auth.user.displayName || 'Cadence account' : 'Sign in to Cadence'}
            </Text>
            <Text numberOfLines={1} style={[theme.type.caption, { color: theme.colors.textSecondary }]}> 
              {auth.user?.email ??
                (auth.status === 'initializing'
                  ? 'Checking account…'
                  : auth.status === 'unavailable'
                    ? 'Account setup required'
                    : 'Your local library works without an account')}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.colors.textTertiary} />
        </Pressable>
      </SettingsGroup>

      <SettingsGroup theme={theme} title="Library">
        <SettingsRow
          theme={theme}
          label="Tracks in library"
          value={trackCountError ? 'Unavailable' : trackCount === null ? '…' : String(trackCount)}
        />
      </SettingsGroup>

      {desktop.available ? (
        <SettingsGroup theme={theme} title="Music folders">
          {desktop.roots.length === 0 ? (
            <View style={{ paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md }}>
              <Text style={[theme.type.sub, { color: theme.colors.textSecondary }]}>
                No folders added. Cadence reads music where it already lives and never
                moves or copies the files in a folder.
              </Text>
            </View>
          ) : (
            desktop.roots.map((root) => (
              <View
                key={root}
                style={[
                  styles.row,
                  { paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md },
                ]}>
                <Text
                  numberOfLines={1}
                  style={[theme.type.body, { color: theme.colors.text, flex: 1 }]}>
                  {displayPath(root)}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${displayPath(root)} from the library`}
                  hitSlop={hitSlop}
                  style={styles.inlineAction}
                  onPress={() => {
                    void desktop.removeFolder(root).then((error) => {
                      if (error) notices.error(error);
                    });
                  }}>
                  <Text style={[theme.type.sub, { color: theme.colors.danger }]}>Remove</Text>
                </Pressable>
              </View>
            ))
          )}
          <View
            style={[
              styles.row,
              { paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md },
            ]}>
            <Pressable
              accessibilityRole="button"
              hitSlop={hitSlop}
              style={styles.inlineAction}
              onPress={() => {
                void desktop.addFolder().then((error) => {
                  if (error) notices.error(error);
                });
              }}>
              <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}>
                Add folder…
              </Text>
            </Pressable>
            {desktop.roots.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={hitSlop}
                style={styles.inlineAction}
                onPress={() => {
                  void desktop.rescan().then((error) => {
                    if (error) notices.error(error);
                  });
                }}>
                <Text style={[theme.type.subStrong, { color: theme.colors.accent }]}>
                  Rescan
                </Text>
              </Pressable>
            ) : null}
          </View>
        </SettingsGroup>
      ) : null}

      <SettingsGroup theme={theme} title="Appearance">
        <SettingsRow
          theme={theme}
          label="Theme"
          value="Follows system"
        />
      </SettingsGroup>

      <SettingsGroup theme={theme} title="Privacy">
        <SettingsRow theme={theme} label="Music library" value="Stored on this device" />
        <SettingsRow theme={theme} label="Audio uploads" value="Off" />
        <SettingsRow
          theme={theme}
          label="Cloud sync"
          value={auth.user ? 'Account connected; sync off' : 'Not enabled'}
        />
        <SettingsRow theme={theme} label="Microphone access" value="Not requested" />
      </SettingsGroup>

      <SettingsGroup theme={theme} title="About">
        <SettingsRow theme={theme} label="App" value={APP_NAME} />
        <SettingsRow
          theme={theme}
          label="Version"
          value={desktopBridge()?.appVersion ?? Constants.expoConfig?.version ?? '1.1.0'}
        />
        <SettingsRow
          theme={theme}
          label="Platform"
          value={
            Platform.OS === 'ios'
              ? 'iOS'
              : Platform.OS === 'android'
                ? 'Android'
                : desktop.available
                  ? 'Desktop'
                  : 'Web'
          }
        />
      </SettingsGroup>

      {__DEV__ ? (
        <View style={{ marginTop: theme.space.lg }}>
          <Link href="/spike">
            <Text style={[theme.type.sub, { color: theme.colors.accent }]}>
              Playback diagnostics →
            </Text>
          </Link>
        </View>
      ) : null}
    </Screen>
  );
}

function SettingsGroup({
  theme,
  title,
  children,
}: {
  theme: ReturnType<typeof useTheme>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={{ marginBottom: theme.space.xl }}>
      <Text
        style={[
          theme.type.micro,
          {
            color: theme.colors.textTertiary,
            marginBottom: theme.space.sm,
            marginLeft: theme.space.xs,
            textTransform: 'uppercase',
          },
        ]}>
        {title}
      </Text>
      <View
        style={[
          styles.group,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.md,
            borderCurve: 'continuous',
          },
        ]}>
        {children}
      </View>
    </View>
  );
}

function SettingsRow({
  theme,
  label,
  value,
}: {
  theme: ReturnType<typeof useTheme>;
  label: string;
  value: string;
}) {
  return (
    <View style={[styles.row, { paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md }]}>
      <Text style={[theme.type.body, { color: theme.colors.text }]}>{label}</Text>
      <Text style={[theme.type.body, { color: theme.colors.textSecondary }]}>{value}</Text>
    </View>
  );
}

/** Library roots are stored as file:// URLs; users think in OS paths. */
function displayPath(fileUri: string): string {
  try {
    const withoutScheme = decodeURIComponent(fileUri.replace(/^file:\/\//, ''));
    const trimmed = withoutScheme.replace(/\/+$/, '');
    // "/C:/Users/..." is a URL artifact on Windows; show a real drive path.
    const windowsPath = trimmed.replace(/^\/([A-Za-z]:)/, '$1');
    return windowsPath.includes(':') ? windowsPath.replace(/\//g, '\\') : windowsPath;
  } catch {
    return fileUri;
  }
}

const styles = StyleSheet.create({
  group: { borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  accountRow: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  accountIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  accountCopy: { flex: 1, minWidth: 0 },
  inlineAction: { minHeight: 44, justifyContent: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
