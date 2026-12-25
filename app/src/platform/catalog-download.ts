import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { safeFilename } from '@/data/ingest/file-gateway';
import { catalogAudioUrl } from '@/services/catalog/audius';
import type { SaveAudio } from '@/services/catalog/download-manager';
import { desktopBridge } from './desktop/bridge';

const MAX_BYTES = 150 * 1024 * 1024;
export const saveCatalogAudio: SaveAudio = async (track, signal, progress) => {
  if (signal.aborted) throw new Error('Download cancelled.');
  const desktop = desktopBridge();
  if (desktop) {
    const unsubscribe = desktop.onCatalogDownloadProgress(({ bytes, total }) => progress(bytes, total));
    const cancel = () => { void desktop.cancelCatalogDownload().catch(() => undefined); };
    signal.addEventListener('abort', cancel, { once: true });
    try { return await desktop.downloadCatalogTrack(track.providerId); }
    finally { signal.removeEventListener('abort', cancel); unsubscribe(); }
  }
  const url = catalogAudioUrl(track.providerId, 'download');
  const name = safeFilename(`${track.artist} - ${track.title}`, 'Song').slice(0, 120) + `.${track.downloadExtension}`;
  if (Platform.OS === 'web') {
    throw new Error('Downloads are available in the Cadence desktop and mobile apps.');
  }
  const directory = new Directory(Paths.document, 'Music');
  directory.create({ intermediates: true, idempotent: true });
  const target = new File(directory, `${Date.now()}-${track.providerId}-${name}`);
  const temporary = new File(directory, target.name + '.part');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  let tooLarge = false;
  try {
    await File.downloadFileAsync(url, temporary, { signal: controller.signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        if (bytesWritten > MAX_BYTES || totalBytes > MAX_BYTES) { tooLarge = true; controller.abort(); }
        progress(bytesWritten, totalBytes > 0 ? totalBytes : null);
      } });
    if (signal.aborted) throw new Error('Download cancelled.');
    if (!temporary.size || temporary.size > MAX_BYTES) throw new Error('The audio file is empty or too large.');
    temporary.move(target);
    return target.uri;
  } catch (error) {
    if (temporary.exists) temporary.delete();
    if (tooLarge) throw new Error('This file exceeds the 150 MB offline limit.');
    throw error;
  } finally { signal.removeEventListener('abort', cancel); }
};
