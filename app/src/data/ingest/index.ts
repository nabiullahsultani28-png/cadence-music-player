import type { SQLiteDatabase } from 'expo-sqlite';

import type { AudioMetadataExtractor, Ingestor } from '@/core/contracts';

import type { DataLayer } from '../index';
import { ArtworkStore } from './artwork-store';
import type { FileGateway } from './file-gateway';
import { DefaultIngestor } from './ingestor';
import { DefaultAudioMetadataExtractor } from './metadata-extractor';
import { WaveformGenerator, type WaveformSource } from './waveform-generator';

export { ArtworkStore } from './artwork-store';
export {
  ExpoFileGateway,
  safeFilename,
  type AudioFolderScan,
  type FileDescription,
  type FileGateway,
  type ReferencedAudioFile,
} from './file-gateway';
export { DefaultIngestor, type DefaultIngestorDependencies } from './ingestor';
export { DefaultAudioMetadataExtractor } from './metadata-extractor';
export { WaveformGenerator, type WaveformSource } from './waveform-generator';
export {
  envelopeFromDecodedAudio,
  exceedsDecodeBudget,
  WAVEFORM_BIN_COUNT,
  type DecodedAudioLike,
} from './waveform-bins';

export interface IngestSystem {
  ingestor: Ingestor;
  extractor: AudioMetadataExtractor;
}

/**
 * Platform-supplied pieces of ingestion. The filesystem, tag reader and audio
 * decoder are the only parts that differ between native and desktop; the
 * ingestor itself, the SQL, and the dedupe rules are shared.
 */
export interface IngestPlatform {
  files: FileGateway;
  extractor?: AudioMetadataExtractor;
  waveformGenerator?: WaveformSource;
}

export function createIngestSystem(dependencies: {
  db: SQLiteDatabase;
  dataLayer: DataLayer;
  platform: IngestPlatform;
}): IngestSystem {
  const { files } = dependencies.platform;
  const extractor =
    dependencies.platform.extractor ?? new DefaultAudioMetadataExtractor();
  const waveformGenerator =
    dependencies.platform.waveformGenerator ?? new WaveformGenerator();
  const artwork = new ArtworkStore(files);
  const ingestor = new DefaultIngestor({
    db: dependencies.db,
    changes: dependencies.dataLayer.changes,
    waveforms: dependencies.dataLayer.waveforms,
    extractor,
    artwork,
    waveformGenerator,
    files,
  });

  return { ingestor, extractor };
}
