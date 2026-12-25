import { Link } from 'expo-router';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/ui';

export default function NotFoundScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: theme.space.md,
        backgroundColor: theme.colors.bg,
        paddingTop: insets.top + theme.space.xl,
        paddingBottom: insets.bottom + theme.space.xl,
        paddingHorizontal: theme.space.x3l,
      }}>
      <Text accessibilityRole="header" style={[theme.type.title, { color: theme.colors.text }]}>
        This page is off beat
      </Text>
      <Text style={[theme.type.body, { color: theme.colors.textSecondary, textAlign: 'center' }]}>
        The link may be old, but your local music library is still safe.
      </Text>
      <Link
        href="/"
        accessibilityRole="link"
        style={[
          theme.type.subStrong,
          {
            color: theme.colors.onAccent,
            backgroundColor: theme.colors.accent,
            borderRadius: theme.radius.pill,
            paddingVertical: theme.space.md,
            paddingHorizontal: theme.space.xl,
            marginTop: theme.space.sm,
          },
        ]}>
        Back to library
      </Link>
    </View>
  );
}
