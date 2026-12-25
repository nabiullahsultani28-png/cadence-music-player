import { handleTrusted } from './trusted-ipc';
import { BrowserWindow, dialog, ipcMain } from 'electron';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve, sep } from 'node:path';

import {
  addLibraryRoot,
  getLibraryRoots,
  isInsideLibraryRoot,
  removeLibraryRoot,
} from '../library-roots';
import { artworkDirectory, musicDirectory } from '../paths';
import { referenceIdFor, toDirectoryUri, toFileUri, toOsPath } from '../uri';
import { canonicalPath, isWithinDirectory } from '../path-policy';

/** Extensions Chromium can decode, which is what the library may contain. */
export const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.m4a',
  '.m4b',
  '.mp4',
  '.aac',
  '.flac',
  '.wav',
  '.ogg',
  '.oga',
  '.opus',
  '.weba',
]);

const MAX_SCAN_DEPTH = 12;
const SKIPPED_DIRECTORIES = new Set(['node_modules', '$RECYCLE.BIN', 'System Volume Information']);

/**
 * Paths the user has deliberately exposed this session — dialog selections and
 * folder-scan results. Reads outside this set (and outside app-owned storage)
 * are refused, so a compromised renderer cannot turn the bridge into an
 * arbitrary-file-read primitive.
 */
const granted = new Set<string>();
const pickedFolders = new Set<string>();

function grant(osPath: string): string {
  granted.add(referenceIdFor(toFileUri(canonicalPath(osPath))));
  return osPath;
}

function isReadable(osPath: string): boolean {
  const target = canonicalPath(osPath);
  if (granted.has(referenceIdFor(toFileUri(target)))) {
    return true;
  }
  if (isInside(musicDirectory(), target) || isInside(artworkDirectory(), target)) {
    return true;
  }
  return getLibraryRoots().some((root) => isWithinDirectory(toOsPath(root), target));
}

export function readablePath(fileUri: string): string {
  const osPath = canonicalPath(toOsPath(fileUri));
  if (!isReadable(osPath)) {
    throw new Error('That file is outside the folders Cadence is allowed to read.');
  }
  return osPath;
}

/** Deletion is only ever allowed inside app-owned storage — never user files. */
function deletablePath(fileUri: string): string {
  const osPath = canonicalPath(toOsPath(fileUri));
  if (!isInside(musicDirectory(), osPath) && !isInside(artworkDirectory(), osPath)) {
    throw new Error('Cadence only deletes files it owns.');
  }
  return osPath;
}

function isInside(directory: string, target: string): boolean {
  return isWithinDirectory(directory, target);
}

/**
 * Turns OS paths that arrived from outside the renderer — dropped on the
 * window, passed on the command line, or sent by a second launch — into
 * readable file URIs. Non-audio paths are dropped rather than failing the
 * whole batch.
 */
export function grantAudioPaths(paths: string[]): string[] {
  const uris: string[] = [];
  for (const candidate of paths) {
    if (!AUDIO_EXTENSIONS.has(extname(candidate).toLowerCase())) {
      continue;
    }
    try {
      uris.push(toFileUri(grant(resolve(candidate))));
    } catch {
      // A malformed path is simply not importable.
    }
  }
  return uris;
}

/** Shared by the renderer's Import button and the File menu item. */
export async function pickAudioFiles(window: BrowserWindow | null): Promise<string[]> {
  const options = {
    title: 'Add music to Cadence',
    properties: ['openFile', 'multiSelections', 'dontAddToRecent'] as (
      | 'openFile'
      | 'multiSelections'
      | 'dontAddToRecent'
    )[],
    filters: [
      { name: 'Audio', extensions: [...AUDIO_EXTENSIONS].map((value) => value.slice(1)) },
      { name: 'All files', extensions: ['*'] },
    ],
  };
  const result = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled) {
    return [];
  }
  return result.filePaths.map((filePath) => toFileUri(grant(filePath)));
}

