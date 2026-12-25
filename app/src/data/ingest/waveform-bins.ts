import type { WaveformEnvelope } from '@/core/types';

/**
 * Pure amplitude-envelope maths, shared by every decoder.
 *
 * Mobile decodes with react-native-audio-api; desktop decodes with the
 * browser's Web Audio API inside Electron. Only the decoder differs — the
 * binning must produce identical envelopes so a library opened on either
 * platform renders the same waveform.
 */

export const WAVEFORM_BIN_COUNT = 768;
export const WAVEFORM_VERSION = 1;
export const MAX_DECODE_DURATION_MS = 15 * 60 * 1000;

/** The subset of an AudioBuffer this module needs, so it stays engine-free. */
export interface DecodedAudioLike {
  length: number;
  numberOfChannels: number;
  /** Seconds. */
  duration: number;
  getChannelData(channel: number): ArrayLike<number>;
}

/**
 * Downmixes to mono and reduces to fixed-width peak and RMS bins, normalized
 * against the loudest peak so quiet recordings still render a full-height
 * waveform. Returns null when the buffer holds no usable audio.
 */
export function envelopeFromDecodedAudio(
  trackId: string,
  buffer: DecodedAudioLike,
  durationMsHint?: number,
): WaveformEnvelope | null {
  if (buffer.length <= 0 || buffer.numberOfChannels <= 0) {
    return null;
  }

  const channelData = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
    buffer.getChannelData(channel),
  );
  const peakSums = new Float64Array(WAVEFORM_BIN_COUNT);
  const squareSums = new Float64Array(WAVEFORM_BIN_COUNT);
  const counts = new Uint32Array(WAVEFORM_BIN_COUNT);

  for (let frame = 0; frame < buffer.length; frame += 1) {
    let mono = 0;
    for (const channel of channelData) {
      mono += channel[frame] ?? 0;
    }
    mono /= channelData.length;

    const bin = Math.min(
      WAVEFORM_BIN_COUNT - 1,
      Math.floor((frame * WAVEFORM_BIN_COUNT) / buffer.length),
    );
    const absolute = Math.abs(mono);
    if (absolute > peakSums[bin]!) {
      peakSums[bin] = absolute;
    }
    squareSums[bin]! += mono * mono;
    counts[bin]! += 1;
  }

  let normalization = 0;
  for (const peak of peakSums) {
    normalization = Math.max(normalization, peak);
  }
  const scale = normalization > 0 ? normalization : 1;
  const peaks = Array.from(peakSums, (value) => clamp01(value / scale));
  const rms = Array.from(squareSums, (sum, index) => {
    const count = counts[index] ?? 0;
    return count > 0 ? clamp01(Math.sqrt(sum / count) / scale) : 0;
  });

  const decodedDurationMs = buffer.duration * 1000;
  const durationMs =
    positiveDuration(decodedDurationMs) ?? positiveDuration(durationMsHint) ?? 0;

  return {
    trackId,
    version: WAVEFORM_VERSION,
    peaks,
    rms,
    durationMs: Math.round(durationMs),
  };
}

/**
 * decodeAudioData materializes the full PCM buffer. Skip unusually long files
 * when metadata gives an early bound; playback still works and the UI renders
 * its uniform fallback waveform.
 */
export function exceedsDecodeBudget(durationMsHint?: number): boolean {
  return Boolean(durationMsHint && durationMsHint > MAX_DECODE_DURATION_MS);
}

function positiveDuration(value: number | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
