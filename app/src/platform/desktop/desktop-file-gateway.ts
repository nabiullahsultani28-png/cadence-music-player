import type {
  AudioFolderScan,
  FileDescription,
  FileGateway,
} from '@/data/ingest/file-gateway';

import { requireDesktopBridge, type CadenceDesktopBridge } from './bridge';

/**
 * FileGateway backed by Node in the Electron main process.
 *
 * This is the piece that makes a desktop build possible at all: the web target
 * `expo-file-system` stub cannot copy, hash, read or delete anything, so
 * ingestion silently failed every import before this existed.
 */
export class DesktopFileGateway implements FileGateway {
  private get bridge(): CadenceDesktopBridge {
    return requireDesktopBridge();
  }

  async exists(uri: string): Promise<boolean> {
    return this.bridge.fileExists(uri);
  }

  async describe(uri: string): Promise<FileDescription | null> {
    return this.bridge.fileDescribe(uri);
  }

  async md5(uri: string): Promise<string | null> {
    return this.bridge.fileMd5(uri);
  }

  async readBytes(uri: string): Promise<Uint8Array> {
    return this.bridge.fileReadBytes(uri);
  }

  async copyIntoLibrary(uri: string, fallbackName: string): Promise<string> {
    return this.bridge.copyIntoLibrary(uri, fallbackName);
  }

  async delete(uri: string): Promise<void> {
    await this.bridge.deleteFile(uri);
  }

  async writeArtwork(name: string, bytes: Uint8Array): Promise<string> {
    return this.bridge.writeArtwork(name, bytes);
  }

  async scanAudioFolders(roots: string[]): Promise<AudioFolderScan> {
    const result = await this.bridge.scanAudioFolders(roots);
    const coveredRoots = result.coveredRoots;
    return {
      files: result.files,
      // Only rows under a root that was actually walked may be reconciled away.
      covers: (referenceId) =>
        coveredRoots.some((root) => referenceId.startsWith(root)),
    };
  }
}
