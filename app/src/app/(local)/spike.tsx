import { useState } from 'react';
import { Redirect } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/ui';
import { hitSlop } from '@/ui/tokens';
import {
  SPIKE_ITEMS,
  getResult,
  setResult,
  type SpikeResult,
} from '@/features/spike/checklist';
import { useSpikePlayer } from '@/features/spike/use-spike-player';
import { useProbe } from '@/features/spike/use-probe';

const RATES = [0.5, 1, 1.5, 2];

/**
 * P1 acceptance harness (S1–S8 in PLAN.md). Dev-build only, removed before
 * ship. Pick local audio files, drive playback, and record pass/fail per
 * checklist item — results persist on-device via MMKV.
 */
export default function SpikeRoute() {
  return __DEV__ ? <SpikeScreen /> : <Redirect href="/" />;
}

function SpikeScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { controller, snapshot, queue, trackTitle, lastError, pickAndLoad, pickedUris } =
    useSpikePlayer();
  const probe = useProbe();
  const [results, setResults] = useState<Record<string, SpikeResult>>(() =>
    Object.fromEntries(SPIKE_ITEMS.map((item) => [item.id, getResult(item.id)])),
  );

  const cycleResult = (id: string) => {
    const order: SpikeResult[] = ['untested', 'pass', 'fail'];
    const next = order[(order.indexOf(results[id] ?? 'untested') + 1) % order.length]!;
    setResult(id, next);
    setResults((prev) => ({ ...prev, [id]: next }));
  };

  const resultColor = (r: SpikeResult) =>
    r === 'pass'
      ? theme.colors.success
      : r === 'fail'
        ? theme.colors.danger
        : theme.colors.textTertiary;

  const mmss = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.bg }}
      contentContainerStyle={{
        padding: theme.space.lg,
        paddingBottom: insets.bottom + theme.space.x4l,
        gap: theme.space.lg,
      }}>
      <Section title="Queue">
        <Btn label="Pick audio files → load queue" onPress={pickAndLoad} primary />
        <Text style={[theme.type.sub, { color: theme.colors.textSecondary }]}>
          {queue.entries.length
            ? `${queue.entries.length} tracks · index ${queue.currentIndex} · ${
                queue.shuffle ? 'shuffle' : 'in order'
              } · repeat ${queue.repeat}`
            : 'No queue loaded.'}
        </Text>
      </Section>

      <Section title="Now playing">
        <Text style={[theme.type.bodyStrong, { color: theme.colors.text }]}>
          {trackTitle ?? '—'}
        </Text>
        <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
          {snapshot.state} · {mmss(snapshot.positionMs)}
          {snapshot.durationMs ? ` / ${mmss(snapshot.durationMs)}` : ''} ·{' '}
          {snapshot.rate}×
        </Text>
        {lastError ? (
          <Text style={[theme.type.caption, { color: theme.colors.danger }]}>
            {lastError}
          </Text>
        ) : null}
      </Section>

      <Section title="Transport">
        <View style={styles.row}>
          <Btn label="⏮" onPress={() => controller.previous()} />
          <Btn label="⏯" onPress={() => controller.toggle()} primary />
          <Btn label="⏭" onPress={() => controller.next()} />
        </View>
        <View style={styles.row}>
          <Btn
            label="−10s"
            onPress={() =>
              controller.seekTo(Math.max(0, snapshot.positionMs - 10_000))
            }
          />
          <Btn
            label="+10s"
            onPress={() => controller.seekTo(snapshot.positionMs + 10_000)}
          />
          <Btn label="→ 1:00" onPress={() => controller.seekTo(60_000)} />
        </View>
        <View style={styles.row}>
          {RATES.map((rate) => (
            <Btn
              key={rate}
              label={`${rate}×`}
              active={snapshot.rate === rate}
              onPress={() => controller.setRate(rate)}
            />
          ))}
        </View>
        <View style={styles.row}>
          <Btn
            label={`Shuffle ${queue.shuffle ? 'on' : 'off'}`}
            active={queue.shuffle}
            onPress={() => controller.setShuffle(!queue.shuffle)}
          />
          <Btn
            label={`Repeat ${queue.repeat}`}
            onPress={() =>
              controller.setRepeat(
                queue.repeat === 'off' ? 'all' : queue.repeat === 'all' ? 'one' : 'off',
              )
            }
          />
        </View>
      </Section>

      <Section title="Gapless probe (AudioPlaylist)">
        <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
          A/B the S1 seam: pause the main controller, load the same files here,
          and listen at track boundaries. Native queue, no lock-screen support.
        </Text>
        <View style={styles.row}>
          <Btn
            label={`Load ${pickedUris.length || ''} picked file(s)`}
            onPress={() => {
              controller.pause().catch(() => {});
              // The probe records its own lastError into the state label.
              probe.load(pickedUris).catch(() => {});
            }}
            primary
          />
        </View>
        <View style={styles.row}>
          <Btn label="⏮" onPress={probe.previous} />
          <Btn label="▶" onPress={probe.play} />
          <Btn label="⏸" onPress={probe.pause} />
          <Btn label="⏭" onPress={probe.next} />
        </View>
        <Text style={[theme.type.caption, { color: theme.colors.textTertiary }]}>
          {probe.label}
        </Text>
      </Section>

      <Section title="S1–S8 checklist (tap to cycle)">
        {SPIKE_ITEMS.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={`${item.id}, ${item.label}, ${results[item.id] ?? 'untested'}`}
            accessibilityHint="Cycles this diagnostic result"
            hitSlop={hitSlop}
            onPress={() => cycleResult(item.id)}
            style={[
              styles.check,
              {
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.md,
                borderColor: theme.colors.border,
                padding: theme.space.md,
              },
            ]}>
            <View style={styles.checkHeader}>
              <Text style={[theme.type.subStrong, { color: theme.colors.text }]}>
                {item.id} · {item.label}
              </Text>
              <Text
                style={[
                  theme.type.subStrong,
                  { color: resultColor(results[item.id] ?? 'untested') },
                ]}>
                {(results[item.id] ?? 'untested').toUpperCase()}
              </Text>
            </View>
            <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
              {item.detail}
            </Text>
          </Pressable>
        ))}
      </Section>
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.sm }}>
      <Text style={[theme.type.heading, { color: theme.colors.text }]}>{title}</Text>
      {children}
    </View>
  );
}

function Btn({
  label,
  onPress,
  primary,
  active,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  active?: boolean;
}) {
  const theme = useTheme();
  const bg = primary
    ? theme.colors.accent
    : active
      ? theme.colors.surfaceActive
      : theme.colors.surface;
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={hitSlop}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        {
          backgroundColor: pressed ? theme.colors.surfaceActive : bg,
          borderRadius: theme.radius.sm,
          borderColor: theme.colors.border,
          paddingVertical: theme.space.md,
          paddingHorizontal: theme.space.lg,
        },
      ]}>
      <Text
        style={[
          theme.type.subStrong,
          { color: primary ? theme.colors.onAccent : theme.colors.text },
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  btn: { borderWidth: StyleSheet.hairlineWidth, alignItems: 'center' },
  check: { borderWidth: StyleSheet.hairlineWidth, gap: 4 },
  checkHeader: { flexDirection: 'row', justifyContent: 'space-between' },
});
