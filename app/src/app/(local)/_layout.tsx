import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';

import { resetLibraryDatabase } from '@/data';
import { DesktopIntegration } from '@/features/desktop/desktop-integration';
import { createServices } from '@/services/create-services';
import { ServicesProvider, type Services } from '@/services/services-context';
import { useTheme } from '@/ui';

const BOOT_TIMEOUT_MS = 20_000;
const BOOT_TIMEOUT_MESSAGE = 'Startup timed out while opening the local library.';

function isRecoverableDatabaseCorruption(message: string): boolean {
  return /file is not a database|database disk image is malformed|SQLITE_(?:CORRUPT|NOTADB)|error code (?:11|26)\b/i.test(
    message,
  );
}

/**
 * Local audio/database services live below this route group so account pages
 * remain reachable even if SQLite or playback initialization fails.
 */
export default function LocalLayout() {
  const theme = useTheme();
  const [services, setServices] = useState<Services | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    let unmounted = false;
    let timedOut = false;
    let dispose: (() => void) | null = null;
    const timeout = setTimeout(() => {
      timedOut = true;
      if (!unmounted) setBootError(BOOT_TIMEOUT_MESSAGE);
    }, BOOT_TIMEOUT_MS);

    void createServices()
      .then((created) => {
        if (unmounted || timedOut) {
          created.dispose();
          return;
        }
        dispose = created.dispose;
        setServices(created.services);
      })
      .catch((error: unknown) => {
        if (!unmounted && !timedOut) {
          setBootError(error instanceof Error ? error.message : String(error));
        }
      })
      .finally(() => clearTimeout(timeout));

    return () => {
      unmounted = true;
      clearTimeout(timeout);
      dispose?.();
    };
  }, [bootAttempt]);

  if (bootError) {
    return (
      <View
        accessibilityLiveRegion="assertive"
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.colors.bg,
          padding: theme.space.x3l,
        }}>
        <Text style={[theme.type.bodyStrong, { color: theme.colors.danger }]}>Failed to start</Text>
        <Text
          style={[
            theme.type.sub,
            { color: theme.colors.textSecondary, textAlign: 'center' },
          ]}>
          Cadence could not open your local library. Your audio files were not changed.
        </Text>
        {__DEV__ ? (
          <Text
            selectable
            style={[
              theme.type.caption,
              {
                color: theme.colors.textTertiary,
                textAlign: 'center',
                marginTop: theme.space.sm,
              },
            ]}>
            {bootError}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            if (bootError === BOOT_TIMEOUT_MESSAGE && Platform.OS === 'web') {
              (globalThis as { location?: { reload: () => void } }).location?.reload();
              return;
            }
            setBootError(null);
            setConfirmReset(false);
            setBootAttempt((attempt) => attempt + 1);
          }}
          style={({ pressed }) => ({
            marginTop: theme.space.xl,
            backgroundColor: pressed ? theme.colors.accentPressed : theme.colors.accent,
            borderRadius: theme.radius.pill,
            paddingHorizontal: theme.space.xl,
            paddingVertical: theme.space.md,
          })}>
          <Text style={[theme.type.subStrong, { color: theme.colors.onAccent }]}> 
            {bootError === BOOT_TIMEOUT_MESSAGE && Platform.OS === 'web' ? 'Reload app' : 'Try again'}
          </Text>
        </Pressable>
        {confirmReset ? (
          <View
            accessibilityLiveRegion="assertive"
            style={{ alignItems: 'center', marginTop: theme.space.xl, gap: theme.space.md }}>
            <Text style={[theme.type.caption, { color: theme.colors.textSecondary, maxWidth: 420, textAlign: 'center' }]}> 
              This removes playlists, favorites, and listening history from this device. It does not delete your audio files.
            </Text>
            <View style={{ flexDirection: 'row', gap: theme.space.sm }}>
              <Pressable
                accessibilityRole="button"
                disabled={resetting}
                onPress={() => setConfirmReset(false)}
                style={({ pressed }) => ({
                  minHeight: 44,
                  justifyContent: 'center',
                  borderRadius: theme.radius.pill,
                  opacity: resetting || pressed ? 0.6 : 1,
                  paddingHorizontal: theme.space.xl,
                })}>
                <Text style={[theme.type.subStrong, { color: theme.colors.textSecondary }]}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Confirm reset local library"
                disabled={resetting}
                onPress={() => {
                  setResetting(true);
                  void resetLibraryDatabase()
                    .then(() => {
                      setBootError(null);
                      setConfirmReset(false);
                      setBootAttempt((attempt) => attempt + 1);
                    })
                    .catch((error: unknown) => {
                      setBootError(error instanceof Error ? error.message : String(error));
                    })
                    .finally(() => setResetting(false));
                }}
                style={({ pressed }) => ({
                  minHeight: 44,
                  justifyContent: 'center',
                  borderColor: theme.colors.danger,
                  borderRadius: theme.radius.pill,
                  borderWidth: 1,
                  opacity: resetting ? 0.6 : 1,
                  paddingHorizontal: theme.space.xl,
                  backgroundColor: pressed ? theme.colors.surfaceRaised : 'transparent',
                })}>
                <Text style={[theme.type.subStrong, { color: theme.colors.danger }]}> 
                  {resetting ? 'Resetting…' : 'Confirm reset'}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : isRecoverableDatabaseCorruption(bootError) ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setConfirmReset(true)}
            style={({ pressed }) => ({
              minHeight: 44,
              justifyContent: 'center',
              marginTop: theme.space.md,
              opacity: pressed ? 0.7 : 1,
              paddingHorizontal: theme.space.lg,
            })}>
            <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>Reset local library…</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  if (!services) {
    return (
      <View
        accessibilityLiveRegion="polite"
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: theme.space.md,
          backgroundColor: theme.colors.bg,
        }}>
        <Text style={[theme.type.title, { color: theme.colors.text }]}>Cadence</Text>
        <ActivityIndicator accessibilityLabel="Opening your music library" color={theme.colors.accent} />
      </View>
    );
  }

  return (
    <ServicesProvider services={services}>
      <DesktopIntegration />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="player" options={{ presentation: 'modal', gestureEnabled: true }} />
        <Stack.Screen name="spike" options={{ headerShown: true, title: 'Playback diagnostics' }} />
      </Stack>
    </ServicesProvider>
  );
}
