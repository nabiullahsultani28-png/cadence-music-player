import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme-context';

/**
 * Shared measure for page content. Wide windows get a sidebar plus the whole
 * remaining width, and a full-bleed settings list or search field at 1400px
 * reads as an admin console rather than a music app. Every screen caps its
 * body at this and centres it, so the app keeps one column rhythm from phone
 * to desktop.
 */
export const CONTENT_MAX_WIDTH = 720;

/** Rows and grids can breathe wider than reading content without losing it. */
export const LIST_MAX_WIDTH = 880;

interface ScreenProps {
  title: string;
  /** One line under the title. Sets context; never repeats the title. */
  subtitle?: string;
  /** Primary action(s) for the screen, trailing the title on one line. */
  actions?: ReactNode;
  maxWidth?: number;
  children?: ReactNode;
}

/** Standard screen scaffold: safe-area aware, large title, scrollable body. */
export function Screen({
  title,
  subtitle,
  actions,
  maxWidth = CONTENT_MAX_WIDTH,
  children,
}: ScreenProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.bg }]}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + theme.space.x3l,
          paddingBottom: insets.bottom + theme.space.x5l,
          paddingHorizontal: theme.space.lg,
        }}
        showsVerticalScrollIndicator={false}>
        <View style={[styles.body, { maxWidth }]}>
          <View style={[styles.header, { marginBottom: theme.space.xxl }]}>
            <View style={styles.headerText}>
              <Text
                accessibilityRole="header"
                style={[theme.type.display, { color: theme.colors.text }]}>
                {title}
              </Text>
              {subtitle ? (
                <Text style={[theme.type.sub, { color: theme.colors.textSecondary }]}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            {actions}
          </View>
          {children}
        </View>
      </ScrollView>
    </View>
  );
}

/** Temporary body used by placeholder tabs until real features land (P3). */
export function PlaceholderBody({ label }: { label: string }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.placeholder,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.lg,
          borderCurve: 'continuous',
          padding: theme.space.xxl,
        },
      ]}>
      <Text style={[theme.type.sub, { color: theme.colors.textSecondary }]}>
        {label}
      </Text>
    </View>
  );
}

/**
 * Section heading for grouped content. A label plus spacing carries the break
 * as well as a wrapper card does, without adding another bordered box.
 */
export function SectionHeader({
  title,
  trailing,
}: {
  title: string;
  trailing?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.sectionHeader, { marginBottom: theme.space.sm }]}>
      <Text
        style={[
          theme.type.micro,
          { color: theme.colors.textTertiary, textTransform: 'uppercase' },
        ]}>
        {title}
      </Text>
      {trailing}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { width: '100%', alignSelf: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerText: { flex: 1, gap: 4 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 20,
  },
  placeholder: {
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
});
