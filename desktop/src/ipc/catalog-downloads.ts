import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { musicDirectory } from '../paths';
import { toFileUri } from '../uri';
import { handleTrusted } from './trusted-ipc';
import { transferAudio } from './audio-transfer';

const MAX_BYTES = 150 * 1024 * 1024;
export function registerCatalogDownloadHandlers(getWindow: () => BrowserWindow | null): void {
  let active: AbortController | null = null;
  handleTrusted('catalog:cancel', () => { active?.abort(); return true; });
  handleTrusted('catalog:download', async (_event, id: string) => {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9]{1,32}$/.test(id)) throw new Error('Invalid catalog track.');
    if (active) throw new Error('Another catalog download is already active.');
    const controller = new AbortController(); active = controller;
    // The shared download manager cancels after 90 seconds without progress.
    // Keep a hard ceiling here as a fallback if the renderer closes or fails.
    const timeout = setTimeout(() => controller.abort(), 30 * 60_000);
    const folder = musicDirectory();
    let target = join(folder, `Audius-${id}-${randomUUID()}`);
    const partial = target + '.part';
    try {
      const api = `https://api.audius.co/v1/tracks/${id}`;
      const metadata = await fetch(`${api}?app_name=Cadence`, { signal: controller.signal });
      if (!metadata.ok) throw new Error('Could not check the artist’s download permission.');
      const { data: track } = await metadata.json() as { data?: {
        is_downloadable?: boolean; is_download_gated?: boolean; is_stream_gated?: boolean;
        is_streamable?: boolean; is_available?: boolean; is_delete?: boolean; is_unlisted?: boolean;
        download_conditions?: unknown; stream_conditions?: unknown;
        allowed_api_keys?: unknown[]; access?: { download?: boolean; stream?: boolean };
        is_original_available?: boolean; orig_filename?: string;
      } };
      if (!track || track.is_downloadable !== true || track.is_download_gated || track.is_stream_gated ||
        track.is_streamable !== true || track.is_available === false || track.is_delete || track.is_unlisted ||
        track.download_conditions || track.stream_conditions || track.allowed_api_keys?.length ||
        track.access?.download === false || track.access?.stream === false) {
        throw new Error('The artist has not enabled a public download for this track.');
      }
      const extension = track.is_original_available ? track.orig_filename?.split('.').pop()?.toLowerCase() : 'mp3';
      if (!extension || !['mp3', 'm4a', 'wav', 'flac', 'ogg', 'opus'].includes(extension)) {
        throw new Error('The original download format is not supported by Cadence.');
      }
      target += `.${extension}`;
      await mkdir(folder, { recursive: true });
      const file = await open(partial, 'wx');
      try {
        await transferAudio(`${api}/download?app_name=Cadence`, {
          signal: controller.signal, maxBytes: MAX_BYTES,
          write: (chunk) => file.writeFile(chunk),
          progress: (bytes, total) => getWindow()?.webContents.send('catalog:progress', { bytes, total }),
        });
      } finally { await file.close(); }
      if (controller.signal.aborted) throw new Error('Download cancelled.');
      await rename(partial, target);
      return toFileUri(target);
    } catch (error) {
      controller.abort();
      await unlink(partial).catch(() => undefined);
      throw error;
    } finally { clearTimeout(timeout); active = null; }
  });
}
