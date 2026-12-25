import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useMotion, useTheme } from './theme-context';

/** Kept narrow so a notice reads as a message, not a full-width banner. */
const NOTICE_MAX_WIDTH = 420;

/** Clears the docked mini-player and the tab bar beneath it. */
const DOCKED_CHROME_HEIGHT = 90;

export type NoticeKind = 'info' | 'error' | 'success';

interface Notice {
  id: number;
  kind: NoticeKind;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface NoticeApi {
  show: (notice: Omit<Notice, 'id'>) => void;
  error: (message: string, action?: { label: string; onPress: () => void }) => void;
  success: (message: string) => void;
  info: (message: string) => void;
}

const NoticeContext = createContext<NoticeApi | null>(null);

const AUTO_DISMISS_MS = 4500;

let nextId = 1;

/**
 * App-wide transient notices (toasts). Replaces the previous pattern of
 * player/import errors going only to console.warn where users never saw them.
 */
export function NoticeProvider({ children }: { children: ReactNode }) {
  const [notices, setNotices] = useState<Notice[]>([]);

  const dismiss = useCallback((id: number) => {
    setNotices((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const show = useCallback((notice: Omit<Notice, 'id'>) => {
    const id = nextId++;
    setNotices((prev) => [...prev.slice(-2), { ...notice, id }]);
  }, []);

  const api = useMemo<NoticeApi>(
    () => ({
      show,
      error: (message, action) =>
        show({ kind: 'error', message, actionLabel: action?.label, onAction: action?.onPress }),
      success: (message) => show({ kind: 'success', message }),
      info: (message) => show({ kind: 'info', message }),
    }),
    [show],
  );

  return (
    <NoticeContext.Provider value={api}>
      {children}
      <NoticeStack notices={notices} onDismiss={dismiss} />
    </NoticeContext.Provider>
  );
}

export function useNotices(): NoticeApi {
  const api = useContext(NoticeContext);
  if (!api) throw new Error('useNotices must be used inside NoticeProvider.');
  return api;
}

function NoticeStack({
  notices,
  onDismiss,
}: {
  notices: Notice[];
  onDismiss: (id: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  // The player puts the waveform and transport in the lower half of the
  // screen, exactly where a bottom-anchored notice lands. Anchor to the top
  // there so an error never sits on top of the controls it is reporting on.
  const anchorTop = pathname.startsWith('/player');

  if (notices.length === 0) return null;
  return (
    <View
      style={[
        styles.stack,
        anchorTop
          ? { top: insets.top + 68 }
          : { bottom: insets.bottom + DOCKED_CHROME_HEIGHT },
        { pointerEvents: 'box-none' },
      ]}>
      {notices.map((n) => (
        <NoticeCard key={n.id} notice={n} onDismiss={onDismiss} />
      ))}
    </View>
  );
}

function NoticeCard({
  notice,
  onDismiss,
}: {
  notice: Notice;
  onDismiss: (id: number) => void;
}) {
  const theme = useTheme();
  const motion = useMotion();

  useEffect(() => {
    if (notice.kind === 'error') {
      return;
    }
    const handle = setTimeout(() => onDismiss(notice.id), AUTO_DISMISS_MS);
    return () => clearTimeout(handle);
  }, [notice.id, notice.kind, onDismiss]);

  const accent =
    notice.kind === 'error'
      ? theme.colors.danger
      : notice.kind === 'success'
        ? theme.colors.success
        : theme.colors.accent;

  return (
    <Animated.View
      accessibilityLiveRegion={notice.kind === 'error' ? 'assertive' : 'polite'}
      accessibilityRole={notice.kind === 'error' ? 'alert' : undefined}
      entering={FadeInDown.duration(motion.duration.fast)}
      exiting={FadeOutDown.duration(motion.duration.fast)}
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.md,
          borderCurve: 'continuous',
          borderLeftColor: accent,
        },
      ]}>
      <Text
        numberOfLines={3}
        style={[theme.type.sub, styles.message, { color: theme.colors.text }]}>
        {notice.message}
      </Text>
      {notice.actionLabel && notice.onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            notice.onAction?.();
            onDismiss(notice.id);
          }}
          hitSlop={8}
          style={styles.action}>
          <Text style={[theme.type.subStrong, { color: accent }]}>
            {notice.actionLabel}
          </Text>
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss notification"
          onPress={() => onDismiss(notice.id)}
          hitSlop={8}
          style={styles.action}>
          <Text style={[theme.type.subStrong, { color: theme.colors.textTertiary }]}>
            Dismiss
          </Text>
        </Pressable>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  stack: {
    position: 'absolute',
    left: 12,
    right: 12,
    gap: 8,
    // Centre-aligned rather than stretched: the card takes its own width up to
    // NOTICE_MAX_WIDTH instead of spanning the whole window on wide layouts.
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: NOTICE_MAX_WIDTH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3,
  },
  message: { flex: 1, minWidth: 0 },
  action: { minHeight: 44, justifyContent: 'center' },
});
