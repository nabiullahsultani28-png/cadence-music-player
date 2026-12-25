import type { WaveformEnvelope } from '@/core/types';

import { envelopeFromDecodedAudio, exceedsDecodeBudget } from './waveform-bins';

// react-native-audio-api is imported lazily inside generate() so the app boots
// even in builds where its native module is excluded (e.g. a local Windows
// build that skips it to avoid the NDK long-path limit). Generation then
// no-ops per "waveform failure never fails import".

/**
 * Seam over waveform decoding. Mobile uses react-native-audio-api; desktop
 * decodes with the Web Audio API inside Electron. Both share the binning maths
 * in `waveform-bins.ts`, so the envelopes they produce are identical.
 */
export interface WaveformSource {
  /** Never throws — a decode failure resolves to null and the import still succeeds. */
  generate(
    trackId: string,
    uri: string,
    durationMsHint?: number,
  ): Promise<WaveformEnvelope | null>;
}

/** Decoder-only waveform extraction; it never creates or touches a playback context. */
export class WaveformGenerator implements WaveformSource {
  async generate(
    trackId: string,
    uri: string,
    durationMsHint?: number,
  ): Promise<WaveformEnvelope | null> {
    try {
      if (exceedsDecodeBudget(durationMsHint)) {
        return null;
      }
      // Lazy require (not a static import) so the module is only touched when a
      // waveform is actually generated — the native module is excluded from
      // local Windows builds, and this keeps app boot unaffected there.
      const audioApi =
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require('react-native-audio-api') as typeof import('react-native-audio-api');
      const buffer = await audioApi.decodeAudioData(uri);
      return envelopeFromDecodedAudio(trackId, buffer, durationMsHint);
    } catch {
      return null;
    }
  }
}
