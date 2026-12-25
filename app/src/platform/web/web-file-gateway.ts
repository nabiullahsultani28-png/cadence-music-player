import type { AudioMetadataExtractor } from '@/core/contracts';
import type { AudioFormat, ExtractedMetadata } from '@/core/types';
import type { FileGateway, FileDescription } from '@/data/ingest/file-gateway';
import { deleteStoredBlob, pickedName, readStoredBlob, releasePickedFile, resolveBrowserUri, storeBlob } from './file-store';

export class WebFileGateway implements FileGateway {
  async exists(uri: string): Promise<boolean> { try { await readStoredBlob(uri); return true; } catch { return false; } }
  async describe(uri: string): Promise<FileDescription | null> {
    try {
      const blob = await readStoredBlob(uri);
      const name = pickedName(uri) ?? decodeURIComponent(uri.split('/').pop() ?? 'audio');
      return { name, size: blob.size, extension: name.split('.').pop()?.toLowerCase() ?? '' };
    } catch { return null; }
  }
  async md5(uri: string): Promise<string | null> {
    const data = await (await readStoredBlob(uri)).arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', data);
    return 'sha256:' + [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  release(uri: string): void { releasePickedFile(uri); }
  async readBytes(uri: string): Promise<Uint8Array> { return new Uint8Array(await (await readStoredBlob(uri)).arrayBuffer()); }
  async copyIntoLibrary(uri: string, fallbackName: string): Promise<string> {
    return storeBlob(pickedName(uri) ?? fallbackName, await readStoredBlob(uri));
  }
  async delete(uri: string): Promise<void> { await deleteStoredBlob(uri); }
  async writeArtwork(name: string, bytes: Uint8Array): Promise<string> {
    return storeBlob(name, new Blob([new Uint8Array(bytes)]));
  }
  async scanAudioFolders() { return { files: [], covers: () => false }; }
}

export class WebAudioMetadataExtractor implements AudioMetadataExtractor {
  async extract(uri: string): Promise<ExtractedMetadata> {
    const description = await new WebFileGateway().describe(uri);
    if (!description) throw new Error('This file could not be read.');
    const source = await resolveBrowserUri(uri);
    const durationMs = await new Promise<number>((resolve, reject) => {
      const audio = document.createElement('audio');
      const cleanup = () => { clearTimeout(timeout); audio.removeAttribute('src'); audio.load(); };
      const timeout = setTimeout(() => { cleanup(); reject(new Error('This audio file could not be decoded.')); }, 12_000);
      audio.onloadedmetadata = () => { const duration = audio.duration; cleanup(); resolve(Number.isFinite(duration) ? Math.round(duration * 1000) : 0); };
      audio.onerror = () => { cleanup(); reject(new Error('This audio format is not supported by your browser.')); };
      audio.preload = 'metadata'; audio.src = source;
    });
    const format = ['mp3', 'm4a', 'flac', 'wav', 'ogg', 'opus'].includes(description.extension)
      ? description.extension as AudioFormat : 'unknown';
    return { title: description.name.replace(/\.[^.]+$/, ''), artist: null, album: null,
      albumArtist: null, trackNumber: null, discNumber: null, year: null, durationMs, format, artwork: null };
  }
}
