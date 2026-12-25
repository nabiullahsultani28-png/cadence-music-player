import { File, FileMode } from 'expo-file-system';
import { Platform } from 'react-native';

import type { AudioMetadataExtractor } from '@/core/contracts';
import type { AudioFormat, ExtractedMetadata } from '@/core/types';

const ANDROID_METADATA_FIELDS = [
  'artist',
  'albumArtist',
  'albumTitle',
  'title',
  'trackNumber',
  'discNumber',
  'year',
] as const;

const MANAGED_METADATA_FIELDS = [
  'name',
  'artist',
  'album',
  'track',
  'year',
  'artwork',
] as const;

/** Metadata extractor that selects the installed native/pure-TS reader by platform. */
export class DefaultAudioMetadataExtractor implements AudioMetadataExtractor {
  async extract(uri: string): Promise<ExtractedMetadata> {
    assertReadable(uri);

    const fallbackTitle = titleFromUri(uri);
    const format = formatFromUri(uri);

    try {
      if (Platform.OS === 'android') {
        return await extractAndroid(uri, fallbackTitle, format);
      }
      return await extractManaged(uri, fallbackTitle, format);
    } catch {
      // A reader/linkage/tag failure on a readable file is still best-effort.
      return emptyMetadata(fallbackTitle, format);
    }
  }
}

async function extractAndroid(
  uri: string,
  fallbackTitle: string,
  format: AudioFormat,
): Promise<ExtractedMetadata> {
  const retriever = await import('@missingcore/react-native-metadata-retriever');

  let metadata: Awaited<ReturnType<typeof retriever.getMetadata<typeof ANDROID_METADATA_FIELDS>>> | null =
    null;
  try {
    metadata = await retriever.getMetadata(uri, ANDROID_METADATA_FIELDS);
  } catch {
    // A readable file with malformed/unsupported tags is still importable.
  }

  let artwork: ExtractedMetadata['artwork'] = null;
  try {
    const fileUri = await retriever.saveArtwork(uri, {
      format: retriever.SaveFormat.JPEG,
    });
    if (fileUri) {
      artwork = { kind: 'file', fileUri };
    }
  } catch {
    // Artwork is best-effort and must never make otherwise valid tags fail.
  }

  return {
    title: cleanString(metadata?.title) ?? fallbackTitle,
    artist: cleanString(metadata?.artist),
    album: cleanString(metadata?.albumTitle),
    albumArtist: cleanString(metadata?.albumArtist),
    trackNumber: positiveInteger(metadata?.trackNumber),
    discNumber: positiveInteger(metadata?.discNumber),
    year: positiveInteger(metadata?.year),
    // v3.2.1's public metadata field list has no duration field.
    durationMs: null,
    format,
    artwork,
  };
}

async function extractManaged(
  uri: string,
  fallbackTitle: string,
  format: AudioFormat,
): Promise<ExtractedMetadata> {
  const { getAudioMetadata } = await import('@missingcore/audio-metadata');

  let metadata: Awaited<ReturnType<typeof getAudioMetadata<typeof MANAGED_METADATA_FIELDS>>> | null =
    null;
  try {
    metadata = await getAudioMetadata(uri, MANAGED_METADATA_FIELDS);
  } catch {
    // File readability was checked above; parser/tag failures degrade to nulls.
  }

  return {
    title: cleanString(metadata?.metadata.name) ?? fallbackTitle,
    artist: cleanString(metadata?.metadata.artist),
    album: cleanString(metadata?.metadata.album),
    // @missingcore/audio-metadata's wanted-tag list has no album-artist tag.
    albumArtist: null,
    trackNumber: positiveInteger(metadata?.metadata.track),
    discNumber: null,
    year: positiveInteger(metadata?.metadata.year),
    durationMs: null,
    format,
    artwork: artworkFromDataUri(metadata?.metadata.artwork),
  };
}

function assertReadable(uri: string): void {
  try {
    const handle = new File(uri).open(FileMode.ReadOnly);
    handle.close();
  } catch (error) {
    const unreadable = new Error(`Audio input is unreadable: ${uri}`, { cause: error });
    unreadable.name = 'UnreadableAudioInputError';
    throw unreadable;
  }
}

function artworkFromDataUri(value: string | undefined): ExtractedMetadata['artwork'] {
  if (!value) {
    return null;
  }
  const match = /^data:([^;,]+);base64,(.+)$/s.exec(value);
  if (!match?.[1] || !match[2]) {
    return null;
  }
  return { kind: 'base64', mimeType: match[1], data: match[2] };
}

function emptyMetadata(title: string, format: AudioFormat): ExtractedMetadata {
  return {
    title,
    artist: null,
    album: null,
    albumArtist: null,
    trackNumber: null,
    discNumber: null,
    year: null,
    durationMs: null,
    format,
    artwork: null,
  };
}

function cleanString(value: string | null | undefined): string | null {
  const cleaned = value?.trim();
  return cleaned ? cleaned : null;
}

function positiveInteger(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : null;
}

function formatFromUri(uri: string): AudioFormat {
  const extension = extensionFromUri(uri);
  if (extension === 'mp3' || extension === 'flac') {
    return extension;
  }
  if (extension === 'm4a' || extension === 'mp4') {
    return 'm4a';
  }
  return 'unknown';
}

function extensionFromUri(uri: string): string {
  const cleanUri = uri.split(/[?#]/, 1)[0] ?? uri;
  return cleanUri.match(/\.([^.\/]+)$/)?.[1]?.toLowerCase() ?? '';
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