export function registerFileHandlers(getWindow: () => BrowserWindow | null): void {
  handleTrusted('shell:resolveDroppedPaths', (_event, paths: string[]) =>
    grantAudioPaths(Array.isArray(paths) ? paths : []),
  );

  handleTrusted('files:pickAudio', () => pickAudioFiles(getWindow()));

  handleTrusted('files:pickFolder', async () => {
    const window = getWindow();
    const options = {
      title: 'Choose a music folder',
      properties: ['openDirectory', 'dontAddToRecent'] as ('openDirectory' | 'dontAddToRecent')[],
    };
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    const picked = result.canceled ? undefined : result.filePaths[0];
    if (!picked) return null;
    const uri = toDirectoryUri(canonicalPath(picked));
    pickedFolders.add(uri);
    return uri;
  });

  handleTrusted('roots:get', () => getLibraryRoots());
  handleTrusted('roots:add', (_event, rootUri: string) => {
    if (!pickedFolders.delete(rootUri)) throw new Error('Choose this folder using Add folder first.');
    const roots = addLibraryRoot(rootUri);
    getWindow()?.webContents.send('shell:libraryRoots', roots);
    return roots;
  });
  handleTrusted('roots:remove', (_event, rootUri: string) => {
    const roots = removeLibraryRoot(rootUri);
    getWindow()?.webContents.send('shell:libraryRoots', roots);
    return roots;
  });

  handleTrusted('files:exists', async (_event, fileUri: string) => {
    try {
      return (await stat(readablePath(fileUri))).isFile();
    } catch {
      return false;
    }
  });

  handleTrusted('files:describe', async (_event, fileUri: string) => {
    try {
      const osPath = readablePath(fileUri);
      const stats = await stat(osPath);
      if (!stats.isFile()) {
        return null;
      }
      return {
        name: basename(osPath),
        size: Number.isFinite(stats.size) && stats.size > 0 ? Math.trunc(stats.size) : 0,
        extension: extname(osPath).replace(/^\./, '').toLowerCase(),
      };
    } catch {
      return null;
    }
  });

  handleTrusted('files:md5', async (_event, fileUri: string) => {
    try {
      return await hashFile(readablePath(fileUri));
    } catch {
      return null;
    }
  });

  handleTrusted('files:readBytes', async (_event, fileUri: string) => {
    const buffer = await readFile(readablePath(fileUri));
    // A plain Uint8Array crosses the context bridge as a structured clone;
    // a Node Buffer would arrive as a plain object.
    return new Uint8Array(buffer);
  });

  handleTrusted(
    'files:copyIntoLibrary',
    async (_event, fileUri: string, fallbackName: string) => {
      const source = readablePath(fileUri);
      const directory = musicDirectory();
      await mkdir(directory, { recursive: true });
      // Catalog downloads already live in app-owned music storage. Returning
      // the same URI avoids a duplicate "(1)" copy during library ingestion.
      if (isInside(directory, source)) {
        return toFileUri(grant(source));
      }
      const destination = await availableDestination(
        directory,
        safeFilename(basename(source), fallbackName),
      );
      await copyFile(source, destination);
      return toFileUri(grant(destination));
    },
  );

  handleTrusted('files:delete', async (_event, fileUri: string) => {
    try {
      await unlink(deletablePath(fileUri));
    } catch (error) {
      // Already gone is success; anything else is a real failure.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }
  });

  handleTrusted('files:writeArtwork', async (_event, name: string, bytes: Uint8Array) => {
    const directory = artworkDirectory();
    const fileName = safeFilename(basename(name), 'artwork.img');
    const target = join(directory, fileName);
    if (resolve(target).substring(0, resolve(directory).length + 1) !== resolve(directory) + sep) {
      throw new Error('Artwork must be written inside the artwork directory.');
    }
    try {
      // Content-addressed: an existing file with this name is the same image.
      if ((await stat(target)).isFile()) {
        return toFileUri(grant(target));
      }
    } catch {
      // Not there yet — write it below.
    }
    try {
      await writeFile(target, bytes, { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        // Another import wrote the same hash first.
        return toFileUri(grant(target));
      }
      // Never leave a partial image behind: a later save of the same hash
      // would treat it as already-stored and render a corrupt cover forever.
      await unlink(target).catch(() => undefined);
      throw error;
    }
    return toFileUri(grant(target));
  });

  handleTrusted('files:scanFolders', async (_event, rootUris: string[]) => {
    const registered = getLibraryRoots();
    const files: {
      uri: string;
      referenceId: string;
      filename: string;
      sizeBytes: number;
      modifiedAt: number;
    }[] = [];
    const coveredRoots: string[] = [];

    for (const rootUri of rootUris) {
      // Only folders the user actually added may be walked.
      if (!registered.includes(rootUri)) {
        continue;
      }
      let rootPath: string;
      try {
        rootPath = resolve(toOsPath(rootUri));
      } catch {
        continue;
      }

      const before = files.length;
      const visited = new Set<string>();
      const walked = await walk(rootPath, 0, visited, (entry) => {
        files.push({
          uri: toFileUri(entry.path),
          referenceId: referenceIdFor(toFileUri(entry.path)),
          filename: basename(entry.path),
          sizeBytes: entry.size,
          modifiedAt: entry.modifiedAt,
        });
      });

      if (walked) {
        // Only a root that was really readable may reconcile deletions; an
        // unplugged drive must not wipe its tracks from the library.
        coveredRoots.push(referenceIdFor(rootUri));
      } else {
        files.length = before;
      }
    }

    return { files, coveredRoots };
  });
}

interface ScannedEntry {
  path: string;
  size: number;
  modifiedAt: number;
}

/** Returns false when the directory itself could not be read. */
async function walk(
  directory: string,
  depth: number,
  visited: Set<string>,
  onFile: (entry: ScannedEntry) => void,
): Promise<boolean> {
  if (depth > MAX_SCAN_DEPTH) {
    return false;
  }
  const key = process.platform === 'linux' ? directory : directory.toLowerCase();
  if (visited.has(key)) {
    // Symlink or junction loop.
    return true;
  }
  visited.add(key);

  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return false;
  }

  let complete = true;
  for (const entry of entries) {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || SKIPPED_DIRECTORIES.has(entry.name)) {
        continue;
      }
      if (!await walk(entryPath, depth + 1, visited, onFile)) complete = false;
      continue;
    }
    if (!entry.isFile() || entry.isSymbolicLink()) {
      continue;
    }
    if (!AUDIO_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      continue;
    }
    try {
      const stats = await stat(entryPath);
      if (!stats.isFile()) {
        continue;
      }
      onFile({
        path: entryPath,
        size: Math.trunc(stats.size),
        modifiedAt: Math.trunc(stats.mtimeMs),
      });
    } catch {
      complete = false;
    }
  }
  return complete;
}

async function hashFile(osPath: string): Promise<string> {
  return new Promise((resolveHash, rejectHash) => {
    const hash = createHash('md5');
    const stream = createReadStream(osPath);
    stream.on('error', rejectHash);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolveHash(hash.digest('hex')));
  });
}

async function availableDestination(directory: string, filename: string): Promise<string> {
  const lastDot = filename.lastIndexOf('.');
  const hasExtension = lastDot > 0;
  const stem = hasExtension ? filename.slice(0, lastDot) : filename;
  const extension = hasExtension ? filename.slice(lastDot) : '';

  for (let suffix = 0; ; suffix += 1) {
    const candidateName = suffix === 0 ? filename : `${stem} (${suffix})${extension}`;
    const candidate = join(directory, candidateName);
    try {
      await stat(candidate);
    } catch {
      return candidate;
    }
  }
}

/** Byte-identical to the renderer's copy in src/data/ingest/file-gateway.ts. */
const RESERVED_FILENAME_CHARACTERS = '<>:"/\\|?*';

/** Mirrors the renderer's safeFilename so managed copies are named identically. */
function safeFilename(value: string, fallback: string): string {
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    // Preserve the segment if it contains malformed percent encoding.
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
