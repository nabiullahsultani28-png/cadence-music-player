import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../theme-context';
import { boundedFraction, formatSeekTime, type WaveformSeekBarProps } from './seekbar-model';

export function WaveformSeekBar(props: WaveformSeekBarProps) {
  return <SeekSlider key={props.trackId ?? 'empty'} {...props} />;
}
function SeekSlider({ enabled = true, compact, peaks, positionMs, durationMs, width, onSeek }: WaveformSeekBarProps) {
  const theme = useTheme();
  const [preview, setPreview] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const dragging = useRef(false);
  const valueRef = useRef(positionMs);
  const available = enabled && Number.isFinite(durationMs) && durationMs > 0;
  const value = available ? Math.min(durationMs, Math.max(0, preview ?? positionMs)) : 0;
  const fraction = available ? boundedFraction(value / durationMs) : 0;
  const commit = (next: number) => {
    if (!available) return;
    const target = boundedFraction(next / durationMs) * durationMs;
    valueRef.current = target; setPreview(target); onSeek(target / durationMs);
  };
  useEffect(() => {
    if (preview === null || dragging.current) return;
    // Keep the optimistic thumb steady until the engine confirms the seek.
    const timeout = setTimeout(() => setPreview(null), Math.abs(positionMs - preview) < 250 ? 0 : 2000);
    return () => clearTimeout(timeout);
  }, [preview, positionMs]);
  return <div style={{ position: 'relative', width, maxWidth: '100%', height: compact ? 44 : 64,
    opacity: available ? 1 : 0.4, borderRadius: 8, outline: focused ? `2px solid ${theme.colors.accent}` : undefined, outlineOffset: 2 }}>
    {preview !== null ? <span aria-hidden="true" style={{ position: 'absolute', top: 0, left: `${Math.min(90, Math.max(10, fraction * 100))}%`, transform: 'translateX(-50%)',
      color: theme.colors.text, fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>{formatSeekTime(value)}</span> : null}
    <div aria-hidden="true" style={{ position: 'absolute', inset: '22px 0 8px', display: 'flex', alignItems: 'center', gap: 2, pointerEvents: 'none' }}>
      {peaks?.length && !compact ? Array.from({ length: 56 }, (_, i) => <div key={i} style={{ flex: 1, borderRadius: 3,
        height: `${Math.max(8, boundedFraction(peaks[Math.floor(i * peaks.length / 56)]) * 100)}%`,
        background: i / 56 < fraction ? theme.colors.accent : theme.colors.surfaceActive }} />) :
        <div style={{ width: '100%', height: 4, borderRadius: 4, background: theme.colors.surfaceActive }}>
          <div style={{ width: `${fraction * 100}%`, height: 4, borderRadius: 4, background: theme.colors.accent }} />
        </div>}
      <div style={{ position: 'absolute', left: `calc(${fraction * 100}% - ${fraction * 12}px)`, width: 12, height: 12, borderRadius: 6,
        background: theme.colors.text, boxShadow: `0 0 0 3px ${theme.colors.bg}` }} />
    </div>
    <input type="range" aria-label="Seek bar" aria-valuetext={`${formatSeekTime(value)} of ${formatSeekTime(durationMs)}`}
      min={0} max={available ? durationMs : 1} step={1} value={value} disabled={!available}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', margin: 0, opacity: 0, cursor: available ? 'pointer' : 'default', touchAction: 'none' }}
      onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); dragging.current = false; setPreview(null); }}
      onPointerDown={event => { dragging.current = true; valueRef.current = Number(event.currentTarget.value); event.currentTarget.setPointerCapture(event.pointerId); }}
      onChange={event => { const next = Number(event.currentTarget.value); valueRef.current = next; if (dragging.current) setPreview(next); else commit(next); }}
      onPointerUp={() => { if (dragging.current) { dragging.current = false; commit(valueRef.current); } }}
      onPointerCancel={() => { dragging.current = false; setPreview(null); }}
      onKeyDown={event => {
        const delta = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 5000 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -5000 : null;
        if (delta === null && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault(); event.stopPropagation();
        commit(event.key === 'Home' ? 0 : event.key === 'End' ? durationMs : value + delta!);
      }} />
  </div>;
}
