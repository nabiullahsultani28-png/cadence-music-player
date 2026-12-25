import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { hitSlop } from '../tokens';
import { useTheme } from '../theme-context';
import { NAV_ITEMS } from './nav-items';
import { useDownloadSupport } from '@/platform/use-download-support';
import { APP_NAME } from '@/core/branding';

interface SidebarProps {
  activeRoute: string;
  onNavigate: (name: string) => void;
}

export const SIDEBAR_WIDTH = 264;

/** iPad/Mac shell: persistent left navigation rail. */
export function Sidebar({ activeRoute, onNavigate }: SidebarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const downloads = useDownloadSupport();

  return (
    <View
      style={[
        styles.rail,
        {
          width: SIDEBAR_WIDTH,
          backgroundColor: theme.colors.surface,
          borderRightColor: theme.colors.border,
          paddingTop: insets.top + theme.space.xxl,
          paddingHorizontal: theme.space.md,
        },
      ]}>
      <Text
        style={[
          theme.type.heading,
          {
            color: theme.colors.text,
            paddingHorizontal: theme.space.md,
            marginBottom: theme.space.xxl,
          },
        ]}>
        {APP_NAME}
      </Text>
      {NAV_ITEMS.filter(item => item.name !== 'downloads' || downloads).map((item) => {
        const active = activeRoute === item.name;
        return (
          <Pressable
            key={item.name}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: active }}
            aria-selected={active}
            hitSlop={hitSlop}
            onPress={() => onNavigate(item.name)}
            style={({ pressed }) => [
              styles.item,
              {
                borderRadius: theme.radius.md,
                paddingHorizontal: theme.space.md,
                paddingVertical: theme.space.md,
                backgroundColor: active
                  ? theme.colors.surfaceActive
                  : pressed
                    ? theme.colors.surfaceRaised
                    : 'transparent',
              },
            ]}>
            <Ionicons
              name={active ? item.iconActive : item.icon}
              size={22}
              color={active ? theme.colors.accent : theme.colors.textSecondary}
            />
            <Text
              style={[
                active ? theme.type.subStrong : theme.type.sub,
                { color: active ? theme.colors.text : theme.colors.textSecondary },
              ]}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  rail: {
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 2,
  },
});
