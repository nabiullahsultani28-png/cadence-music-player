import Ionicons from '@expo/vector-icons/Ionicons';
import { VolumeSlider as Slider } from './volume-slider';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { hitSlop } from '../tokens';
import { useTheme } from '../theme-context';

export interface VolumeControlProps {
  /** Output level in 0..1, straight from PlayerSnapshot.volume. */
  volume: number;
  /** From PlayerSnapshot.muted. Independent of volume: muting retains the level. */
  muted: boolean;
  onVolumeChange: (volume: number) => void;
  onMutedChange: (muted: boolean) => void;
  disabled?: boolean;
  /**
   * 'panel' stacks the label row above a full-width slider (full player).
   * 'bar' keeps everything on one line for the wide mini-player utility bar.
   */
  variant?: 'panel' | 'bar';
}

/**
 * Volume + mute, reading `snapshot.volume` / `snapshot.muted` directly — there
 * is no local mirror of the level, so the controller stays the single source of
 * truth and a change from anywhere (keyboard shortcut, restored preference)
 * shows up here without extra wiring.
 *
 * The web slider supplies its own accessible name. Keep the visible volume
 * label and percentage alongside the platform control for visual clarity.
 */
export function VolumeControl({
  volume,
  muted,
  onVolumeChange,
  onMutedChange,
  disabled = false,
  variant = 'panel',
}: VolumeControlProps) {
  const theme = useTheme();
  const bar = variant === 'bar';
  const percent = Math.round(clamp01(volume) * 100);

  const icon = muted || percent === 0
    ? 'volume-mute'
    : percent < 34
      ? 'volume-low'
      : percent < 67
        ? 'volume-medium'
        : 'volume-high';

  const handleValue = (next: number) => {
    const value = clamp01(next);
    onVolumeChange(value);
    // Dragging the slider up is an explicit request to hear something; leaving
    // it muted would make the control look broken. Only fires on the muted ->
    // unmuted edge, not on every frame of the drag.
    if (muted && value > 0) onMutedChange(false);
  };

  const label = (
    <Text
      style={[
        theme.type.micro,
        { color: disabled ? theme.colors.textTertiary : theme.colors.textSecondary },
      ]}>
      Volume
    </Text>
  );

  const readout = (
    <Text
      accessibilityLiveRegion="polite"
      style={[
        theme.type.caption,
        styles.readout,
        { color: disabled ? theme.colors.textTertiary : theme.colors.textSecondary },
      ]}>
      {muted ? 'Muted' : `${percent}%`}
    </Text>
  );

  const slider = (
    <Slider
      value={clamp01(volume)}
      minimumValue={0}
      maximumValue={1}
      step={0.01}
      disabled={disabled}
      onValueChange={handleValue}
      minimumTrackTintColor={
        disabled || muted ? theme.colors.textTertiary : theme.colors.accent
      }
      maximumTrackTintColor={theme.colors.surfaceActive}
      thumbTintColor={disabled ? theme.colors.textTertiary : theme.colors.text}
      style={styles.slider}
    />
  );

  const muteButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={muted ? 'Unmute' : 'Mute'}
      accessibilityState={{ selected: muted, disabled }}
      disabled={disabled}
      hitSlop={hitSlop}
      onPress={() => onMutedChange(!muted)}
      style={({ pressed }) => [
        styles.mute,
        {
          backgroundColor: pressed ? theme.colors.surfaceActive : 'transparent',
          borderRadius: theme.radius.sm,
          borderCurve: 'continuous',
        },
      ]}>
      <Ionicons
        name={icon}
        size={bar ? 20 : 22}
        color={
          disabled
            ? theme.colors.textTertiary
            : muted
              ? theme.colors.accent
              : theme.colors.text
        }
      />
    </Pressable>
  );

  if (bar) {
    return (
      <View style={styles.barRoot}>
        {muteButton}
        {label}
        <View style={styles.barSlider}>{slider}</View>
        {readout}
      </View>
    );
  }

  return (
    <View style={styles.panelRoot}>
      <View style={styles.panelHeader}>
        {label}
        {readout}
      </View>
      <View style={styles.panelRow}>
        {muteButton}
        <View style={styles.panelSlider}>{slider}</View>
      </View>
    </View>
  );
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

const styles = StyleSheet.create({
  panelRoot: { gap: 6, width: '100%' },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  panelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  panelSlider: { flex: 1, minWidth: 0 },
  barRoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    // Bounded so the utility bar's centre transport keeps its space instead of
    // being pushed out and clipped on narrower wide windows.
    minWidth: 208,
    maxWidth: 288,
    flexShrink: 1,
  },
  barSlider: { flex: 1, minWidth: 72 },
  // 44 tall on both variants: the slider is the touch target, not just the
  // painted track.
  slider: { width: '100%', height: 44 },
  mute: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Fixed so the row does not reflow as the number changes width, and wide
  // enough for "Muted".
  readout: { minWidth: 52, textAlign: 'right' },
});
