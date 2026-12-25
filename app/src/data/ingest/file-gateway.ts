import { Directory, File, Paths } from 'expo-file-system';

/**
 * Filesystem seam for ingestion.
 *
 * Ingestion originally called `expo-file-system` directly. That module is a
 * warn-only stub on web (`ExpoFileSystem.web.ts` exports classes with no
 * methods), so the desktop build — which runs the web bundle inside Electron —
 * needs a real implementation backed by Node. Routing every file operation
 * through this interface keeps ONE ingestor for all platforms instead of a
 * parallel desktop copy.
 *
 * Every method is async because the desktop implementation crosses an IPC
 * boundary; the native implementation simply resolves immediately.
 */

/** Best-effort metadata about a file, or null when it is missing/unreadable. */
export interface FileDescription {
  /** Filename including extension, as reported by the provider. */
  name: string;
  /** Byte size; 0 when unknown. */
  size: number;
  /** Extension without the leading dot, lowercased; empty when absent. */
  extension: string;
}

/** One audio file discovered by a folder scan and referenced where it lies. */
export interface ReferencedAudioFile {
  /** URI the player and metadata reader can open. */
  uri: string;
  /** Stable identity used to re-link the row on rescan instead of duplicating. */
  referenceId: string;
  filename: string;
  sizeBytes: number;
  /** Epoch milliseconds; 0 when unknown. */
  modifiedAt: number;
}

export interface AudioFolderScan {
  files: ReferencedAudioFile[];
  /**
   * Whether this scan is authoritative for an already-stored reference id.
   * Reconciliation deletes rows only when their id is covered, so a library
   * folder that was skipped (unplugged drive, permission error) never causes
   * its tracks to be silently dropped.
   */
  covers(referenceId: string): boolean;
}

export interface FileGateway {
  /** Releases temporary picker handles once an import batch has finished. */
  release?(uri: string): void;
  exists(uri: string): Promise<boolean>;
  describe(uri: string): Promise<FileDescription | null>;
  /** Lowercase MD5 or an algorithm-tagged digest, or null if unavailable. */
  md5(uri: string): Promise<string | null>;
  readBytes(uri: string): Promise<Uint8Array>;
  /**
   * Copies an external file into the app-owned music directory, resolving
   * name collisions, and returns the destination URI.
   */
  copyIntoLibrary(uri: string, fallbackName: string): Promise<string>;
  /** Deletes a file if it exists; missing files are not an error. */
  delete(uri: string): Promise<void>;
  /**
   * Writes content-addressed artwork bytes under the artwork directory and
   * returns its URI. Idempotent: an existing file with the same name is
   * treated as already-saved. A partial write is cleaned up before throwing.
   */
  writeArtwork(name: string, bytes: Uint8Array): Promise<string>;
  /** Recursively finds audio files under the given library roots. */
  scanAudioFolders(roots: string[]): Promise<AudioFolderScan>;
}

/**
 * Characters no mainstream filesystem accepts in a name. Kept as a plain
 * string rather than a regex character class so the desktop shell can hold a
 * byte-identical copy — managed copies must be named the same on both sides.
 */
const RESERVED_FILENAME_CHARACTERS = '<>:"/\\|?*';

/** Strips path separators and control characters so a name is safe on disk. */
export function safeFilename(value: string, fallback: string): string {
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    // Preserve the URI segment if it contains malformed percent encoding.
  }
  const safe = [...decoded]
    .map((character) =>
      character.codePointAt(0)! < 0x20 ||
      RESERVED_FILENAME_CHARACTERS.includes(character)
        ? '_'
        : character,
    )
    .join('')
    .trim();
  return safe && safe !== '.' && safe !== '..' ? safe : fallback;
}

/** The `expo-file-system` implementation used on iOS and Android. */
export class ExpoFileGateway implements FileGateway {
  async exists(uri: string): Promise<boolean> {
    try {
      return new File(uri).exists;
    } catch {
      return false;
    }
  }

  async describe(uri: string): Promise<FileDescription | null> {
    try {
      const file = new File(uri);
      return {
        name: file.name,
        size: Number.isFinite(file.size) && file.size > 0 ? Math.trunc(file.size) : 0,
        extension: file.extension.replace(/^\./, '').toLowerCase(),
      };
    } catch {
      return null;
    }
  }

  async md5(uri: string): Promise<string | null> {
    try {
      return new File(uri).md5?.toLowerCase() ?? null;
    } catch {
      // Hash access varies by URI provider; callers fall back to name+size.
      return null;
    }
  }

  async readBytes(uri: string): Promise<Uint8Array> {
    return new File(uri).bytes();
  }

  async copyIntoLibrary(uri: string, fallbackName: string): Promise<string> {
    const directory = new Directory(Paths.document, 'Music');
    directory.create({ intermediates: true, idempotent: true });

    const source = new File(uri);
    const destination = availableDestination(
      directory,
      safeFilename(source.name, fallbackName),
    );
    await source.copy(destination);
    return destination.uri;
  }

  async delete(uri: string): Promise<void> {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  }

  async writeArtwork(name: string, bytes: Uint8Array): Promise<string> {
    const directory = new Directory(Paths.document, 'artwork');
    directory.create({ intermediates: true, idempotent: true });

    const target = new File(directory, name);
    if (target.exists) {
      return target.uri;
    }

    try {
      target.create();
    } catch (error) {
      // Another caller may have created the same hash between exists/create.
      if (target.exists) {
        return target.uri;
      }
      throw error;
    }

    try {
      target.write(bytes);
    } catch (error) {
      // Never leave the empty/partial file behind — target.exists would make
      // every future save of this hash return a corrupt image.
      try {
        target.delete();
      } catch {
        // Deletion best-effort; the rethrow below reports the real failure.
      }
      throw error;
    }
    return target.uri;
  }

  async scanAudioFolders(): Promise<AudioFolderScan> {
    // Folder libraries are a desktop concept; mobile scans MediaStore instead.
    // Covering nothing keeps reconciliation from deleting any existing row.
    return { files: [], covers: () => false };
  }
}

function availableDestination(directory: Directory, filename: string): File {
  const lastDot = filename.lastIndexOf('.');
  const hasExtension = lastDot > 0;
  const stem = hasExtension ? filename.slice(0, lastDot) : filename;
  const extension = hasExtension ? filename.slice(lastDot) : '';

  let suffix = 0;
  while (true) {
    const candidateName = suffix === 0 ? filename : `${stem} (${suffix})${extension}`;
    const candidate = new File(directory, candidateName);
    if (!candidate.exists) {
      return candidate;
    }
    suffix += 1;
  }
}
