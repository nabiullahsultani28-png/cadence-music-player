import type { WaveformEnvelope } from '@/core/types';
import { envelopeFromDecodedAudio, exceedsDecodeBudget } from '@/data/ingest/waveform-bins';
import type { WaveformSource } from '@/data/ingest/waveform-generator';

import { toPlayableUrl } from './bridge';

type OfflineAudioContextConstructor = new (
  channels: number,
  length: number,
  sampleRate: number,
) => { decodeAudioData(data: ArrayBuffer): Promise<AudioBufferLike> };

interface AudioBufferLike {
  length: number;
  numberOfChannels: number;
  duration: number;
  getChannelData(channel: number): Float32Array;
}

/**
 * Waveform decoding through Chromium's Web Audio API.
 *
 * An OfflineAudioContext is used rather than a live AudioContext so decoding
 * never claims an output device, never needs a user gesture, and cannot
 * interfere with playback. Mobile's react-native-audio-api path stays
 * untouched; both share the binning maths so envelopes match.
 */
export class DesktopWaveformGenerator implements WaveformSource {
  private context: InstanceType<OfflineAudioContextConstructor> | null = null;

  async generate(
    trackId: string,
    uri: string,
    durationMsHint?: number,
  ): Promise<WaveformEnvelope | null> {
    try {
      if (exceedsDecodeBudget(durationMsHint)) {
        return null;
      }

      const url = toPlayableUrl(uri);
      const context = this.decoder();
      if (!url || !context) {
        return null;
      }

      const response = await fetch(url);
      if (!response.ok) {
        return null;
      }
      // decodeAudioData detaches the buffer; nothing else may read it after.
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      return envelopeFromDecodedAudio(trackId, buffer, durationMsHint);
    } catch {
      // Decoding is deliberately outside import success.
      return null;
    }
  }

  private decoder(): InstanceType<OfflineAudioContextConstructor> | null {
    if (this.context) {
      return this.context;
    }
    const Constructor = (
      globalThis as typeof globalThis & {
        OfflineAudioContext?: OfflineAudioContextConstructor;
      }
    ).OfflineAudioContext;
    if (!Constructor) {
      return null;
    }
    // The context's own graph is unused — it exists purely as a decoder.
    this.context = new Constructor(1, 1, 44100);
    return this.context;
  }
}
