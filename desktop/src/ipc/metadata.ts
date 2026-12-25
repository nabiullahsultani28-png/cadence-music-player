import { handleTrusted } from './trusted-ipc';
import { ipcMain } from 'electron';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { extname, resolve } from 'node:path';

import { toOsPath } from '../uri';
import { readablePath } from './files';

/**
 * Tag reading with `music-metadata`.
 *
 * This is a genuine capability gain over both mobile readers: it returns a real
 * **duration**, which the schema has always stored but neither the Android
 * retriever (no duration field in 3.2.1) nor @missingcore/audio-metadata
 * provides. It also supplies album artist and disc number for every format.
 */

interface DesktopMetadata {
  title: string | null;
  artist: string | null;
  album: string | null;
  albumArtist: string | null;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  durationMs: number | null;
  format: string;
  artwork: { data: string; mimeType: string } | null;
}

type MetadataResult =
  | { ok: true; metadata: DesktopMetadata }
  | { ok: false; reason: 'unreadable'; message: string };

// Embedded covers are usually well under this; anything larger is almost
// certainly a scan booklet and not worth base64-ing across the bridge.
const MAX_ARTWORK_BYTES = 8 * 1024 * 1024;

export function registerMetadataHandlers(): void {
  handleTrusted('metadata:read', async (_event, fileUri: string): Promise<MetadataResult> => {
    let osPath: string;
    try {
      osPath = readablePath(fileUri);
      await access(osPath, constants.R_OK);
    } catch (error) {
      // Unreadable INPUT is a hard failure; unreadable TAGS are not.
      return { ok: false, reason: 'unreadable', message: messageOf(error) };
    }

    const format = formatFromExtension(osPath);
    try {
      const { parseFile } = await import('music-metadata');
      const parsed = await parseFile(osPath, { duration: true });
      const common = parsed.common;

      return {
        ok: true,
        metadata: {
          title: cleanString(common.title),
          artist: cleanString(common.artist ?? common.artists?.[0]),
          album: cleanString(common.album),
          albumArtist: cleanString(common.albumartist),
          trackNumber: positiveInteger(common.track?.no),
          discNumber: positiveInteger(common.disk?.no),
          year: positiveInteger(common.year),
          durationMs: durationToMs(parsed.format.duration),
          format,
          artwork: pictureToArtwork(common.picture),
        },
      };
    } catch {
      // The file opened but its tags are malformed or absent — still importable.
      return {
        ok: true,
        metadata: {
          title: null,
          artist: null,
          album: null,
          albumArtist: null,
          trackNumber: null,
          discNumber: null,
          year: null,
          durationMs: null,
          format,
          artwork: null,
        },
      };
    }
  });
}

/**
 * The extension is the primary signal, matching how the rest of the app
 * classifies formats, and it is what the audio element actually dispatches on.
 */
function formatFromExtension(osPath: string): string {
  const extension = extname(osPath).replace(/^\./, '').toLowerCase();
  switch (extension) {
    case 'mp3':
    case 'flac':
    case 'wav':
    case 'opus':
      return extension;
    case 'ogg':
    case 'oga':
      return 'ogg';
    case 'm4a':
    case 'm4b':
    case 'mp4':
    case 'aac':
      return 'm4a';
    default:
      return 'unknown';
  }
}

function pictureToArtwork(
  pictures: readonly { format?: string; data?: Uint8Array }[] | undefined,
): { data: string; mimeType: string } | null {
  const picture = pictures?.[0];
  if (!picture?.data || picture.data.length === 0) {
    return null;
  }
  if (picture.data.length > MAX_ARTWORK_BYTES) {
    return null;
  }
  return {
    data: Buffer.from(picture.data).toString('base64'),
    mimeType: picture.format?.trim() || 'image/jpeg',
  };
}

function durationToMs(duration: number | undefined): number | null {
  return typeof duration === 'number' && Number.isFinite(duration) && duration > 0
    ? Math.round(duration * 1000)
    : null;
}

function cleanString(value: string | undefined | null): string | null {
  const cleaned = value?.trim();
  return cleaned ? cleaned : null;
}

function positiveInteger(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
