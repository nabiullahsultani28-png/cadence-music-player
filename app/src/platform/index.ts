import { ExpoFileGateway } from '@/data/ingest/file-gateway';
import type { IngestPlatform } from '@/data/ingest';
import { Platform } from 'react-native';
import { WebAudioMetadataExtractor, WebFileGateway } from './web/web-file-gateway';

import { isDesktop } from './desktop/bridge';
import { DesktopAudioMetadataExtractor } from './desktop/desktop-metadata-extractor';
import { DesktopFileGateway } from './desktop/desktop-file-gateway';
import { DesktopWaveformGenerator } from './desktop/desktop-waveform-generator';

export {
  desktopBridge,
  isDesktop,
  requireDesktopBridge,
  toPlayableUrl,
  type CadenceDesktopBridge,
  type DesktopMediaKey,
} from './desktop/bridge';

/**
 * Chooses the filesystem, tag reader and audio decoder for the current runtime.
 *
 * Native keeps the expo-file-system implementations it always had. Desktop —
 * the same web bundle running inside Electron — swaps in Node-backed ones,
 * because `expo-file-system` is a warn-only stub on web and cannot copy, hash,
 * read or delete a single byte.
 */
export function createIngestPlatform(): IngestPlatform {
  if (isDesktop()) {
    return {
      files: new DesktopFileGateway(),
      extractor: new DesktopAudioMetadataExtractor(),
      waveformGenerator: new DesktopWaveformGenerator(),
    };
  }
  if (Platform.OS === 'web') return { files: new WebFileGateway(), extractor: new WebAudioMetadataExtractor() };
  return { files: new ExpoFileGateway() };
}
