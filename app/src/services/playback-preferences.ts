import { DEFAULT_VOLUME } from '../playback/volume.ts';

export interface PlaybackPreferences {
  volume: number;
  muted: boolean;
}

export const DEFAULT_PLAYBACK_PREFERENCES: PlaybackPreferences = {
  volume: DEFAULT_VOLUME,
  muted: false,
};

/**
 * Decodes untrusted MMKV data without allowing a corrupt preference to block
 * startup. Numeric volume values are clamped so an older writer can recover.
 */
export function parsePlaybackPreferences(raw: string | null | undefined): PlaybackPreferences {
  if (!raw) return { ...DEFAULT_PLAYBACK_PREFERENCES };

  try {
    const candidate = JSON.parse(raw) as { volume?: unknown; muted?: unknown };
    const volume =
      typeof candidate.volume === 'number' && Number.isFinite(candidate.volume)
        ? Math.min(1, Math.max(0, candidate.volume))
        : DEFAULT_PLAYBACK_PREFERENCES.volume;
    const muted =
      typeof candidate.muted === 'boolean'
        ? candidate.muted
        : DEFAULT_PLAYBACK_PREFERENCES.muted;
    return { volume, muted };
  } catch {
    return { ...DEFAULT_PLAYBACK_PREFERENCES };
  }
}
