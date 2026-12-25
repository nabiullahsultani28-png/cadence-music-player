export interface WaveformSeekBarProps {
  trackId?: string | null;
  enabled?: boolean;
  compact?: boolean;
  peaks: number[] | null;
  progress: number;
  positionMs: number;
  durationMs: number;
  width: number;
  onSeek: (fraction: number) => void;
}
export function formatSeekTime(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
export function boundedFraction(value: number): number { return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0; }
