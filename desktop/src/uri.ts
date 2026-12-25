import { pathToFileURL, fileURLToPath } from 'node:url';

/**
 * One canonical representation crosses the preload bridge: `file://` URLs,
 * matching what `expo-file-system` stores on native. Everything on this side of
 * the boundary works in OS paths, so conversion happens exactly here.
 */

export function toFileUri(osPath: string): string {
  return pathToFileURL(osPath).href;
}

export function toOsPath(fileUri: string): string {
  if (!fileUri.startsWith('file:')) {
    throw new Error(`Expected a file:// URI, received: ${fileUri}`);
  }
  return fileURLToPath(fileUri);
}

/** Directory URIs always end in `/` so prefix containment tests are exact. */
export function toDirectoryUri(osPath: string): string {
  const uri = toFileUri(osPath);
  return uri.endsWith('/') ? uri : `${uri}/`;
}

/**
 * Identity used to re-link library rows across rescans.
 *
 * Windows and macOS filesystems are case-insensitive, so the same file can come
 * back from a scan with different casing; folding the case keeps that from
 * creating a duplicate track. Linux paths are case-sensitive and stay verbatim.
 */
export function referenceIdFor(fileUri: string): string {
  return process.platform === 'linux' ? fileUri : fileUri.toLowerCase();
}

/** base64url of a file URI — the exact transform the renderer's bridge uses. */
export function encodeFileUri(fileUri: string): string {
  return Buffer.from(fileUri, 'utf8').toString('base64url');
}

export function decodeFileUri(encoded: string): string {
  return Buffer.from(encoded, 'base64url').toString('utf8');
}
