import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { hitSlop } from '../tokens';
import { useMotion, useTheme } from '../theme-context';
import { NAV_ITEMS } from './nav-items';
import { useDownloadSupport } from '@/platform/use-download-support';

interface TabBarProps {
  activeRoute: string;
  onNavigate: (name: string) => void;
}

/** Phone shell: bottom tab bar. The mini-player will dock directly above it. */
export function BottomTabBar({ activeRoute, onNavigate }: TabBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const downloads = useDownloadSupport();

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderTopColor: theme.colors.border,
          paddingBottom: insets.bottom > 0 ? insets.bottom : theme.space.md,
        },
      ]}>
      {NAV_ITEMS.filter(item => item.name !== 'downloads' || downloads).map((item) => (
        <TabButton
          key={item.name}
          active={activeRoute === item.name}
          icon={activeRoute === item.name ? item.iconActive : item.icon}
          label={item.label}
          onPress={() => onNavigate(item.name)}
        />
      ))}
    </View>
  );
}

function TabButton({
  active,
  icon,
  label,
  onPress,
}: {
  active: boolean;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const motion = useMotion();
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  const color = active ? theme.colors.accent : theme.colors.textTertiary;

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      aria-selected={active}
      accessibilityLabel={label}
      hitSlop={hitSlop}
      onPressIn={() => {
        scale.set(withSpring(0.88, motion.spring.snappy));
      }}
      onPressOut={() => {
        scale.set(withSpring(1, motion.spring.bouncy));
      }}
      onPress={onPress}
      style={styles.tab}>
      <Animated.View style={[styles.tabInner, animatedStyle]}>
        <Ionicons name={icon} size={24} color={color} />
        <Text style={[theme.type.micro, { color }]}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
  },
  tab: { flex: 1 },
  tabInner: { alignItems: 'center', gap: 2 },
});
