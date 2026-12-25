/**
 * The contract between the Cadence renderer (this app's web bundle) and the
 * Electron shell in `../../../../../desktop`.
 *
 * The shell injects `window.cadenceDesktop` from a context-isolated preload
 * script. When that object is absent — iOS, Android, or a plain browser — every
 * helper here degrades to "not desktop" and the app behaves exactly as before.
 *
 * URI convention: **every path crossing this bridge is a `file://` URL**, the
 * same representation `expo-file-system` uses on native, so the database stores
 * one canonical shape on all platforms. The shell converts to OS paths on its
 * side of the boundary.
 */

export interface DesktopFileDescription {
  name: string;
  size: number;
  /** Lowercase, no leading dot. */
  extension: string;
}

export interface DesktopReferencedFile {
  /** `file://` URL of the audio file, left where the user keeps it. */
  uri: string;
  /** Case-normalized identity used to re-link rows across rescans. */
  referenceId: string;
  filename: string;
  sizeBytes: number;
  modifiedAt: number;
}

export interface DesktopFolderScanResult {
  files: DesktopReferencedFile[];
  /**
   * Roots that were actually walked, normalized the same way as `referenceId`
   * and ending in `/`. A root that could not be read (unplugged drive, denied
   * permission) is absent, which keeps its tracks out of deletion reconciliation.
   */
  coveredRoots: string[];
}

export interface DesktopMetadata {
  title: string | null;
  artist: string | null;
  album: string | null;
  albumArtist: string | null;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  durationMs: number | null;
  /** Already narrowed to one of the app's AudioFormat values by the shell. */
  format: string;
  artwork: { data: string; mimeType: string } | null;
}

/**
 * Metadata is returned as a result rather than thrown, because an IPC
 * rejection loses `Error.name` and ingestion classifies failures by it.
 * Unreadable input must stay distinguishable from merely unreadable *tags*.
 */
export type DesktopMetadataResult =
  | { ok: true; metadata: DesktopMetadata }
  | { ok: false; reason: 'unreadable'; message: string };

export type DesktopMediaKey = 'playpause' | 'play' | 'pause' | 'next' | 'previous' | 'stop';

export interface DesktopNowPlaying {
  playing: boolean;
  title: string | null;
  artist: string | null;
}

export interface CadenceDesktopBridge {
  readonly appVersion: string;
  readonly osPlatform: 'win32' | 'darwin' | 'linux';
  /**
   * Loopback origin and per-launch token used to build playable URLs. The token
   * keeps other local processes from reading files through the media route.
   */
  readonly media: { origin: string; token: string };

  pickAudioFiles(): Promise<string[]>;
  pickLibraryFolder(): Promise<string | null>;

  getLibraryRoots(): Promise<string[]>;
  addLibraryRoot(root: string): Promise<string[]>;
  removeLibraryRoot(root: string): Promise<string[]>;

  fileExists(uri: string): Promise<boolean>;
  fileDescribe(uri: string): Promise<DesktopFileDescription | null>;
  fileMd5(uri: string): Promise<string | null>;
  fileReadBytes(uri: string): Promise<Uint8Array>;
  copyIntoLibrary(uri: string, fallbackName: string): Promise<string>;
  deleteFile(uri: string): Promise<void>;
  writeArtwork(name: string, bytes: Uint8Array): Promise<string>;
  scanAudioFolders(roots: string[]): Promise<DesktopFolderScanResult>;

  readMetadata(uri: string): Promise<DesktopMetadataResult>;
  downloadCatalogTrack(id: string): Promise<string>;
  cancelCatalogDownload(): Promise<boolean>;
  onCatalogDownloadProgress(listener: (progress: { bytes: number; total: number | null }) => void): () => void;

  onMediaKey(listener: (key: DesktopMediaKey) => void): () => void;
  onOpenFiles(listener: (uris: string[]) => void): () => void;
  onLibraryRootsChanged(listener: (roots: string[]) => void): () => void;

  setNowPlaying(nowPlaying: DesktopNowPlaying): void;
}

type BridgeHost = typeof globalThis & { cadenceDesktop?: CadenceDesktopBridge };

export function desktopBridge(): CadenceDesktopBridge | null {
  return (globalThis as BridgeHost).cadenceDesktop ?? null;
}

export function isDesktop(): boolean {
  return desktopBridge() !== null;
}

export function requireDesktopBridge(): CadenceDesktopBridge {
  const bridge = desktopBridge();
  if (!bridge) {
    throw new Error('The Cadence desktop bridge is not available in this runtime.');
  }
  return bridge;
}

/**
 * Turns a stored `file://` URI into a URL the renderer can actually load.
 *
 * Chromium refuses `file://` subresources from an http origin, so audio and
 * artwork are streamed back through the shell's loopback server instead.
 * Anything that is already an http(s)/blob/data URL, and every non-desktop
 * runtime, passes through untouched.
 */
export function toPlayableUrl(uri: string | null | undefined): string | null {
  if (!uri) {
    return null;
  }
  const bridge = desktopBridge();
  if (!bridge || !uri.startsWith('file:')) {
    return uri;
  }
  return `${bridge.media.origin}/media/${bridge.media.token}/${encodeFileUri(uri)}`;
}

/** base64url of the file URI — keeps every path safe inside a URL segment. */
export function encodeFileUri(uri: string): string {
  const bytes = new TextEncoder().encode(uri);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Inverse of `encodeFileUri`; the shell uses the same transform. */
export function decodeFileUri(encoded: string): string {
  const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
