import type { AudioMetadataExtractor } from '@/core/contracts';
import type { AudioFormat, ExtractedMetadata } from '@/core/types';

import { requireDesktopBridge } from './bridge';

const AUDIO_FORMATS: readonly AudioFormat[] = [
  'mp3',
  'm4a',
  'flac',
  'wav',
  'ogg',
  'opus',
  'unknown',
];

/**
 * Tag reader backed by `music-metadata` in the Electron main process.
 *
 * Unlike both mobile readers this one returns a real **duration**, which the
 * schema has always had a column for but neither the Android retriever
 * (no duration field in 3.2.1) nor `@missingcore/audio-metadata` supplies.
 */
export class DesktopAudioMetadataExtractor implements AudioMetadataExtractor {
  async extract(uri: string): Promise<ExtractedMetadata> {
    const bridge = requireDesktopBridge();
    // Bad tags must not fail an import, but an unreadable file must. The shell
    // reports the difference as data because an IPC rejection would not carry
    // the error name ingestion classifies on.
    const result = await bridge.readMetadata(uri);
    if (!result.ok) {
      const error = new Error(`Audio input is unreadable: ${uri} (${result.message})`);
      error.name = 'UnreadableAudioInputError';
      throw error;
    }
    const metadata = result.metadata;

    return {
      title: metadata.title ?? titleFromUri(uri),
      artist: metadata.artist,
      album: metadata.album,
      albumArtist: metadata.albumArtist,
      trackNumber: metadata.trackNumber,
      discNumber: metadata.discNumber,
      year: metadata.year,
      durationMs: metadata.durationMs,
      format: toAudioFormat(metadata.format),
      artwork: metadata.artwork
        ? {
            kind: 'base64',
            data: metadata.artwork.data,
            mimeType: metadata.artwork.mimeType,
          }
        : null,
    };
  }
}

function toAudioFormat(value: string): AudioFormat {
  return AUDIO_FORMATS.includes(value as AudioFormat) ? (value as AudioFormat) : 'unknown';
}

function titleFromUri(uri: string): string {
  const cleanUri = uri.split(/[?#]/, 1)[0] ?? uri;
  const segment = cleanUri.split('/').pop() ?? '';
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // Keep the original segment when percent encoding is malformed.
  }
  return decoded.replace(/\.[^.]+$/, '').trim() || 'Unknown Title';
}
