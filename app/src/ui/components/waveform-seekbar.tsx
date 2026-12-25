import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useTheme } from '../theme-context';
import { boundedFraction, formatSeekTime, type WaveformSeekBarProps } from './seekbar-model';

export function WaveformSeekBar(props: WaveformSeekBarProps) {
  return <SeekSlider key={props.trackId ?? 'empty'} {...props} />;
}
function SeekSlider({ enabled = true, compact, peaks, progress, durationMs, width, positionMs, onSeek }: WaveformSeekBarProps) {
  const theme = useTheme();
  const [preview, setPreview] = useState<number | null>(null);
  const available = enabled && durationMs > 0 && Number.isFinite(durationMs);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const latest = useRef({ onSeek, available });
  useEffect(() => { latest.current = { onSeek, available }; }, [onSeek, available]);
  const fraction = boundedFraction(preview ?? progress);
  const gesture = useMemo(() => {
    const fromX = (x: number) => boundedFraction(x / Math.max(1, width));
    const commit = (x: number) => { if (latest.current.available && active.current) latest.current.onSeek(fromX(x)); setPreview(null); };
    return Gesture.Race(
    // Gesture builder registers callbacks; it never invokes them during render.
    // eslint-disable-next-line react-hooks/refs
    Gesture.Tap().enabled(available).onEnd((event, success) => { if (success) commit(event.x); }).runOnJS(true),
    Gesture.Pan().enabled(available).activeOffsetX([-4, 4]).failOffsetY([-16, 16])
      .onStart(event => setPreview(fromX(event.x))).onUpdate(event => setPreview(fromX(event.x)))
      // eslint-disable-next-line react-hooks/refs -- Called only when the native gesture ends.
      .onEnd((event, success) => { if (success) commit(event.x); })
      .onFinalize(() => setPreview(null)).runOnJS(true),
    );
  }, [available, width]);
  return <GestureDetector gesture={gesture}>
    <View accessible accessibilityRole="adjustable" accessibilityLabel="Seek bar"
      accessibilityState={{ disabled: !available }} accessibilityValue={{ min: 0, max: durationMs || 1, now: fraction * durationMs,
        text: `${formatSeekTime(fraction * durationMs)} of ${formatSeekTime(durationMs)}` }}
      accessibilityActions={[{ name: 'increment', label: 'Forward 5 seconds' }, { name: 'decrement', label: 'Back 5 seconds' }]}
      onAccessibilityAction={event => { if (available) onSeek(boundedFraction((positionMs + (event.nativeEvent.actionName === 'increment' ? 5000 : -5000)) / durationMs)); }}
      style={{ width, height: compact ? 44 : 64, opacity: available ? 1 : 0.4, justifyContent: 'center', paddingTop: 16 }}>
      {preview !== null ? <Text style={{ position: 'absolute', top: 0, alignSelf: 'center', color: theme.colors.text, fontSize: 12 }}>{formatSeekTime(fraction * durationMs)}</Text> : null}
      {peaks?.length && !compact ? <View style={{ height: 32, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        {Array.from({ length: 56 }, (_, i) => <View key={i} style={{ flex: 1, borderRadius: 3,
          height: Math.max(3, boundedFraction(peaks[Math.floor(i * peaks.length / 56)]) * 32),
          backgroundColor: i / 56 < fraction ? theme.colors.accent : theme.colors.surfaceActive }} />)}
      </View> : <View style={{ height: 4, borderRadius: 4, backgroundColor: theme.colors.surfaceActive }}>
        <View style={{ height: 4, borderRadius: 4, width: `${fraction * 100}%`, backgroundColor: theme.colors.accent }} />
      </View>}
      <View pointerEvents="none" style={{ position: 'absolute', top: compact ? 24 : 34, left: fraction * Math.max(0, width - 12), width: 12, height: 12,
        borderRadius: 6, backgroundColor: theme.colors.text }} />
    </View>
  </GestureDetector>;
}
