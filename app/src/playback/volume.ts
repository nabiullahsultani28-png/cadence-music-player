export const DEFAULT_VOLUME = 1;

/** Validates the engine-independent volume contract before touching native audio. */
export function requireVolume(volume: number): number {
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
    throw new RangeError('Volume must be a finite number between 0 and 1.');
  }
  return volume;
}

export function requireMuted(muted: boolean): boolean {
  if (typeof muted !== 'boolean') {
    throw new TypeError('Muted state must be a boolean.');
  }
  return muted;
}
