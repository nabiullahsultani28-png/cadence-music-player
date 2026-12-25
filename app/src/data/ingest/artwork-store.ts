import type { ExtractedMetadata } from '@/core/types';

import type { FileGateway } from './file-gateway';

type EmbeddedArtwork = NonNullable<ExtractedMetadata['artwork']>;

/** Persists embedded artwork as a content-addressed file under the artwork directory. */
export class ArtworkStore {
  constructor(private readonly files: FileGateway) {}

  async save(artwork: ExtractedMetadata['artwork']): Promise<string | null> {
    if (!artwork) {
      return null;
    }

    const sourceUri = artwork.kind === 'file' ? artwork.fileUri : null;
    try {
      const bytes = await this.artworkBytes(artwork, sourceUri);
      if (bytes.length === 0) {
        return null;
      }

      const extension = await this.artworkExtension(artwork, bytes, sourceUri);
      return await this.files.writeArtwork(`${contentHash(bytes)}.${extension}`, bytes);
    } finally {
      if (sourceUri) {
        try {
          await this.files.delete(sourceUri);
        } catch {
          // Retriever cache cleanup is best-effort.
        }
      }
    }
  }

  private async artworkBytes(
    artwork: EmbeddedArtwork,
    sourceUri: string | null,
  ): Promise<Uint8Array> {
    if (artwork.kind === 'file') {
      if (!sourceUri || !(await this.files.exists(sourceUri))) {
        return new Uint8Array();
      }
      return this.files.readBytes(sourceUri);
    }

    const data = artwork.data.replace(/^data:[^;,]+;base64,/, '').replace(/\s/g, '');
    return decodeBase64(data);
  }

  private async artworkExtension(
    artwork: EmbeddedArtwork,
    bytes: Uint8Array,
    sourceUri: string | null,
  ): Promise<string> {
    if (artwork.kind === 'base64') {
      const fromMime = extensionFromMimeType(artwork.mimeType);
      if (fromMime) {
        return fromMime;
      }
    }

    const fromFile = sourceUri ? (await this.files.describe(sourceUri))?.extension : null;
    if (fromFile && /^[a-z0-9]{2,5}$/.test(fromFile)) {
      return fromFile === 'jpeg' ? 'jpg' : fromFile;
    }
    return sniffExtension(bytes) ?? 'img';
  }
}

function decodeBase64(value: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  if (value.length % 4 === 1) {
    return new Uint8Array();
  }

  const output: number[] = [];
  let accumulator = 0;
  let bitCount = 0;
  for (const character of value) {
    if (character === '=') {
      break;
    }
    const digit = alphabet.indexOf(character);
    if (digit < 0) {
      return new Uint8Array();
    }
    accumulator = (accumulator << 6) | digit;
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      output.push((accumulator >> bitCount) & 0xff);
    }
  }
  return Uint8Array.from(output);
}

function extensionFromMimeType(mimeType: string): string | null {
  const normalized = mimeType.trim().toLowerCase();
  const known: Record<string, string> = {
    'image/avif': 'avif',
    'image/gif': 'gif',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };
  return known[normalized] ?? null;
}

function sniffExtension(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return 'jpg';
  }
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'png';
  }
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  return null;
}

function contentHash(bytes: Uint8Array): string {
  let fnv = 0x811c9dc5;
  let djb = 5381;
  for (const byte of bytes) {
    fnv = Math.imul(fnv ^ byte, 0x01000193);
    djb = Math.imul(djb, 33) ^ byte;
  }
  return `${hex32(fnv)}${hex32(djb)}${bytes.length.toString(16)}`;
}

function hex32(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0');
}
