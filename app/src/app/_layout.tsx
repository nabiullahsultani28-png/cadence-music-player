import { useEffect } from 'react';
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider as NavigationThemeProvider,
} from 'expo-router/react-navigation';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import Head from 'expo-router/head';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AuthProvider } from '@/auth';
import { APP_DESCRIPTION, APP_NAME, APP_TAGLINE } from '@/core/branding';
import { AppThemeProvider, NoticeProvider, useTheme } from '@/ui';

void SplashScreen.preventAutoHideAsync().catch(() => {
  // Web and already-mounted development roots may not have a native splash.
});

/** Last-resort recovery for render errors in any child route. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const dark = useColorScheme() !== 'light';
  const backgroundColor = dark ? '#101014' : '#F5F5F8';
  const textColor = dark ? '#F4F4F6' : '#18181B';
  const secondaryColor = dark ? '#B7B7C0' : '#5F5F69';

  return (
    <View
      accessibilityLiveRegion="assertive"
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        backgroundColor,
        padding: 32,
      }}>
      <Text accessibilityRole="header" style={{ color: textColor, fontSize: 22, fontWeight: '700' }}>
        {APP_NAME} hit a problem
      </Text>
      <Text style={{ color: secondaryColor, fontSize: 16, lineHeight: 23, textAlign: 'center' }}>
        Your music files were not changed. Try reopening this screen.
      </Text>
      {__DEV__ ? (
        <Text selectable style={{ color: secondaryColor, fontSize: 12, textAlign: 'center' }}>
          {error.message}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          void retry().catch(() => {
            // The boundary remains visible if a retry cannot re-render.
          });
        }}
        style={({ pressed }) => ({
          marginTop: 8,
          minHeight: 44,
          justifyContent: 'center',
          backgroundColor: pressed ? '#1475D1' : '#208AEF',
          borderRadius: 999,
          paddingHorizontal: 24,
        })}>
        <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '700' }}>Try again</Text>
      </Pressable>
    </View>
  );
}

function ThemedRootLayout() {
  const theme = useTheme();
  const navTheme = {
    ...(theme.scheme === 'dark' ? DarkTheme : DefaultTheme),
    colors: {
      ...(theme.scheme === 'dark' ? DarkTheme : DefaultTheme).colors,
      background: theme.colors.bg,
      card: theme.colors.surface,
      text: theme.colors.text,
      border: theme.colors.border,
      primary: theme.colors.accent,
    },
  };

  return (
    <NavigationThemeProvider value={navTheme}>
      <Head>
        <title>{`${APP_NAME} — ${APP_TAGLINE}`}</title>
        <meta name="description" content={APP_DESCRIPTION} />
        <meta name="application-name" content={APP_NAME} />
        <meta name="theme-color" content={theme.colors.bg} />
      </Head>
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
      <AuthProvider>
        <NoticeProvider>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(local)" />
            <Stack.Screen
              name="account"
              options={{ presentation: 'modal', gestureEnabled: true }}
            />
          </Stack>
        </NoticeProvider>
      </AuthProvider>
    </NavigationThemeProvider>
  );
}

export default function RootLayout() {
  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => {
      // The splash may already be hidden after a Fast Refresh.
    });
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppThemeProvider>
        <ThemedRootLayout />
      </AppThemeProvider>
    </GestureHandlerRootView>
  );
}
